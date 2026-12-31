import { createHash, randomInt } from 'node:crypto';
import { leerPreguntas, leerCasos, nuevoId } from './preguntas.js';
import { evaluarSalida } from '../politica.js';

export const FASES = ['espera', 'irat', 'trat', 'apelaciones', 'aclaracion', 'aplicacion', 'revelar', 'pares', 'fin'];
const PUNTOS_TRAT = [4, 2, 1, 0]; // según el intento en que aciertan (método IF-AT)
const MAX_INTENTOS = 3;
const GRACIA_MS = 2000;           // margen de red al terminar el tiempo
const MOTIVOS = ['pestana', 'ventana', 'pantalla', 'recarga', 'desconexion'];
const INTENTOS = ['copiar', 'pegar', 'menu', 'captura', 'atajo', 'imprimir'];

export class ErrorTBL extends Error {}
const falla = m => { throw new ErrorTBL(m); };
const recorta = (t, n) => String(t ?? '').trim().slice(0, n);
const entre = (v, min, max, def) => { const n = Number(v); return Number.isFinite(n) && v !== '' && v != null ? Math.min(max, Math.max(min, n)) : def; };

/* ---------- Cursos ---------- */
const LETRAS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // sin 0/O ni 1/I/L
function nuevoCodigo(db) {
  const usados = new Set(db.cursos.flatMap(c => c.alumnos.map(a => a.codigo)));
  let c;
  do c = Array.from({ length: 6 }, () => LETRAS[randomInt(LETRAS.length)]).join(''); while (usados.has(c));
  return c;
}

export function guardarCurso(db, { id, nombre, lista, tamano }) {
  nombre = recorta(nombre, 100) || falla('Escribe el nombre del curso.');
  const previo = id ? db.cursos.find(c => c.id === id) || falla('Ese curso ya no existe.') : null;
  const vistos = new Set(), alumnos = [];
  for (const linea of String(lista || '').split(/\r?\n/)) {
    if (!linea.trim()) continue;
    const corte = Math.max(linea.lastIndexOf(';'), linea.lastIndexOf('\t'));
    const n = recorta(corte < 0 ? linea : linea.slice(0, corte), 100);
    const equipo = corte < 0 ? '' : recorta(linea.slice(corte + 1), 40);
    if (!n) continue;
    const clave = n.toLocaleLowerCase('es');
    if (vistos.has(clave)) falla(`«${n}» aparece dos veces. Añade un segundo apellido para distinguirlos.`);
    vistos.add(clave);
    const antes = previo?.alumnos.find(a => a.nombre.toLocaleLowerCase('es') === clave);
    alumnos.push({ id: antes?.id || nuevoId(), nombre: n, equipo, codigo: antes?.codigo || nuevoCodigo(db) });
  }
  if (!alumnos.length) falla('Añade al menos un estudiante.');
  if (new Set(alumnos.map(a => a.codigo)).size < alumnos.length) falla('Se repitió un código; vuelve a guardar.');

  // Quien no tenga equipo se reparte al azar en grupos parejos.
  const sueltos = alumnos.filter(a => !a.equipo);
  if (sueltos.length) {
    for (let i = sueltos.length - 1; i > 0; i--) { const j = randomInt(i + 1); [sueltos[i], sueltos[j]] = [sueltos[j], sueltos[i]]; }
    const cuantos = Math.max(1, Math.round(sueltos.length / entre(tamano, 2, 12, 5)));
    const usados = new Set(alumnos.map(a => a.equipo)), nombres = [];
    for (let k = 1; nombres.length < cuantos; k++) if (!usados.has(`Equipo ${k}`)) nombres.push(`Equipo ${k}`);
    sueltos.forEach((a, i) => { a.equipo = nombres[i % cuantos]; });
  }
  const curso = previo || { id: nuevoId() };
  Object.assign(curso, { nombre, alumnos });
  if (!previo) db.cursos.push(curso);

  // Si hay una clase en marcha, incorpora a quien llegó tarde o cambió de equipo.
  for (const s of db.sesiones.filter(x => x.cursoId === curso.id && !x.cerrada)) for (const a of alumnos) {
    const ya = s.alumnos.find(x => x.id === a.id), equipo = esPrueba(s) ? s.cursoNombre : a.equipo;
    if (ya) Object.assign(ya, { nombre: a.nombre, equipo });
    else s.alumnos.push({ id: a.id, nombre: a.nombre, equipo });
  }
  return curso;
}

/* ---------- Pruebas normales, fuera de TBL ----------
   Son clases con tipo 'prueba' y solo tres fases: inicio, prueba individual y resultados. No usan
   equipos: todo el curso figura como un único grupo, con el nombre del curso. */
export const esPrueba = s => s?.tipo === 'prueba';
const tipoDe = d => d.tipo === 'prueba' ? { tipo: 'prueba' } : {};

/* ---------- Actividades ---------- */
/* Un borrador guarda los textos tal como están, aunque tengan errores. Si la actividad ya estaba
   publicada, su versión publicada no se toca: los cambios esperan en «edicion». */
function guardarBorrador(db, d) {
  const previa = d.id ? db.actividades.find(a => a.id === d.id) || falla('Esa actividad ya no existe.') : null;
  const edicion = { titulo: recorta(d.titulo, 150) || 'Sin título', enlace: recorta(d.enlace, 500), indicaciones: recorta(d.indicaciones, 5000), ratTexto: String(d.rat || ''), casosTexto: String(d.casos || '') };
  const act = previa || { id: nuevoId(), ...tipoDe(d), borrador: true, rat: [], casos: [] };
  if (act.borrador) Object.assign(act, edicion);
  act.edicion = edicion;
  if (!previa) db.actividades.push(act);
  return act;
}
export function descartarBorrador(db, id) {
  const act = db.actividades.find(a => a.id === id) || falla('Esa actividad ya no existe.');
  if (act.borrador) falla('Esta actividad solo existe como borrador. Si no la quieres, bórrala.');
  delete act.edicion;
}
export function duplicarActividad(db, id) {
  const i = db.actividades.findIndex(a => a.id === id);
  if (i < 0) falla('Esa actividad ya no existe.');
  const copia = { ...structuredClone(db.actividades[i]), id: nuevoId() };
  copia.titulo = `${copia.titulo.slice(0, 140)} (copia)`;
  if (copia.edicion) copia.edicion.titulo = copia.titulo;
  db.actividades.splice(i + 1, 0, copia);
  return copia;
}
export function guardarActividad(db, d) {
  if (d.borrador) return guardarBorrador(db, d);
  const titulo = recorta(d.titulo, 150) || falla('Escribe el título de la actividad.');
  const enlace = recorta(d.enlace, 500);
  if (enlace && !/^(https?:\/\/|\/material\/)/.test(enlace)) falla('El enlace del material debe empezar por https://');
  const rat = leerPreguntas(d.rat), casos = leerCasos(d.casos);
  const errores = [...rat.errores.map(e => 'Prueba · ' + e), ...casos.errores.map(e => 'Casos · ' + e)];
  if (!rat.preguntas.length) errores.push('Escribe al menos una pregunta para la prueba.');
  if (errores.length) falla(errores.join('\n'));
  const previa = d.id ? db.actividades.find(a => a.id === d.id) || falla('Esa actividad ya no existe.') : null;
  const act = previa || { id: nuevoId(), ...tipoDe(d) };
  Object.assign(act, {
    titulo, enlace, indicaciones: recorta(d.indicaciones, 5000),
    ratTexto: String(d.rat), casosTexto: String(d.casos || ''), rat: rat.preguntas, casos: casos.preguntas
  });
  delete act.borrador; delete act.edicion;
  if (!previa) db.actividades.push(act);
  return act;
}

/* ---------- Sesiones ---------- */
// La otra clase o prueba del mismo curso que los estudiantes tienen delante ahora mismo.
export const otraEnMarcha = (db, s) => db.sesiones.find(x => x !== s && x.cursoId === s.cursoId && !x.cerrada && !x.pausa);
export function crearSesion(db, { cursoId, actividadId, tipo, config = {} }, ahora = Date.now()) {
  const prueba = tipo === 'prueba';
  const curso = db.cursos.find(c => c.id === cursoId) || falla('Elige un curso.');
  const act = db.actividades.find(a => a.id === actividadId) || falla('Elige una actividad.');
  if (act.borrador) falla('Esa actividad es un borrador. Termínala y guárdala antes de usarla.');
  // Una clase TBL en pausa no impide tomar una prueba, ni al revés.
  const choca = db.sesiones.find(s => s.cursoId === cursoId && !s.cerrada && (!s.pausa || esPrueba(s) === prueba));
  if (choca) falla(`Ese curso ya tiene una ${esPrueba(choca) ? 'prueba' : 'clase'} abierta. ${esPrueba(choca) === prueba ? 'Ciérrala' : 'Páusala o ciérrala'} antes de iniciar otra.`);
  const s = {
    id: nuevoId(), ...tipoDe({ tipo }), reglas: 3, cursoId, cursoNombre: curso.nombre, creada: ahora, cerrada: false,
    codigo: nuevoCodigoDia(), asistencia: {}, cambiosAsistencia: [], abiertas: {},
    actividad: structuredClone({ titulo: act.titulo, enlace: act.enlace, indicaciones: act.indicaciones, rat: act.rat, casos: prueba ? [] : act.casos }),
    alumnos: curso.alumnos.map(({ id, nombre, equipo }) => ({ id, nombre, equipo: prueba ? curso.nombre : equipo })),
    config: {
      minutos: { irat: entre(config.minIrat, 0, 240, 15), trat: entre(config.minTrat, 0, 240, 20), aplicacion: entre(config.minApp, 0, 240, 10),
        apelaciones: entre(config.minApelaciones, 0, 240, 0), aclaracion: entre(config.minAclaracion, 0, 240, 0), revelar: entre(config.minDiscusion, 0, 240, 0) },
      pesos: { irat: entre(config.pesoIrat, 0, 100, 4), trat: entre(config.pesoTrat, 0, 100, 2), app: entre(config.pesoApp, 0, 100, config.pares ? 3 : 4), pares: entre(config.pesoPares, 0, 100, 1) },
      pares: !!config.pares,
      barajar: config.barajar !== false,
      vigilar: { irat: config.vigilarIrat !== false, trat: config.vigilarTrat !== false }
    },
    fase: 'espera', finFase: null,
    irat: {}, trat: {}, portavoz: {}, apelaciones: [], app: {}, etapas: {}, elecciones: {}, justificaciones: {}, pares: {}, vig: {}
  };
  if (prueba) {
    s.config = { minutos: { irat: entre(config.minIrat, 0, 240, 30) }, pesos: { irat: entre(config.notaMaxima, 1, 100, 10) }, pares: false,
      barajar: config.barajar !== false, vigilar: { irat: config.vigilarIrat !== false }, verRespuestas: !!config.verRespuestas };
  } else prepararTurnos(db, s);
  db.sesiones.push(s);
  return s;
}

export const sesionDeAlumno = (db, alumnoId) => {
  const suyas = db.sesiones.filter(s => !s.cerrada && s.alumnos.some(a => a.id === alumnoId));
  return suyas.find(s => !s.pausa) || suyas.at(-1); // si una está en pausa, manda la que está en marcha
};
export const vigilada = s => !!s.config.vigilar[s.fase] && !s.cerrada && !s.pausa;
// En una prueba normal, quien entrega puede irse: deja de vigilarse. En TBL sigue, porque viene la prueba en equipo.
const vigilado = (s, id) => vigilada(s) && !(esPrueba(s) && s.irat[id]?.entregado);
export const fasesDe = s => esPrueba(s) ? ['espera', 'irat', 'fin'] : FASES.filter(f => (s.actividad.casos.length || (f !== 'aplicacion' && f !== 'revelar'))
  && (f !== 'pares' || s.config.pares !== false)); // las clases anteriores no tienen esta opción y conservan la fase

export function cambiarFase(s, fase, ahora = Date.now(), enLinea = null) {
  if (s.cerrada) falla('Esta clase ya está cerrada.');
  if (s.pausa) falla('La clase está en pausa. Reanúdala primero.');
  if (!fasesDe(s).includes(fase)) falla('Fase no válida.');
  s.fase = fase;
  if (s.abiertas) s.abiertas[fase] = true;
  if (fase !== 'irat') for (const v of Object.values(s.vig)) v.bloqueado = false; // el bloqueo es solo de la prueba individual
  const min = s.config.minutos[fase];
  s.finFase = min && !(porEtapas(s) && fase === 'aplicacion') ? ahora + min * 60000 : null; // en los casos, el reloj es de cada etapa
  if (porEtapas(s)) for (const e of Object.values(s.etapas)) {
    if (fase === 'revelar') e.estado = 'mostrada'; else if (e.estado === 'abierta') e.estado = 'cerrada';
  }
  if (!vigilada(s)) finVigilancia(s, ahora);
  if (enLinea && FASES_EQUIPO.includes(fase)) asignarPortavoces(s, enLinea);
}
/* Pausa: para repartir una actividad entre varios días. Congela el reloj y oculta todo. */
export function pausar(s, ahora = Date.now()) {
  if (s.cerrada) falla('Esta clase ya está cerrada.');
  if (s.pausa) return;
  finVigilancia(s, ahora, true);
  s.pausa = { desde: ahora, restante: s.finFase ? Math.max(0, s.finFase - ahora) : null };
  s.finFase = null;
}
export function reanudar(s, fase, ahora = Date.now(), enLinea = null) {
  if (s.cerrada) falla('Esta clase ya está cerrada.');
  if (!s.pausa) return;
  if (fase && !fasesDe(s).includes(fase)) falla('Fase no válida.');
  const { restante, desde } = s.pausa;
  // Otro día, otro código. Una pausa corta en la misma clase no obliga a repetirlo.
  if (s.reglas >= 2 && ahora - desde > 2 * 3600000) s.codigo = nuevoCodigoDia(s.codigo);
  s.pausa = null;
  if (fase && fase !== s.fase) cambiarFase(s, fase, ahora, enLinea);
  else s.finFase = restante == null ? null : ahora + restante;
}
export function finVigilancia(s, ahora = Date.now(), conservarBloqueo = false) {
  for (const v of Object.values(s.vig)) {
    if (v.fuera) cerrarSalida(s, v, ahora, false);
    v.dentro = false;
    if (!conservarBloqueo) v.bloqueado = false;
  }
}
export function sumarTiempo(s, segundos, ahora = Date.now()) {
  if (s.pausa) falla('La clase está en pausa.');
  if (['espera', 'pares', 'fin'].includes(s.fase)) falla('Esta fase no tiene tiempo límite.');
  if (porEtapas(s) && s.fase === 'aplicacion' && !etapaAbierta(s)) falla('Abre primero una etapa.');
  s.finFase = Math.max(ahora, Math.max(s.finFase ?? ahora, ahora) + entre(segundos, -3600, 3600, 60) * 1000);
}
export const vencida = (s, ahora = Date.now()) => !conTiempo(s, ahora);
const conTiempo = (s, ahora) => !s.finFase || ahora <= s.finFase + GRACIA_MS;

/* ---------- Casos por etapas ----------
   Clases con reglas 3 o más. s.etapas[pid].estado: sin entrada = no abierta (no se envía a nadie),
   'abierta' = se responde, 'cerrada' = ya no se responde, 'mostrada' = todos ven lo de todos. */
const porEtapas = s => s.reglas >= 3;
const estadoEtapa = (s, pid) => s.etapas?.[pid]?.estado || 'sin_abrir';
const etapaAbierta = s => s.actividad.casos.find(p => estadoEtapa(s, p.id) === 'abierta');
const etapasAbiertas = s => s.actividad.casos.filter(p => estadoEtapa(s, p.id) !== 'sin_abrir');
const exigirCasos = s => {
  if (!porEtapas(s)) falla('Esta clase se creó antes de que existieran las etapas.');
  if (s.fase !== 'aplicacion' || s.pausa || s.cerrada) falla('Las etapas se manejan durante la fase «Casos».');
};
export function abrirEtapa(s, pid, ahora = Date.now()) {
  exigirCasos(s);
  const casos = s.actividad.casos, p = preguntaDe(casos, pid);
  if (estadoEtapa(s, pid) === 'mostrada') falla('Los equipos ya vieron las respuestas de esta etapa.');
  if (estadoEtapa(s, pid) === 'abierta') return;
  if (casos.slice(0, casos.indexOf(p)).some(x => estadoEtapa(s, x.id) === 'sin_abrir')) falla('Abre las etapas en orden.');
  const antes = etapaAbierta(s);
  if (antes) s.etapas[antes.id].estado = 'cerrada';
  s.etapas[pid] = { estado: 'abierta' };
  const min = p.minutos ?? s.config.minutos.aplicacion;
  s.finFase = min ? ahora + min * 60000 : null;
}
export function mostrarEtapa(s, pid) {
  exigirCasos(s);
  preguntaDe(s.actividad.casos, pid);
  const e = s.etapas[pid] || falla('Esa etapa todavía no se ha abierto.');
  if (e.estado === 'abierta') s.finFase = null;
  e.estado = 'mostrada';
}
const exigirEtapa = (s, pid, ahora) => {
  const p = preguntaDe(s.actividad.casos, pid);
  if (estadoEtapa(s, pid) !== 'abierta') falla('Esta etapa no está abierta.');
  if (!conTiempo(s, ahora)) falla('Se acabó el tiempo.');
  return p;
};
export function elegirCaso(s, id, pid, oid, ahora = Date.now()) {
  exigir(s, id, 'aplicacion');
  const a = alumnoDe(s, id);
  if (!porEtapas(s)) falla('Esta clase no usa elección individual.');
  opcionDe(exigirEtapa(s, pid, ahora), oid);
  const mias = s.elecciones[pid] ??= {};
  if (mias[id] && s.app[a.equipo]?.[pid]) falla('Tu equipo ya envió su respuesta.');
  mias[id] = oid;
}
export function calificarJustificacion(s, equipo, pid, valida) {
  if (!porEtapas(s)) falla('Esta clase se creó antes de que se calificaran las justificaciones.');
  preguntaDe(s.actividad.casos, pid);
  if (!s.app[equipo]?.[pid]) falla('Ese equipo no envió respuesta.');
  if (estadoEtapa(s, pid) === 'abierta' && !s.cerrada) falla('Podrás calificarla cuando cierres la etapa: el equipo todavía puede cambiarla.');
  (s.justificaciones[equipo] ??= {})[pid] = !!valida;
}
/* Cada etapa vale 10: 8 por la opción correcta y 2 por la justificación.
   Si no hay opción correcta, una justificación válida vale la etapa completa. */
function puntosEtapa(s, equipo, p) {
  const r = s.app[equipo]?.[p.id], valida = !!s.justificaciones[equipo]?.[p.id];
  if (!r) return 0;
  return p.correcta ? (r.oid === p.correcta ? 8 : 0) + (valida ? 2 : 0) : valida ? 10 : 0;
}
const sinCalificar = (s, equipo) => etapasAbiertas(s).filter(p => s.app[equipo]?.[p.id] && s.justificaciones[equipo]?.[p.id] == null).length;
function rotulo(s, p) {
  const casos = s.actividad.casos, i = casos.indexOf(p), n = p.caso ?? i + 1; // los casos antiguos no llevan número
  if (casos.filter((x, j) => (x.caso ?? j + 1) === n).length === 1) return `Caso ${n}`;
  return `${casos.some((x, j) => (x.caso ?? j + 1) !== n) ? `Caso ${n} · ` : ''}Etapa ${p.etapa}`;
}

/* ---------- Asistencia ----------
   Un código de 4 cifras por día, igual para todo el grupo, que se muestra en el aula.
   Quien lo confirmó y está conectado mientras una fase tiene tiempo queda presente en ella.
   Las clases creadas antes de esta versión (sin «reglas») no llevan asistencia. */
const FASES_ASISTENCIA = FASES.filter(f => f !== 'espera' && f !== 'fin');
function nuevoCodigoDia(anterior) {
  let c; do c = String(randomInt(10000)).padStart(4, '0'); while (c === anterior);
  return c;
}
const asisDe = (s, id) => s.asistencia[id] ??= { confirmado: null, fallos: 0, espera: 0, fases: {} };
export const confirmado = (s, id) => !(s.reglas >= 2) || s.asistencia[id]?.confirmado === s.codigo;
const presente = (s, id, fase) => !!s.asistencia[id]?.fases[fase]?.presente;
function marcarPresente(s, id, ahora) {
  if (!(s.reglas >= 2) || s.cerrada || s.pausa || !FASES_ASISTENCIA.includes(s.fase) || !confirmado(s, id) || !conTiempo(s, ahora)) return false;
  const f = asisDe(s, id).fases;
  if (f[s.fase]) return false; // ya estaba, o la docente lo decidió a mano
  f[s.fase] = { presente: true, por: 'codigo', t: ahora };
  return true;
}
export function registrarPresencia(s, enLinea, ahora = Date.now()) {
  let cambio = false;
  if (s.reglas >= 2) for (const a of s.alumnos) if (enLinea(a.id)) cambio = marcarPresente(s, a.id, ahora) || cambio;
  return cambio;
}
export function confirmarAsistencia(s, id, codigo, ahora = Date.now()) {
  alumnoDe(s, id);
  if (s.pausa) falla('La clase está en pausa.');
  if (confirmado(s, id)) return;
  const a = asisDe(s, id);
  if (ahora < a.espera) falla('Demasiados intentos. Espera un minuto o pide ayuda a tu docente.');
  if (String(codigo ?? '').trim() !== s.codigo) {
    if (++a.fallos >= 5) { a.fallos = 0; a.espera = ahora + 60000; }
    falla('Ese no es el código de hoy. Míralo en la pantalla del aula.');
  }
  a.fallos = 0; a.confirmado = s.codigo;
  marcarPresente(s, id, ahora);
}
export function corregirAsistencia(s, id, fase, esta, ahora = Date.now()) {
  if (!(s.reglas >= 2)) falla('Esta clase se creó antes de que existiera la asistencia.');
  const al = alumnoDe(s, id), a = asisDe(s, id);
  if (fase === 'codigo') { // entra hoy sin escribir el código
    if (confirmado(s, id)) return;
    a.confirmado = s.codigo;
    s.cambiosAsistencia.push({ t: ahora, alumno: al.nombre, fase: s.fase, cambio: 'admitido sin código' });
    return;
  }
  if (!FASES_ASISTENCIA.includes(fase) || !s.abiertas[fase]) falla('Esa fase todavía no se ha abierto.');
  if (presente(s, id, fase) === !!esta && a.fases[fase]?.por === 'docente') return;
  a.fases[fase] = { presente: !!esta, por: 'docente', t: ahora };
  s.cambiosAsistencia.push({ t: ahora, alumno: al.nombre, fase, cambio: esta ? 'marcado presente' : 'marcado ausente' });
}

/* ---------- Vigilancia ---------- */
export function vigDe(s, alumnoId) {
  return s.vig[alumnoId] ??= { dentro: false, fuera: null, bloqueado: false, exento: false, incidentes: [], avisos: {} };
}
export const puedeTrabajar = (s, id) => {
  if (!vigilado(s, id)) return true;
  const v = vigDe(s, id);
  return v.exento || (v.dentro && !v.fuera && !v.bloqueado);
};
function anotar(v, datos) {
  const inc = { id: nuevoId(), ...datos };
  v.incidentes.push(inc);
  if (v.incidentes.length > 300) v.incidentes.shift(); // tope por si alguien envía avisos en bucle
  return inc;
}
export function salida(s, id, motivo, haceMs = 0, ahora = Date.now()) {
  if (!vigilado(s, id) || !MOTIVOS.includes(motivo)) return;
  const v = vigDe(s, id);
  if (v.exento || (!v.dentro && !v.fuera)) return;
  const desde = ahora - entre(haceMs, 0, 600000, 0);
  if (v.fuera) {
    // El servidor vio la desconexión antes de que llegara el motivo verdadero.
    if (v.fuera.motivo === 'desconexion' && motivo !== 'desconexion') {
      v.fuera.motivo = motivo; v.fuera.desde = Math.min(v.fuera.desde, desde);
      const inc = v.incidentes.find(i => i.id === v.fuera.inc);
      if (inc) Object.assign(inc, { motivo, t: v.fuera.desde });
    }
    return;
  }
  v.dentro = false;
  const inc = anotar(v, { t: desde, tipo: 'salida', motivo, fase: s.fase, segundos: null, accion: null });
  v.fuera = { motivo, desde, inc: inc.id };
}
function cerrarSalida(s, v, ahora, evaluar = true) {
  const segundos = Math.max(0, Math.round((ahora - v.fuera.desde) / 100) / 10);
  const inc = v.incidentes.find(i => i.id === v.fuera.inc);
  const otras = v.incidentes.filter(i => i.tipo === 'salida' && i !== inc);
  const accion = evaluar ? evaluarSalida({
    motivo: v.fuera.motivo, segundos, fase: s.fase,
    salidasPrevias: otras.filter(i => ['avisar', 'bloquear'].includes(i.accion) && !i.perdonada && i.motivo !== 'desconexion').length,
    segundosTotal: segundos + otras.filter(i => !i.perdonada && i.motivo !== 'desconexion').reduce((t, i) => t + (i.segundos || 0), 0)
  }) : 'avisar';
  if (inc) Object.assign(inc, { segundos, accion });
  v.fuera = null;
  if (accion === 'bloquear') v.bloqueado = true;
}
export function ingreso(s, id, equipo = {}, ahora = Date.now()) { // equipo.hace: ms de retraso si la red estaba caída
  if (!vigilado(s, id)) return;
  const v = vigDe(s, id);
  if (v.fuera) cerrarSalida(s, v, Math.max(v.fuera.desde, ahora - entre(equipo.hace, 0, 600000, 0)));
  v.dentro = true;
  v.avisos = { sinPantalla: !!equipo.sinPantalla, monitores: !!equipo.monitores };
}
export function intento(s, id, motivo, ahora = Date.now()) {
  if (!vigilado(s, id) || !INTENTOS.includes(motivo)) return;
  const v = vigDe(s, id);
  if (v.exento) return;
  const ultimo = v.incidentes.findLast(i => i.tipo === 'intento' && i.motivo === motivo);
  if (ultimo && ahora - ultimo.t < 10000) { ultimo.veces = (ultimo.veces || 1) + 1; return; }
  anotar(v, { t: ahora, tipo: 'intento', motivo, fase: s.fase });
}
export function otroDispositivo(s, id, ahora = Date.now()) {
  if (!vigilado(s, id)) return;
  const v = vigDe(s, id);
  if (v.dentro || v.fuera) anotar(v, { t: ahora, tipo: 'dispositivo', motivo: 'dispositivo', fase: s.fase });
}
export function accionDocente(s, id, accion) {
  if (!s.alumnos.some(a => a.id === id)) falla('Estudiante no encontrado.');
  const v = vigDe(s, id);
  if (accion === 'bloquear') v.bloqueado = true;
  else if (accion === 'desbloquear') {
    v.bloqueado = false;
    v.incidentes.forEach(i => { if (i.accion) i.perdonada = true; }); // empieza de cero, pero el registro queda
  } else if (accion === 'eximir') { v.exento = true; v.bloqueado = false; v.fuera = null; v.dentro = false; }
  else if (accion === 'vigilar') v.exento = false;
  else falla('Acción no válida.');
}

/* ---------- Trabajo del estudiante ---------- */
const alumnoDe = (s, id) => s.alumnos.find(a => a.id === id) || falla('No estás en esta clase.');
function exigir(s, id, ...fases) {
  if (s.pausa) falla('La clase está en pausa.');
  if (!fases.includes(s.fase)) falla('Esta fase ya terminó.');
  if (!confirmado(s, id)) falla('Escribe primero el código de asistencia.');
  if (!puedeTrabajar(s, id)) falla('Vuelve a la pantalla completa para continuar.');
}
function exigirPortavoz(s, a) {
  if (s.portavoz[a.equipo] !== a.id) falla('Solo quien tiene el turno de portavoz puede responder por el equipo.');
}
const preguntaDe = (lista, pid) => lista.find(p => p.id === pid) || falla('Pregunta no encontrada.');
const opcionDe = (p, oid) => p.opciones.find(o => o.id === oid) || falla('Opción no encontrada.');

export function responderIrat(s, id, pid, oid, ahora = Date.now()) {
  exigir(s, id, 'irat');
  if (!conTiempo(s, ahora)) falla('Se acabó el tiempo.');
  alumnoDe(s, id);
  opcionDe(preguntaDe(s.actividad.rat, pid), oid);
  const r = s.irat[id] ??= { resp: {}, entregado: null };
  if (r.entregado) falla('Ya entregaste la prueba.');
  r.resp[pid] = oid;
}
export function marcarRevisar(s, id, pid, si) {
  exigir(s, id, 'irat');
  alumnoDe(s, id); preguntaDe(s.actividad.rat, pid);
  const r = s.irat[id] ??= { resp: {}, entregado: null };
  if (r.entregado) falla('Ya entregaste la prueba.');
  r.revisar ??= {};
  if (si) r.revisar[pid] = true; else delete r.revisar[pid];
}
/* A cero la prueba se entrega sola. No se guarda, se calcula: si la docente da más tiempo, se reabre sola. */
const entregadaPorTiempo = (s, id, ahora) => s.fase === 'irat' && !s.irat[id]?.entregado && !conTiempo(s, ahora) && (!!s.irat[id] || presente(s, id, 'irat'));
export function entregarIrat(s, id, ahora = Date.now()) {
  exigir(s, id, 'irat');
  alumnoDe(s, id);
  (s.irat[id] ??= { resp: {}, entregado: null }).entregado ??= ahora;
  if (esPrueba(s)) vigDe(s, id).dentro = false;
}
/* ---------- Portavoz ----------
   Por equipo hay un único valor en s.portavoz: por construcción nunca puede haber dos. */
export const RELEVO_MS = 20000;
const FASES_EQUIPO = ['trat', 'apelaciones', 'aplicacion'];
// Rotación: primero quien menos veces ha respondido por su equipo en clases anteriores del curso.
function prepararTurnos(db, s) {
  s.turnos = {}; s.propuesto = {}; s.fuePortavoz = {};
  for (const x of db.sesiones) if (x.cursoId === s.cursoId)
    for (const id of x.fuePortavoz ? Object.keys(x.fuePortavoz) : Object.values(x.portavoz)) s.turnos[id] = (s.turnos[id] || 0) + 1;
}
const enOrden = (s, equipo) => s.alumnos.filter(a => a.equipo === equipo).sort((a, b) => (s.turnos?.[a.id] || 0) - (s.turnos?.[b.id] || 0));
const propuestoDe = (s, equipo) => s.alumnos.find(a => a.id === s.propuesto?.[equipo] && a.equipo === equipo) || enOrden(s, equipo)[0];
function asignarPortavoces(s, enLinea) {
  const listo = a => a && a.id && enLinea(a.id) && confirmado(s, a.id);
  for (const equipo of equiposDe(s)) {
    if (listo(s.alumnos.find(a => a.id === s.portavoz[equipo] && a.equipo === equipo))) continue;
    const elegido = [propuestoDe(s, equipo), ...enOrden(s, equipo)].find(listo);
    if (elegido) s.portavoz[equipo] = elegido.id;
  }
}
export function nombrarPortavoz(s, id, enLinea) {
  const a = alumnoDe(s, id);
  if (!FASES_EQUIPO.includes(s.fase) || s.pausa) { (s.propuesto ??= {})[a.equipo] = id; return; }
  if (!enLinea(id) || !confirmado(s, id)) falla(`${a.nombre} no está en la clase ahora mismo.`);
  s.portavoz[a.equipo] = id;
}
export function mirar(s, id, pid) {
  exigir(s, id, 'trat');
  const a = alumnoDe(s, id);
  exigirPortavoz(s, a);
  preguntaDe(s.actividad.rat, pid);
  (s.enPantalla ??= {})[a.equipo] = pid;
}
export function portavoz(s, id, accion, disponible) {
  const a = alumnoDe(s, id), actual = s.portavoz[a.equipo];
  if (s.pausa) falla('La clase está en pausa.');
  if (accion === 'soltar') { if (actual === id) delete s.portavoz[a.equipo]; return; }
  if (!confirmado(s, id)) falla('Escribe primero el código de asistencia.');
  if (!puedeTrabajar(s, id)) falla('Vuelve a la pantalla completa para continuar.');
  if (actual && actual !== id && s.alumnos.some(x => x.id === actual && x.equipo === a.equipo) && disponible(actual) && !vigDe(s, actual).bloqueado)
    falla('Tu equipo ya tiene portavoz. Pídele que ceda el turno o espera 20 segundos si se desconectó.');
  s.portavoz[a.equipo] = id;
}
// Una pregunta se cierra al acertar, tras tres fallos, o antes si ya solo queda una opción por descarte.
const cerradaTrat = (p, intentos = []) => intentos.includes(p.correcta) || intentos.length >= Math.min(MAX_INTENTOS, p.opciones.length - 1);
export function responderTrat(s, id, pid, oid, ahora = Date.now()) {
  exigir(s, id, 'trat');
  if (!conTiempo(s, ahora)) falla('Se acabó el tiempo.');
  const a = alumnoDe(s, id);
  exigirPortavoz(s, a);
  const p = preguntaDe(s.actividad.rat, pid);
  opcionDe(p, oid);
  const intentos = (s.trat[a.equipo] ??= {})[pid] ??= [];
  if (cerradaTrat(p, intentos)) falla('Esta pregunta ya está cerrada.');
  if (!intentos.includes(oid)) intentos.push(oid);
  (s.enPantalla ??= {})[a.equipo] = pid;
  (s.fuePortavoz ??= {})[id] = true;
}
export function apelar(s, id, pid, texto, ahora = Date.now()) {
  exigir(s, id, 'apelaciones');
  if (!conTiempo(s, ahora)) falla('Se acabó el tiempo para apelar.');
  const a = alumnoDe(s, id);
  exigirPortavoz(s, a);
  preguntaDe(s.actividad.rat, pid);
  texto = recorta(texto, 2000) || falla('Escribe el argumento de la apelación.');
  const ya = s.apelaciones.find(x => x.equipo === a.equipo && x.pid === pid);
  if (ya && ya.estado !== 'pendiente') falla('Esta apelación ya fue resuelta.');
  if (ya) ya.texto = texto;
  else s.apelaciones.push({ id: nuevoId(), equipo: a.equipo, pid, texto, por: a.nombre, estado: 'pendiente' });
}
export function resolverApelacion(s, apId, aceptar) {
  (s.apelaciones.find(x => x.id === apId) || falla('Apelación no encontrada.')).estado = aceptar ? 'aceptada' : 'rechazada';
}
export function responderCaso(s, id, pid, oid, texto, ahora = Date.now()) {
  exigir(s, id, 'aplicacion');
  if (!conTiempo(s, ahora)) falla('Se acabó el tiempo.');
  const a = alumnoDe(s, id);
  exigirPortavoz(s, a);
  if (porEtapas(s)) {
    const p = exigirEtapa(s, pid, ahora);
    if (p.opciones.length) {
      if (!s.elecciones[pid]?.[id]) falla('Marca primero tu elección individual.');
      if (!oid) falla('Elige la letra que envía tu equipo.');
      opcionDe(p, oid);
    } else oid = null;
    if (!recorta(texto, 2000)) falla(p.opciones.length ? 'Escriban por qué eligieron esa respuesta.' : 'Escriban la respuesta del equipo.');
  } else opcionDe(preguntaDe(s.actividad.casos, pid), oid);
  (s.fuePortavoz ??= {})[id] = true;
  (s.app[a.equipo] ??= {})[pid] = { oid, texto: recorta(texto, 2000) };
}
export function evaluarPar(s, id, otroId, puntos, comentario) {
  exigir(s, id, 'pares');
  const a = alumnoDe(s, id), otro = alumnoDe(s, otroId);
  if (id === otroId || otro.equipo !== a.equipo) falla('Solo puedes evaluar a tus compañeros de equipo.');
  if (![1, 2, 3, 4, 5].includes(puntos)) falla('Elige un puntaje de 1 a 5.');
  (s.pares[id] ??= {})[otroId] = { puntos, comentario: recorta(comentario, 1000) };
}

// Solo para quien no recibió ninguna evaluación de su equipo.
export function decidirPares(s, id, puntos) {
  const a = alumnoDe(s, id);
  if (!s.config.pares) falla('Esta clase no tiene evaluación de pares.');
  if (promedioPares(s, id) != null) falla(`El equipo ya evaluó a ${a.nombre}.`);
  if (![1, 2, 3, 4, 5].includes(puntos)) falla('Elige un puntaje de 1 a 5.');
  (s.paresDocente ??= {})[id] = puntos;
}

/* ---------- Calificación ---------- */
const apelada = (s, equipo, pid) => s.apelaciones.some(x => x.equipo === equipo && x.pid === pid && x.estado === 'aceptada');
export function puntosTrat(s, equipo, p) {
  if (apelada(s, equipo, p.id)) return PUNTOS_TRAT[0];
  const k = (s.trat[equipo]?.[p.id] || []).indexOf(p.correcta);
  return k < 0 ? 0 : PUNTOS_TRAT[k] ?? 0;
}
export function notas(s, a) {
  return s.reglas >= 2 ? notasPorPeso(s, a) : notasAntiguas(s, a);
}
const promedioPares = (s, id) => {
  const r = Object.values(s.pares).map(x => x[id]).filter(Boolean);
  return r.length ? r.reduce((t, x) => t + x.puntos, 0) / r.length : null;
};
/* Cada fase aporta su peso por la proporción lograda: 32 de 32 puntos con peso 2 son 2 de 2.
   Ausente en una fase = 0 en ella, aunque su equipo haya acertado todo.
   Las fases que no se han abierto no suman ni restan. */
function notasPorPeso(s, a) {
  const { rat, casos } = s.actividad, resp = s.irat[a.id]?.resp || {}, claves = casos.filter(p => p.correcta), p = s.config.pesos;
  const parte = (fase, peso, logrado, total, respondio, unidad) => {
    const abierta = !!s.abiertas[fase], esta = presente(s, a.id, fase);
    const estado = !abierta ? 'pendiente' : !esta ? 'ausente' : !respondio ? 'sin_responder' : 'presente';
    return { peso, estado, logrado: esta ? logrado : 0, total, unidad, valor: abierta && esta && total ? logrado / total * peso : 0 };
  };
  const partes = {
    irat: parte('irat', p.irat, rat.filter(q => resp[q.id] === q.correcta || apelada(s, a.equipo, q.id)).length, rat.length, Object.keys(resp).length, 'aciertos'),
    trat: parte('trat', p.trat, rat.reduce((t, q) => t + puntosTrat(s, a.equipo, q), 0), rat.length * PUNTOS_TRAT[0], Object.keys(s.trat[a.equipo] || {}).length, 'puntos')
  };
  if (esPrueba(s)) delete partes.trat;
  if (porEtapas(s)) {
    // Las etapas que no se alcanzaron a abrir no cuentan.
    const hechas = etapasAbiertas(s);
    if (casos.length) {
      partes.app = parte('aplicacion', p.app, hechas.reduce((t, q) => t + puntosEtapa(s, a.equipo, q), 0), hechas.length * 10, Object.keys(s.app[a.equipo] || {}).length, 'puntos');
      if (!hechas.length) partes.app.estado = 'pendiente';
      partes.app.porCalificar = partes.app.estado === 'presente' ? sinCalificar(s, a.equipo) : 0;
    }
  } else if (claves.length) partes.app = parte('aplicacion', p.app, claves.filter(q => s.app[a.equipo]?.[q.id]?.oid === q.correcta).length, claves.length, Object.keys(s.app[a.equipo] || {}).length, 'aciertos');
  if (s.config.pares) {
    // Promedio recibido, de 1 a 5, en proporción al peso. Si nadie lo evaluó, decide la docente.
    const recibido = promedioPares(s, a.id), prom = recibido ?? s.paresDocente?.[a.id] ?? null;
    partes.pares = parte('pares', p.pares, prom ?? 0, 5, true, 'de promedio');
    if (prom == null && partes.pares.estado === 'presente') partes.pares.estado = 'sin_evaluar';
    partes.pares.decidio = recibido == null && prom != null;
  }
  const cuentan = Object.values(partes).filter(x => x.estado !== 'pendiente');
  return { partes, final: cuentan.reduce((t, x) => t + x.valor, 0), maxima: cuentan.reduce((t, x) => t + x.peso, 0), pares: promedioPares(s, a.id) };
}
function notasAntiguas(s, a) {
  const { rat, casos } = s.actividad, resp = s.irat[a.id]?.resp || {};
  const aciertos = rat.filter(p => resp[p.id] === p.correcta || apelada(s, a.equipo, p.id)).length;
  const irat = aciertos / rat.length * 100;
  const trat = rat.reduce((t, p) => t + puntosTrat(s, a.equipo, p), 0) / (rat.length * PUNTOS_TRAT[0]) * 100;
  const conClave = casos.filter(p => p.correcta);
  const app = conClave.length ? conClave.filter(p => s.app[a.equipo]?.[p.id]?.oid === p.correcta).length / conClave.length * 100 : null;
  const partes = [[irat, s.config.pesos.irat], [trat, s.config.pesos.trat]];
  if (app != null) partes.push([app, s.config.pesos.app]);
  const suma = partes.reduce((t, [, w]) => t + w, 0);
  const final = suma ? partes.reduce((t, [n, w]) => t + n * w, 0) / suma / 100 * s.config.notaMaxima : 0;
  const pares = promedioPares(s, a.id);
  return { aciertos, irat, trat, app, pares, final };
}

/* ---------- Lo que ve cada quien ---------- */
const orden = (s, semilla, lista) => !s.config.barajar ? lista
  : lista.map(x => [createHash('sha256').update(s.id + semilla + x.id).digest('hex'), x]).sort((a, b) => a[0] < b[0] ? -1 : 1).map(x => x[1]);
// Copia SOLO los campos públicos: la clave jamás viaja al navegador antes de tiempo.
const publica = (s, semilla, p) => ({ id: p.id, texto: p.texto, imagen: p.imagen, opciones: orden(s, semilla, p.opciones).map(o => ({ id: o.id, texto: o.texto })) });

export function vistaAlumno(s, id, enLinea, ahora = Date.now(), disponible = enLinea) {
  if (!s) return { fase: 'sin_clase' };
  const a = alumnoDe(s, id), v = vigDe(s, id), { rat, casos } = s.actividad;
  const tipo = s.tipo;
  if (s.pausa) return { tipo, sesion: s.id, titulo: s.actividad.titulo, fase: 'pausa', restante: null, yo: { id, nombre: a.nombre, equipo: a.equipo } };
  if (s.fase !== 'fin' && !confirmado(s, id)) return { tipo, sesion: s.id, titulo: s.actividad.titulo, fase: 'asistencia', restante: s.finFase ? Math.max(0, s.finFase - ahora) : null, yo: { id, nombre: a.nombre, equipo: a.equipo } };
  const pv = s.alumnos.find(x => x.id === s.portavoz[a.equipo] && x.equipo === a.equipo);
  const vista = {
    tipo, sesion: s.id, titulo: s.actividad.titulo, curso: s.cursoNombre, fase: s.fase, fases: fasesDe(s),
    restante: s.finFase ? Math.max(0, s.finFase - ahora) : null, vencido: !conTiempo(s, ahora),
    yo: { id, nombre: a.nombre, equipo: a.equipo },
    companeros: esPrueba(s) ? [] : s.alumnos.filter(x => x.equipo === a.equipo && x.id !== id).map(x => ({ id: x.id, nombre: x.nombre, enLinea: enLinea(x.id) })),
    vigilancia: {
      activa: vigilado(s, id) && !v.exento, dentro: v.dentro, fuera: !!v.fuera, bloqueado: v.bloqueado,
      salidas: v.incidentes.filter(i => ['avisar', 'bloquear'].includes(i.accion) && !i.perdonada).length
    }
  };
  if (['trat', 'apelaciones', 'aplicacion'].includes(s.fase))
    vista.portavoz = pv ? { nombre: pv.nombre, soyYo: pv.id === id, enLinea: enLinea(pv.id), relevable: !disponible(pv.id) || vigDe(s, pv.id).bloqueado } : null;
  if (!puedeTrabajar(s, id)) return vista;

  if (s.fase === 'espera') Object.assign(vista, { enlace: s.actividad.enlace, indicaciones: s.actividad.indicaciones });
  if (s.fase === 'irat') Object.assign(vista, {
    preguntas: orden(s, id, rat).map(p => publica(s, id, p)),
    respuestas: s.irat[id]?.resp || {}, revisar: s.irat[id]?.revisar || {},
    entregado: !!s.irat[id]?.entregado || vista.vencido, porTiempo: !s.irat[id]?.entregado && vista.vencido
  });
  if (s.fase === 'trat') vista.enPantalla = s.enPantalla?.[a.equipo] || rat[0].id;
  if (s.fase === 'trat') vista.preguntas = rat.map(p => {
    const intentos = s.trat[a.equipo]?.[p.id] || [], resuelta = cerradaTrat(p, intentos);
    return { ...publica(s, a.equipo, p), intentos, correcta: resuelta ? p.correcta : null, puntos: resuelta ? puntosTrat(s, a.equipo, p) : null,
      siguiente: PUNTOS_TRAT[intentos.length],
      // Solo el texto de lo que marcó esta persona: ni la opción, ni si acertó.
      marcaste: p.opciones.find(o => o.id === s.irat[id]?.resp[p.id])?.texto || null };
  });
  if (s.fase === 'apelaciones' || s.fase === 'aclaracion') {
    const ap = pid => { const x = s.apelaciones.find(y => y.equipo === a.equipo && y.pid === pid); return x && { texto: x.texto, estado: x.estado }; };
    vista.preguntas = rat.map(p => ({
      ...publica(s, a.equipo, p), correcta: p.correcta, ...(s.fase === 'aclaracion' && { explicacion: p.explicacion }), mia: s.irat[id]?.resp[p.id] || null,
      intentos: s.trat[a.equipo]?.[p.id] || [], puntos: puntosTrat(s, a.equipo, p), apelacion: ap(p.id)
    }));
  }
  if (s.fase === 'aplicacion' && porEtapas(s)) vista.etapas = etapasAbiertas(s).map(p => {
    const estado = estadoEtapa(s, p.id), mias = s.elecciones[p.id] || {}, equipo = s.alumnos.filter(x => x.equipo === a.equipo);
    const e = { ...publicaCaso(s, p), estado, elegi: mias[id] || null };
    if (estado === 'mostrada') return { ...e, equipos: respuestasDe(s, p), ...(liberada(s, p.id) && { correcta: p.correcta, explicacion: p.explicacion }) };
    // Quien aún no elige no ve lo que envió su equipo: primero piensa por su cuenta.
    if (estado === 'cerrada' || !p.opciones.length || mias[id]) e.respuesta = s.app[a.equipo]?.[p.id] || null;
    if (p.opciones.length) e.faltan = equipo.filter(x => x.id !== id && enLinea(x.id) && !mias[x.id]).map(x => x.nombre);
    return e;
  });
  else if (s.fase === 'aplicacion') vista.preguntas = casos.map(p => ({ ...publica(s, '', p), respuesta: s.app[a.equipo]?.[p.id] || null }));
  if (s.fase === 'revelar') vista.preguntas = casosRevelados(s, p => liberada(s, p.id));
  if (s.fase === 'pares') vista.pares = s.pares[id] || {};
  if (s.fase === 'fin') vista.notas = { ...notas(s, a), pares: undefined, ...(!(s.reglas >= 2) && { total: rat.length, notaMaxima: s.config.notaMaxima }) };
  // Quien no hizo la prueba no recibe la clave: podría tener que rendirla después.
  if (s.fase === 'fin' && s.config.verRespuestas && presente(s, id, 'irat'))
    vista.preguntas = orden(s, id, rat).map(p => ({ ...publica(s, id, p), correcta: p.correcta, explicacion: p.explicacion, mia: s.irat[id]?.resp[p.id] || null }));
  return vista;
}
const companeros = (s, a) => s.alumnos.filter(x => x.equipo === a.equipo && x.id !== a.id);
const paresCompletos = (s, a) => companeros(s, a).every(x => s.pares[a.id]?.[x.id]);
const equiposDe = s => [...new Set(s.alumnos.map(a => a.equipo))].sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
const publicaCaso = (s, p) => ({ ...publica(s, '', p), rotulo: rotulo(s, p), titulo: p.titulo || '', intro: p.intro || '', info: p.info || '' });
const respuestasDe = (s, p) => equiposDe(s).filter(e => s.app[e]?.[p.id]).map(e => ({ equipo: e, ...s.app[e][p.id] }));
const casosRevelados = (s, conClave, todas = false) => (porEtapas(s) && !todas ? etapasAbiertas(s) : s.actividad.casos).map(p => ({
  ...publicaCaso(s, p), ...(conClave(p) && { correcta: p.correcta, explicacion: p.explicacion }),
  equipos: respuestasDe(s, p)
}));

// Acierto individual frente al del equipo. No cambia con las apelaciones: muestra lo que pasó en la prueba.
function comparar(s, p) {
  const resp = s.alumnos.map(a => s.irat[a.id]?.resp[p.id]).filter(Boolean), eq = equiposDe(s).map(e => s.trat[e]?.[p.id]).filter(x => x?.length);
  return { respondieron: resp.length, acertaron: resp.filter(x => x === p.correcta).length, equipos: eq.length, alPrimero: eq.filter(x => x[0] === p.correcta).length, alFinal: eq.filter(x => x.includes(p.correcta)).length };
}
// De la más fallada a la más acertada en la individual; en empate, la que más costó a los equipos.
const masFalladas = (s, rat) => {
  const tasa = (n, de) => de ? n / de : 2; // sin respuestas, al final
  const dato = new Map(rat.map(p => { const c = comparar(s, p); return [p.id, [tasa(c.acertaron, c.respondieron), tasa(c.alPrimero, c.equipos)]]; }));
  return [...rat].sort((a, b) => { const x = dato.get(a.id), y = dato.get(b.id); return x[0] - y[0] || x[1] - y[1]; });
};

export function vistaDocente(s, enLinea, ahora = Date.now()) {
  const { rat, casos } = s.actividad;
  return {
    id: s.id, tipo: s.tipo, titulo: s.actividad.titulo, curso: s.cursoNombre, cerrada: s.cerrada, creada: s.creada,
    fase: s.fase, fases: fasesDe(s), restante: s.finFase ? Math.max(0, s.finFase - ahora) : null, ahora,
    reglas: s.reglas || 1, codigo: s.codigo || null, abiertas: s.abiertas || null, cambiosAsistencia: s.cambiosAsistencia || [],
    pausa: s.pausa || null, vigilada: vigilada(s), config: s.config, total: rat.length, totalCasos: casos.length,
    equipos: equiposDe(s).map(e => ({
      nombre: e, portavoz: s.alumnos.find(a => a.id === s.portavoz[e] && a.equipo === e)?.nombre || null, propuesto: s.turnos ? propuestoDe(s, e)?.nombre : null,
      resueltas: rat.filter(p => cerradaTrat(p, s.trat[e]?.[p.id])).length,
      casos: Object.keys(s.app[e] || {}).length, envio: porEtapas(s) && etapaAbierta(s) ? !!s.app[e]?.[etapaAbierta(s).id] : null,
      alumnos: s.alumnos.filter(a => a.equipo === e).map(a => {
        const v = vigDe(s, a.id), r = s.irat[a.id];
        return {
          id: a.id, nombre: a.nombre, enLinea: enLinea(a.id), confirmado: confirmado(s, a.id), portavoz: FASES_EQUIPO.includes(s.fase) && s.portavoz[e] === a.id, asistencia: s.asistencia?.[a.id]?.fases || {}, dentro: v.dentro, fuera: v.fuera && { motivo: v.fuera.motivo, desde: v.fuera.desde },
          bloqueado: v.bloqueado, exento: v.exento, avisos: v.avisos, incidentes: v.incidentes,
          eligio: porEtapas(s) && etapaAbierta(s)?.opciones.length ? !!s.elecciones[etapaAbierta(s).id]?.[a.id] : null, respondidas: Object.keys(r?.resp || {}).length, entregado: !!r?.entregado || entregadaPorTiempo(s, a.id, ahora), evaluo: companeros(s, a).filter(x => s.pares[a.id]?.[x.id]).length, debeEvaluar: companeros(s, a).length, paresDocente: s.paresDocente?.[a.id] ?? null, notas: notas(s, a),
          comentarios: Object.entries(s.pares).filter(([, x]) => x[a.id]).map(([de, x]) => ({ de: s.alumnos.find(y => y.id === de)?.nombre, ...x[a.id] }))
        };
      })
    })),
    preguntas: rat.map(p => {
      const resp = s.alumnos.map(a => s.irat[a.id]?.resp[p.id]).filter(Boolean);
      return {
        ...p, comparacion: comparar(s, p), respondieron: resp.length, conteo: Object.fromEntries(p.opciones.map(o => [o.id, resp.filter(x => x === o.id).length])),
        alPrimero: equiposDe(s).filter(e => s.trat[e]?.[p.id]?.[0] === p.correcta).length,
        intentaron: equiposDe(s).filter(e => s.trat[e]?.[p.id]?.length).length
      };
    }),
    masFalladas: masFalladas(s, rat).map(p => p.id),
    apelaciones: s.apelaciones.map(x => ({ ...x, numero: rat.findIndex(p => p.id === x.pid) + 1 })),
    casos: casosRevelados(s, () => true, true).map((c, i) => !porEtapas(s) ? c : ({
      ...c, bloom: casos[i].bloom, estado: estadoEtapa(s, c.id), minutos: casos[i].minutos ?? s.config.minutos.aplicacion,
      eligieron: Object.fromEntries(c.opciones.map(o => [o.id, Object.values(s.elecciones[c.id] || {}).filter(x => x === o.id).length])),
      sinEnviar: equiposDe(s).filter(e => !s.app[e]?.[c.id]),
      equipos: c.equipos.map(e => ({ ...e, valida: s.justificaciones[e.equipo]?.[c.id] ?? null, puntos: puntosEtapa(s, e.equipo, casos[i]) }))
    })), liberadas: s.liberadas || {}
  };
}

/* ---------- Respuestas liberadas y vista para proyectar ---------- */
const liberada = (s, pid) => !!s.liberadas?.[pid];
const yaPaso = (s, fase) => FASES.indexOf(s.fase) >= FASES.indexOf(fase);
export function liberar(s, pid, si) {
  const deRat = s.actividad.rat.some(p => p.id === pid);
  if (!deRat && !s.actividad.casos.some(p => p.id === pid)) falla('Pregunta no encontrada.');
  if (si && !deRat && porEtapas(s)) { if (estadoEtapa(s, pid) !== 'mostrada') falla('Muestra primero las respuestas de los equipos.'); }
  else if (si && !yaPaso(s, deRat ? 'apelaciones' : 'revelar'))
    falla(deRat ? 'Podrás mostrarla cuando termine la prueba en equipo.' : 'Podrás mostrarla cuando empiece la discusión.');
  s.liberadas ??= {};
  if (si) s.liberadas[pid] = true; else delete s.liberadas[pid];
}
// Lo que se proyecta en el aula: sin nombres de estudiantes y sin claves que la docente no haya liberado.
export function vistaProyector(s, enLinea, ahora = Date.now()) {
  const { rat, casos } = s.actividad;
  const v = { titulo: s.actividad.titulo, curso: s.cursoNombre, fase: s.cerrada ? 'cerrada' : s.pausa ? 'pausa' : s.fase, restante: null };
  if (s.cerrada || s.pausa) return v;
  v.restante = s.finFase ? Math.max(0, s.finFase - ahora) : null;
  v.codigo = s.codigo || null;
  v.total = s.alumnos.length;
  v.conectados = s.alumnos.filter(a => enLinea(a.id)).length;
  if (s.fase === 'irat') v.entregaron = s.alumnos.filter(a => s.irat[a.id]?.entregado || entregadaPorTiempo(s, a.id, ahora)).length;
  if (s.fase === 'pares') v.completaron = s.alumnos.filter(a => paresCompletos(s, a)).length;
  if (s.fase === 'trat') v.equipos = equiposDe(s).map(e => ({ nombre: e, hechas: rat.filter(p => cerradaTrat(p, s.trat[e]?.[p.id])).length, de: rat.length }));
  const liberable = p => !!p.correcta || !!p.explicacion;
  if (s.fase === 'aplicacion' && porEtapas(s)) {
    const ab = etapaAbierta(s);
    v.porEtapas = true;
    if (ab) v.equipos = equiposDe(s).map(e => ({ nombre: e, hechas: s.app[e]?.[ab.id] ? 1 : 0, de: 1 }));
    v.preguntas = etapasAbiertas(s).map(p => {
      const vista = estadoEtapa(s, p.id) === 'mostrada';
      return { ...publicaCaso(s, p), ...(vista && { equipos: respuestasDe(s, p), puedeLiberar: liberable(p) }), ...(vista && liberada(s, p.id) && { correcta: p.correcta, explicacion: p.explicacion }) };
    });
  } else if (s.fase === 'aplicacion') {
    v.equipos = equiposDe(s).map(e => ({ nombre: e, hechas: Object.keys(s.app[e] || {}).length, de: casos.length }));
    v.preguntas = casos.map(p => publica(s, '', p));
  }
  if (s.fase === 'apelaciones' || s.fase === 'aclaracion') v.preguntas = (s.fase === 'aclaracion' ? masFalladas(s, rat) : rat).map(p => ({
    ...publica(s, '', p), numero: rat.indexOf(p) + 1, puedeLiberar: true,
    ...(liberada(s, p.id) && { correcta: p.correcta, ...(s.fase === 'aclaracion' && { explicacion: p.explicacion, comparacion: comparar(s, p) }) }),
    ...(s.fase === 'aclaracion' && { conteo: Object.fromEntries(p.opciones.map(o => [o.id, s.alumnos.filter(a => s.irat[a.id]?.resp[p.id] === o.id).length])) })
  }));
  if (s.fase === 'revelar') v.preguntas = casosRevelados(s, p => liberada(s, p.id)).map(p => ({ ...p, puedeLiberar: liberable(casos.find(x => x.id === p.id)) }));
  return v;
}

/* ---------- Exportar (separado por ; para que Excel en español lo abra bien) ---------- */
const celda = v => {
  let t = v == null ? '' : typeof v === 'number' ? String(Math.round(v * 100) / 100).replace('.', ',') : String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(t)) t = "'" + t; // evita que Excel ejecute fórmulas
  return /[;"\r\n]/.test(t) ? '"' + t.replaceAll('"', '""') + '"' : t;
};
const csv = filas => '\uFEFF' + filas.map(f => f.map(celda).join(';')).join('\r\n');
const TEXTO_ESTADO = { ausente: 'Ausente', presente: 'Presente', sin_responder: 'Presente sin responder', pendiente: 'No realizada', sin_evaluar: 'Sin evaluaciones' };
export function csvNotas(s) {
  if (esPrueba(s)) return csvNotasPrueba(s);
  if (!(s.reglas >= 2)) return csvNotasAntiguas(s);
  const p = s.config.pesos, cp = s.config.pares, filas = [['Estudiante', 'Equipo', `Individual (de ${p.irat})`, `En equipo (de ${p.trat})`, `Casos (de ${p.app})`, ...(cp ? [`Pares (de ${p.pares})`] : []), 'Nota', 'Nota máxima', 'Asistencia individual', 'Asistencia en equipo', 'Asistencia casos', 'Justificaciones por calificar', ...(cp ? ['Asistencia pares', 'Promedio de pares (1-5)', 'Compañeros evaluados'] : []), 'Salidas (no afectan la nota)', 'Segundos fuera']];
  for (const a of [...s.alumnos].sort((x, y) => x.nombre.localeCompare(y.nombre, 'es'))) {
    const n = notas(s, a), sal = vigDe(s, a.id).incidentes.filter(i => i.tipo === 'salida');
    const val = x => !x || x.estado === 'pendiente' ? null : x.valor, est = x => x ? TEXTO_ESTADO[x.estado] : 'No calificada';
    const { irat, trat, app, pares } = n.partes;
    filas.push([a.nombre, a.equipo, val(irat), val(trat), val(app), ...(cp ? [val(pares)] : []), n.final, n.maxima, est(irat), est(trat), est(app), app?.porCalificar || 0, ...(cp ? [est(pares), n.pares ?? s.paresDocente?.[a.id], Object.keys(s.pares[a.id] || {}).length] : []), sal.length, sal.reduce((t, i) => t + (i.segundos || 0), 0)]);
  }
  return csv(filas);
}
function csvNotasPrueba(s) {
  const filas = [['Estudiante', 'Nota', 'Nota máxima', 'Aciertos', 'Preguntas', 'Respondidas', 'Asistencia', 'Salidas (no afectan la nota)', 'Segundos fuera']];
  for (const a of [...s.alumnos].sort((x, y) => x.nombre.localeCompare(y.nombre, 'es'))) {
    const x = notas(s, a).partes.irat, hecha = x.estado !== 'pendiente', sal = vigDe(s, a.id).incidentes.filter(i => i.tipo === 'salida');
    filas.push([a.nombre, hecha ? x.valor : null, x.peso, hecha ? x.logrado : null, x.total, Object.keys(s.irat[a.id]?.resp || {}).length, TEXTO_ESTADO[x.estado], sal.length, sal.reduce((t, i) => t + (i.segundos || 0), 0)]);
  }
  return csv(filas);
}
export function csvAsistencia(s) {
  const fases = FASES_ASISTENCIA.filter(f => s.abiertas?.[f]);
  const filas = [['Estudiante', esPrueba(s) ? 'Curso' : 'Equipo', ...fases]];
  for (const a of s.alumnos) filas.push([a.nombre, a.equipo, ...fases.map(f => { const x = s.asistencia[a.id]?.fases[f]; return (x?.presente ? 'Presente' : 'Ausente') + (x?.por === 'docente' ? ' (corregido)' : ''); })]);
  filas.push([], ['Cambios a mano (hora UTC)', 'Estudiante', 'Fase', 'Cambio']);
  for (const c of s.cambiosAsistencia || []) filas.push([new Date(c.t).toISOString().slice(0, 19).replace('T', ' '), c.alumno, c.fase, c.cambio]);
  return csv(filas);
}
function csvNotasAntiguas(s) {
  const filas = [['Estudiante', 'Equipo', 'iRAT %', 'tRAT %', 'Aplicación %', `Nota (sobre ${s.config.notaMaxima})`, 'Evaluación de pares (1-5)', 'Salidas', 'Segundos fuera', 'Otros intentos']];
  for (const a of [...s.alumnos].sort((x, y) => x.nombre.localeCompare(y.nombre, 'es'))) {
    const n = notas(s, a), inc = vigDe(s, a.id).incidentes, sal = inc.filter(i => i.tipo === 'salida');
    filas.push([a.nombre, a.equipo, n.irat, n.trat, n.app, n.final, n.pares, sal.length, sal.reduce((t, i) => t + (i.segundos || 0), 0), inc.length - sal.length]);
  }
  return csv(filas);
}
export function csvIncidentes(s) {
  const filas = [['Hora (UTC)', 'Estudiante', esPrueba(s) ? 'Curso' : 'Equipo', 'Fase', 'Tipo', 'Motivo', 'Segundos fuera', 'Decisión']];
  s.alumnos.flatMap(a => vigDe(s, a.id).incidentes.map(i => ({ a, i }))).sort((x, y) => x.i.t - y.i.t)
    .forEach(({ a, i }) => filas.push([new Date(i.t).toISOString().slice(0, 19).replace('T', ' '), a.nombre, a.equipo, i.fase, i.tipo, i.motivo, i.segundos, i.accion]));
  return csv(filas);
}
