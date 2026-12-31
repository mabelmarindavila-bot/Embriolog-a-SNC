import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { abrirArchivo, abrirPostgres } from './lib/almacen.js';
import * as T from './lib/tbl.js';
import { leerPreguntas, leerCasos, correctaMasLarga } from './lib/preguntas.js';

const RAIZ = path.dirname(fileURLToPath(import.meta.url));
const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const ESTATICOS = {
  '/': 'public/index.html', '/docente': 'public/docente.html', '/proyector': 'public/proyector.html', '/proyector.js': 'public/proyector.js', '/alumno.js': 'public/alumno.js', '/docente.js': 'public/docente.js',
  '/comun.js': 'public/comun.js', '/estilos.css': 'public/estilos.css', '/material/neuroembriologia.html': 'neuroembriologia.html'
};
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' https: data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
const hash = t => createHash('sha256').update(t).digest('hex');
const DIA = 86400000;

export async function crearServidor({ carpeta, baseDatos, clave, demora = 300, sinLatidoMs = 25000, relevoMs = T.RELEVO_MS }) {
  const docentes = new Set();  // { res, sesionId }
  // Última señal de vida de cada estudiante: decide cuándo puede relevarse al portavoz.
  const senales = new Map(), arranque = Date.now();
  const disponible = id => Date.now() - (senales.get(id) ?? arranque) < relevoMs;
  const emitir = (res, evento, datos) => res.write(`event: ${evento}\ndata: ${JSON.stringify(datos)}\n\n`);
  const inicial = () => {
    const nuevo = { version: 1, cursos: [], actividades: [], sesiones: [], tokens: { docente: {}, alumnos: {} } };
    const leer = f => fs.readFileSync(path.join(RAIZ, 'ejemplos', f), 'utf8');
    T.guardarActividad(nuevo, { titulo: 'Neuroembriología: del cigoto al circuito', enlace: '/material/neuroembriologia.html', indicaciones: 'Repasa el recurso interactivo antes de empezar. Cuando comience la prueba individual ya no podrás consultarlo.', rat: leer('rat.txt'), casos: leer('casos.txt') });
    T.guardarCurso(nuevo, { nombre: 'Curso de prueba', lista: 'Ana Prueba; Equipo 1\nBeto Prueba; Equipo 1\nCarla Prueba; Equipo 2\nDiego Prueba; Equipo 2' });
    return nuevo;
  };
  const avisarGuardado = () => { for (const d of docentes) emitir(d.res, 'guardado', { error: almacen.error }); };
  const almacen = baseDatos ? await abrirPostgres(baseDatos, inicial, avisarGuardado) : abrirArchivo(carpeta, inicial, avisarGuardado);
  const { db, guardar } = almacen;
  guardar();

  /* ---------- Conexiones en vivo ---------- */
  const alumnos = new Map();   // alumnoId → { res, latido }
  const enLinea = id => alumnos.has(id) && Date.now() - alumnos.get(id).latido < sinLatidoMs;
  const enviarAlumno = id => { const c = alumnos.get(id); if (c) emitir(c.res, 'vista', T.vistaAlumno(T.sesionDeAlumno(db, id), id, enLinea, Date.now(), disponible)); };

  let porEnviar = null; const quienes = new Set();
  // Agrupa los cambios de 80 ms: 60 estudiantes respondiendo a la vez no deben generar 60 envíos por persona.
  function avisar(ids = []) {
    ids.forEach(i => quienes.add(i));
    porEnviar ??= setTimeout(() => {
      porEnviar = null;
      const lista = [...quienes]; quienes.clear();
      for (const s of db.sesiones) if (!s.cerrada && T.registrarPresencia(s, enLinea)) guardar();
      lista.forEach(enviarAlumno);
      for (const d of docentes) {
        const s = db.sesiones.find(x => x.id === d.sesionId);
        emitir(d.res, 'vista', s ? d.vista(s, enLinea) : null);
      }
    }, 80);
  }
  const equipoDe = (s, id) => { if (T.esPrueba(s)) return [id]; // en una prueba normal nadie depende de los demás
    const e = s.alumnos.find(a => a.id === id)?.equipo; return s.alumnos.filter(a => a.equipo === e).map(a => a.id); };
  const todos = s => s.alumnos.map(a => a.id);

  function abrirSSE(res) {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no', Connection: 'keep-alive' });
    res.write('retry: 2000\n\n');
  }
  const pulso = setInterval(() => {
    for (const c of alumnos.values()) c.res.write(': pulso\n\n');
    for (const d of docentes) d.res.write(': pulso\n\n');
  }, 15000);

  // Quien deja de dar señales de vida durante una prueba también genera un aviso.
  const caidas = new Map(), relevables = new Set();
  const avisadas = new Map(); // clase → reloj cuyo final ya se comunicó
  const ronda = setInterval(() => {
    for (const s of db.sesiones) if (!s.cerrada && !s.pausa && s.finFase && avisadas.get(s.id) !== s.finFase && T.vencida(s)) { avisadas.set(s.id, s.finFase); avisar(todos(s)); }
    // Al cumplirse el plazo, su equipo ve aparecer el botón para tomar el turno.
    for (const s of db.sesiones) if (!s.cerrada && !s.pausa) for (const id of Object.values(s.portavoz)) {
      if (disponible(id)) relevables.delete(id);
      else if (!relevables.has(id)) { relevables.add(id); avisar(equipoDe(s, id)); }
    }
    for (const s of db.sesiones) if (!s.cerrada && T.registrarPresencia(s, enLinea)) { guardar(); avisar(); }
    for (const s of db.sesiones) if (T.vigilada(s)) for (const a of s.alumnos) {
      const v = s.vig[a.id];
      if (!v?.dentro || enLinea(a.id)) { caidas.delete(a.id); continue; }
      const n = (caidas.get(a.id) || 0) + 1; caidas.set(a.id, n);
      if (n >= 3) { T.salida(s, a.id, 'desconexion'); caidas.delete(a.id); guardar(); avisar(equipoDe(s, a.id)); }
    }
  }, Math.min(2000, sinLatidoMs));

  /* ---------- Identidad ---------- */
  const galletas = req => Object.fromEntries((req.headers.cookie || '').split(';').map(c => c.trim().split('=')).filter(x => x[1]));
  const segura = req => req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  const ponerGalleta = (req, res, nombre, valor, dias) => res.setHeader('Set-Cookie', `${nombre}=${valor}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${dias * 86400}${segura(req)}`);
  const esDocente = req => { const t = galletas(req).tbl_docente; return !!t && db.tokens.docente[hash(t)] > Date.now(); };
  const quienEs = req => {
    const t = galletas(req).tbl_alumno; if (!t) return null;
    const h = hash(t), id = Object.keys(db.tokens.alumnos).find(k => db.tokens.alumnos[k] === h);
    return id && db.cursos.some(c => c.alumnos.some(a => a.id === id)) ? id : null;
  };
  const espera = ms => new Promise(r => setTimeout(r, ms));

  async function cuerpo(req, max = 1e6) {
    // Exigir JSON impide que otro sitio web envíe formularios en nombre del usuario.
    if (!/^application\/json/.test(req.headers['content-type'] || '')) throw new T.ErrorTBL('Formato no válido.');
    const partes = []; let n = 0;
    for await (const p of req) { n += p.length; if (n > max) throw new T.ErrorTBL('El contenido es demasiado grande.'); partes.push(p); }
    let d; try { d = JSON.parse(Buffer.concat(partes).toString('utf8')); } catch { throw new T.ErrorTBL('Formato no válido.'); }
    if (!d || typeof d !== 'object') throw new T.ErrorTBL('Formato no válido.');
    return d;
  }
  const json = (res, datos, estado = 200) => { res.writeHead(estado, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(datos)); };
  const descargar = (res, nombre, tipo, texto) => { res.writeHead(200, { 'Content-Type': tipo + '; charset=utf-8', 'Content-Disposition': `attachment; filename="${nombre}"`, 'Cache-Control': 'no-store' }); res.end(texto); };

  /* ---------- Rutas del estudiante ---------- */
  async function rutaAlumno(req, res, ruta) {
    if (ruta === 'entrar') {
      const d = await cuerpo(req);
      await espera(demora);
      const codigo = String(d.codigo || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      const a = db.cursos.flatMap(c => c.alumnos).find(x => x.codigo === codigo);
      if (!a) return json(res, { error: 'Ese código no existe. Revísalo o pídeselo a tu docente.' }, 401);
      const s = T.sesionDeAlumno(db, a.id);
      if (s) T.otroDispositivo(s, a.id);
      const token = randomBytes(24).toString('hex');
      db.tokens.alumnos[a.id] = hash(token); // el dispositivo anterior queda fuera
      const viejo = alumnos.get(a.id);
      if (viejo) { alumnos.delete(a.id); emitir(viejo.res, 'reemplazado', {}); viejo.res.end(); }
      ponerGalleta(req, res, 'tbl_alumno', token, 1);
      guardar(); avisar();
      return json(res, { ok: true });
    }
    const id = quienEs(req);
    if (!id) return json(res, { error: 'Entra de nuevo con tu código.', entrar: true }, 401);
    if (ruta === 'vivo' && req.method === 'GET') {
      const previo = alumnos.get(id);
      abrirSSE(res);
      if (previo) { emitir(previo.res, 'reemplazado', {}); previo.res.end(); }
      const c = { res, latido: Date.now() };
      alumnos.set(id, c); senales.set(id, Date.now());
      const s = T.sesionDeAlumno(db, id);
      avisar(s ? equipoDe(s, id) : [id]);
      res.on('close', () => { if (alumnos.get(id) === c) { alumnos.delete(id); senales.set(id, Date.now()); const s2 = T.sesionDeAlumno(db, id); avisar(s2 ? equipoDe(s2, id) : []); } });
      return;
    }
    const d = await cuerpo(req);
    senales.set(id, Date.now()); // cualquier acción demuestra que sigue ahí
    if (ruta === 'latido') { const c = alumnos.get(id); if (c) { c.latido = Date.now(); } return json(res, { ok: !!c }); }
    if (ruta === 'salir') { delete db.tokens.alumnos[id]; guardar(); ponerGalleta(req, res, 'tbl_alumno', '', 0); return json(res, { ok: true }); }
    const s = T.sesionDeAlumno(db, id);
    if (!s) return json(res, { error: 'No hay ninguna clase abierta.' }, 409);
    let soloYo = false;
    switch (ruta) {
      case 'asistencia': await espera(demora); try { T.confirmarAsistencia(s, id, d.codigo); } finally { guardar(); } break;
      case 'salida': T.salida(s, id, d.motivo, d.hace); break;
      case 'ingreso': T.ingreso(s, id, d); break;
      case 'intento': T.intento(s, id, d.motivo); soloYo = true; break;
      case 'irat': T.responderIrat(s, id, d.pregunta, d.opcion); soloYo = true; break;
      case 'marcar': T.marcarRevisar(s, id, d.pregunta, !!d.revisar); soloYo = true; break;
      case 'entregar': T.entregarIrat(s, id); soloYo = true; break;
      case 'portavoz': T.portavoz(s, id, d.accion, disponible); break;
      case 'mirar': T.mirar(s, id, d.pregunta); break;
      case 'trat': T.responderTrat(s, id, d.pregunta, d.opcion); break;
      case 'apelar': T.apelar(s, id, d.pregunta, d.texto); break;
      case 'elegir': T.elegirCaso(s, id, d.pregunta, d.opcion); break;
      case 'caso': T.responderCaso(s, id, d.pregunta, d.opcion, d.texto); break;
      case 'par': T.evaluarPar(s, id, d.companero, d.puntos, d.comentario); soloYo = true; break;
      default: return json(res, { error: 'No encontrado' }, 404);
    }
    guardar(); avisar(soloYo ? [id] : equipoDe(s, id));
    json(res, { ok: true });
  }

  /* ---------- Rutas del docente ---------- */
  const resumen = () => ({
    guardado: { tipo: almacen.tipo, error: almacen.error },
    cursos: db.cursos, actividades: db.actividades,
    sesiones: db.sesiones.map(s => ({ id: s.id, titulo: s.actividad.titulo, curso: s.cursoNombre, creada: s.creada, cerrada: s.cerrada, tipo: s.tipo, pausada: !!s.pausa, fase: s.fase, alumnos: s.alumnos.length })).reverse()
  });
  async function rutaDocente(req, res, ruta, q) {
    if (ruta === 'entrar') {
      const d = await cuerpo(req);
      await espera(demora);
      if (!timingSafeEqual(Buffer.from(hash(String(d.clave || ''))), Buffer.from(hash(clave)))) return json(res, { error: 'Contraseña incorrecta.' }, 401);
      const token = randomBytes(24).toString('hex');
      for (const [k, v] of Object.entries(db.tokens.docente)) if (v < Date.now()) delete db.tokens.docente[k];
      db.tokens.docente[hash(token)] = Date.now() + 7 * DIA;
      ponerGalleta(req, res, 'tbl_docente', token, 7); guardar();
      return json(res, { ok: true });
    }
    if (!esDocente(req)) return json(res, { error: 'Entra con tu contraseña.', entrar: true }, 401);
    const buscar = id => db.sesiones.find(s => s.id === id) || (() => { throw new T.ErrorTBL('Esa clase ya no existe.'); })();

    if (req.method === 'GET') {
      if (ruta === 'datos') return json(res, resumen());
      if (ruta === 'vivo' || ruta === 'proyector') {
        abrirSSE(res);
        const c = { res, sesionId: q.get('id'), vista: ruta === 'vivo' ? T.vistaDocente : T.vistaProyector };
        docentes.add(c); res.on('close', () => docentes.delete(c));
        emitir(res, 'guardado', { error: almacen.error });
        const s = db.sesiones.find(x => x.id === c.sesionId);
        return emitir(res, 'vista', s ? c.vista(s, enLinea) : null);
      }
      if (ruta === 'notas.csv') return descargar(res, 'notas.csv', 'text/csv', T.csvNotas(buscar(q.get('id'))));
      if (ruta === 'asistencia.csv') return descargar(res, 'asistencia.csv', 'text/csv', T.csvAsistencia(buscar(q.get('id'))));
      if (ruta === 'incidentes.csv') return descargar(res, 'incidentes.csv', 'text/csv', T.csvIncidentes(buscar(q.get('id'))));
      if (ruta === 'respaldo') return descargar(res, `respaldo-tbl-${new Date().toISOString().slice(0, 10)}.json`, 'application/json', JSON.stringify({ ...db, tokens: undefined }));
      return json(res, { error: 'No encontrado' }, 404);
    }

    const d = await cuerpo(req, ruta === 'restaurar' ? 5e7 : 1e6);
    let extra = {};
    switch (ruta) {
      case 'latido': return json(res, { ok: true });
      case 'salir': delete db.tokens.docente[hash(galletas(req).tbl_docente)]; ponerGalleta(req, res, 'tbl_docente', '', 0); break;
      case 'curso': { const c = T.guardarCurso(db, d); extra.id = c.id; const s = db.sesiones.find(x => x.cursoId === c.id && !x.cerrada); if (s) avisar(todos(s)); break; }
      case 'curso/borrar':
        if (db.sesiones.some(s => s.cursoId === d.id && !s.cerrada)) throw new T.ErrorTBL('Cierra primero la clase abierta de este curso.');
        db.cursos = db.cursos.filter(c => c.id !== d.id); break;
      case 'actividad': extra.id = T.guardarActividad(db, d).id; break;
      case 'actividad/duplicar': extra.id = T.duplicarActividad(db, d.id).id; break;
      case 'actividad/descartar': T.descartarBorrador(db, d.id); break;
      case 'actividad/borrar': db.actividades = db.actividades.filter(a => a.id !== d.id); break;
      case 'revisar': { const con = r => ({ ...r, preguntas: r.preguntas.map(p => ({ ...p, masLarga: correctaMasLarga(p) })) }); return json(res, { rat: con(leerPreguntas(d.rat)), casos: con(leerCasos(d.casos)) }); }
      case 'sesion/crear': { const s = T.crearSesion(db, d); extra.id = s.id; avisar(todos(s)); break; }
      case 'sesion/borrar':
        if (!buscar(d.id).cerrada) throw new T.ErrorTBL('Cierra la clase antes de borrarla.');
        db.sesiones = db.sesiones.filter(s => s.id !== d.id); break;
      case 'sesion/pausar': case 'sesion/reanudar': case 'sesion/fase': case 'sesion/tiempo': case 'sesion/cerrar': case 'sesion/alumno': case 'sesion/apelacion': case 'sesion/liberar': case 'sesion/asistencia': case 'sesion/pares': case 'sesion/portavoz': case 'sesion/etapa': case 'sesion/justificacion': {
        const s = buscar(d.id);
        if (s.cerrada && !['sesion/apelacion', 'sesion/asistencia', 'sesion/pares', 'sesion/justificacion'].includes(ruta)) throw new T.ErrorTBL('Esta clase ya está cerrada.');
        if (ruta === 'sesion/pausar') T.pausar(s);
        const otra = ruta === 'sesion/reanudar' && T.otraEnMarcha(db, s);
        if (otra) throw new T.ErrorTBL(`Este curso tiene «${otra.actividad.titulo}» en marcha. Ciérrala o ponla en pausa antes de reanudar.`);
        if (ruta === 'sesion/reanudar') T.reanudar(s, d.fase, Date.now(), enLinea);
        if (ruta === 'sesion/fase') T.cambiarFase(s, d.fase, Date.now(), enLinea);
        if (ruta === 'sesion/tiempo') T.sumarTiempo(s, d.segundos);
        if (ruta === 'sesion/alumno') T.accionDocente(s, d.alumno, d.accion);
        if (ruta === 'sesion/asistencia') T.corregirAsistencia(s, d.alumno, d.fase, !!d.presente);
        if (ruta === 'sesion/portavoz') T.nombrarPortavoz(s, d.alumno, enLinea);
        if (ruta === 'sesion/etapa') (d.accion === 'mostrar' ? T.mostrarEtapa : T.abrirEtapa)(s, d.etapa);
        if (ruta === 'sesion/justificacion') T.calificarJustificacion(s, d.equipo, d.etapa, !!d.valida);
        if (ruta === 'sesion/pares') T.decidirPares(s, d.alumno, d.puntos);
        if (ruta === 'sesion/liberar') T.liberar(s, d.pregunta, !!d.mostrar);
        if (ruta === 'sesion/apelacion') T.resolverApelacion(s, d.apelacion, !!d.aceptar);
        if (ruta === 'sesion/cerrar') { T.finVigilancia(s); s.cerrada = true; s.finFase = null; s.pausa = null; }
        avisar(todos(s)); break;
      }
      case 'restaurar': {
        const ok = ['cursos', 'actividades', 'sesiones'].every(k => Array.isArray(d[k])) && d.version === 1;
        if (!ok) throw new T.ErrorTBL('Ese archivo no es un respaldo de esta plataforma.');
        Object.assign(db, { cursos: d.cursos, actividades: d.actividades, sesiones: d.sesiones }); avisar([...alumnos.keys()]); break;
      }
      default: return json(res, { error: 'No encontrado' }, 404);
    }
    guardar(); json(res, { ok: true, ...extra });
  }

  const servidor = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Referrer-Policy', 'same-origin');
      const m = url.pathname.match(/^\/api\/(alumno|docente)\/(.+)$/);
      if (m) return await (m[1] === 'alumno' ? rutaAlumno(req, res, m[2]) : rutaDocente(req, res, m[2], url.searchParams));
      const archivo = Object.hasOwn(ESTATICOS, url.pathname) && ESTATICOS[url.pathname];
      if (!archivo || !['GET', 'HEAD'].includes(req.method)) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('No encontrado'); }
      if (archivo.startsWith('public/')) res.setHeader('Content-Security-Policy', CSP);
      res.writeHead(200, { 'Content-Type': TIPOS[path.extname(archivo)] + '; charset=utf-8', 'Cache-Control': 'no-cache' });
      res.end(fs.readFileSync(path.join(RAIZ, archivo)));
    } catch (e) {
      if (!(e instanceof T.ErrorTBL)) console.error(e);
      if (res.headersSent) return res.end();
      json(res, { error: e instanceof T.ErrorTBL ? e.message : 'Algo falló en el servidor. Inténtalo de nuevo.' }, e instanceof T.ErrorTBL ? 400 : 500);
    }
  });
  servidor.apagar = async () => {
    clearInterval(pulso); clearInterval(ronda); clearTimeout(porEnviar);
    servidor.close(); servidor.closeAllConnections();
    return almacen.cerrar();
  };
  return servidor;
}

/* ---------- Arranque ---------- */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const carpeta = process.env.CARPETA_DATOS || path.join(RAIZ, 'data');
  let clave = process.env.CLAVE_DOCENTE;
  if (clave && clave.length < 10) { console.error('CLAVE_DOCENTE debe tener al menos 10 caracteres.'); process.exit(1); }
  if (!clave) {
    fs.mkdirSync(carpeta, { recursive: true });
    const archivo = path.join(carpeta, 'clave-docente.txt');
    if (!fs.existsSync(archivo)) fs.writeFileSync(archivo, randomBytes(9).toString('base64url') + '\n', { mode: 0o600 });
    clave = fs.readFileSync(archivo, 'utf8').trim();
    console.log(`\n  Contraseña del docente: ${clave}   (guardada en ${archivo})`);
  }
  const puerto = Number(process.env.PORT) || 3000;
  const baseDatos = process.env.DATABASE_URL;
  let servidor;
  for (let intento = 1; !servidor; intento++) {
    try { servidor = await crearServidor({ carpeta, baseDatos, clave }); }
    catch (e) {
      console.error(`No se pudieron abrir los datos (intento ${intento} de 5): ${e.message}`);
      if (!baseDatos || intento === 5) process.exit(1);
      await new Promise(r => setTimeout(r, 3000));
    }
  }
  console.log(baseDatos ? '\n  Datos: base de datos en la nube' : `\n  Datos: ${carpeta}`);
  servidor.listen(puerto, () => {
    console.log(`\n  Docente:      http://localhost:${puerto}/docente`);
    for (const r of Object.values(os.networkInterfaces()).flat()) if (r.family === 'IPv4' && !r.internal) console.log(`  Estudiantes:  http://${r.address}:${puerto}   (en la misma red wifi)`);
    console.log('');
  });
  for (const senal of ['SIGINT', 'SIGTERM']) process.on(senal, async () => { await servidor.apagar(); process.exit(0); });
}
