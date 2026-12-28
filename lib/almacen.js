import fs from 'node:fs';
import path from 'node:path';

/* Base de datos mínima: un JSON en memoria que se vuelca a disco de forma atómica. */
export function abrirAlmacen(carpeta, inicial) {
  fs.mkdirSync(carpeta, { recursive: true });
  const archivo = path.join(carpeta, 'tbl.json');
  let db;
  if (fs.existsSync(archivo)) db = JSON.parse(fs.readFileSync(archivo, 'utf8'));
  else db = inicial();
  let pendiente = null;
  const volcar = () => {
    clearTimeout(pendiente); pendiente = null;
    const tmp = archivo + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db), { mode: 0o600 });
    fs.renameSync(tmp, archivo); // o queda el archivo viejo o el nuevo, nunca uno a medias
  };
  const guardar = () => {
    pendiente ??= setTimeout(() => {
      try { volcar(); } catch (e) { console.error('No se pudo guardar en disco:', e.message); }
    }, 300);
  };
  return { db, guardar, volcar };
}
