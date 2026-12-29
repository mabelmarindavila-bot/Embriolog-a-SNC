import fs from 'node:fs';
import path from 'node:path';

/*
  Los datos viven en memoria y se copian a un destino duradero:
    · abrirArchivo → un JSON en disco (uso en tu computador)
    · abrirPostgres → base de datos en la nube (alojamientos que borran el disco)
  Ambos ofrecen { db, guardar(), volcar(), cerrar(), tipo, error }.
*/
function conDemora(ms, volcar, alCambiar) {
  let pendiente = null, enCurso = null, sucio = false, cerrado = false;
  const a = { error: null };
  a.volcar = () => {
    clearTimeout(pendiente); pendiente = null; sucio = true;
    // Un solo guardado a la vez; si llegan cambios entretanto, se repite al final.
    enCurso ??= (async () => {
      try {
        while (sucio) { sucio = false; await volcar(); }
        if (a.error) { a.error = null; alCambiar(); }
      } catch (e) {
        console.error('No se pudieron guardar los datos:', e.message);
        const nuevo = !a.error; a.error = 'No se están guardando los datos.';
        if (nuevo) alCambiar();
        if (!cerrado) pendiente ??= setTimeout(a.volcar, 3000);
        return false;
      } finally { enCurso = null; }
      return true;
    })();
    return enCurso;
  };
  a.guardar = () => { if (enCurso) sucio = true; else pendiente ??= setTimeout(a.volcar, ms); };
  a.terminar = async () => { cerrado = true; const ok = await a.volcar(); clearTimeout(pendiente); return ok; };
  return a;
}

// Copia de seguridad única, hecha antes de que esta versión toque los datos anteriores.
const RESPALDO = 'antes-de-correcciones-2026-12';

export function abrirArchivo(carpeta, inicial, alCambiar = () => {}) {
  fs.mkdirSync(carpeta, { recursive: true });
  const archivo = path.join(carpeta, 'tbl.json');
  const respaldo = path.join(carpeta, `tbl-${RESPALDO}.json`);
  if (fs.existsSync(archivo) && !fs.existsSync(respaldo)) fs.copyFileSync(archivo, respaldo);
  const db = fs.existsSync(archivo) ? JSON.parse(fs.readFileSync(archivo, 'utf8')) : inicial();
  const a = conDemora(300, () => {
    const tmp = archivo + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db), { mode: 0o600 });
    fs.renameSync(tmp, archivo); // o queda el archivo viejo o el nuevo, nunca uno a medias
  }, alCambiar);
  return Object.assign(a, { db, tipo: 'archivo', cerrar: a.terminar });
}

export async function abrirPostgres(texto, inicial, alCambiar = () => {}) {
  // Neon ofrece copiar «psql 'postgresql://…'»: nos quedamos solo con la dirección.
  const url = String(texto).match(/postgres(ql)?:\/\/[^\s'"]+/)?.[0];
  if (!url) throw new Error('DATABASE_URL debe contener una dirección que empiece por postgresql://');
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({ connectionString: url, max: 1, idleTimeoutMillis: 10000, connectionTimeoutMillis: 10000, query_timeout: 20000 });
  pool.on('error', e => console.error('Conexión con la base de datos cerrada:', e.message));

  // Si no se puede leer, NO se arranca con datos vacíos: se sobrescribirían los buenos.
  let filas;
  try {
    await pool.query('CREATE TABLE IF NOT EXISTS tbl_datos (clave text PRIMARY KEY, valor text NOT NULL, actualizado timestamptz NOT NULL DEFAULT now())');
    await pool.query('CREATE TABLE IF NOT EXISTS tbl_respaldo (etiqueta text, clave text, valor text NOT NULL, creado timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (etiqueta, clave))');
    await pool.query('INSERT INTO tbl_respaldo (etiqueta, clave, valor) SELECT $1::text, clave, valor FROM tbl_datos WHERE NOT EXISTS (SELECT 1 FROM tbl_respaldo WHERE etiqueta = $1::text)', [RESPALDO]);
    filas = (await pool.query('SELECT clave, valor FROM tbl_datos')).rows;
  } catch (e) { await pool.end().catch(() => {}); throw e; }
  const guardado = new Map(filas.map(f => [f.clave, f.valor]));

  let db;
  if (guardado.has('base')) {
    db = JSON.parse(guardado.get('base'));
    db.sesiones = filas.filter(f => f.clave.startsWith('sesion:')).map(f => JSON.parse(f.valor)).sort((x, y) => x.creada - y.creada);
  } else db = inicial();

  // Una fila por clase: durante una prueba solo se reescribe la clase en curso.
  const trozos = () => {
    const { sesiones, ...base } = db;
    return new Map([['base', JSON.stringify(base)], ...sesiones.map(s => ['sesion:' + s.id, JSON.stringify(s)])]);
  };
  const a = conDemora(700, async () => {
    const ahora = trozos();
    const cambiados = [...ahora].filter(([k, v]) => guardado.get(k) !== v), borrados = [...guardado.keys()].filter(k => !ahora.has(k));
    if (!cambiados.length && !borrados.length) return;
    const c = await pool.connect();
    let falla;
    try {
      await c.query('BEGIN');
      for (const [k, v] of cambiados) await c.query('INSERT INTO tbl_datos (clave, valor) VALUES ($1, $2) ON CONFLICT (clave) DO UPDATE SET valor = $2, actualizado = now()', [k, v]);
      if (borrados.length) await c.query('DELETE FROM tbl_datos WHERE clave = ANY($1)', [borrados]);
      await c.query('COMMIT');
    } catch (e) { falla = e; throw e; } finally { c.release(falla); } // una conexión con error se descarta
    cambiados.forEach(([k, v]) => guardado.set(k, v)); borrados.forEach(k => guardado.delete(k));
  }, alCambiar);
  return Object.assign(a, { db, tipo: 'nube', cerrar: async () => { const ok = await a.terminar(); await pool.end().catch(() => {}); return ok; } });
}
