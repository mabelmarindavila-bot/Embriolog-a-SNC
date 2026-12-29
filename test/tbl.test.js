import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as T from '../lib/tbl.js';
import { leerPreguntas } from '../lib/preguntas.js';
import { evaluarSalida } from '../politica.js';
import { crearServidor } from '../server.js';

const RAT = '1. Uno\na) x\n*b) y\nc) z\nd) w\n> porque sí\n2. Dos\n*a) x\nb) y';
function montar(config = {}) {
  const db = { cursos: [], actividades: [], sesiones: [] };
  const c = T.guardarCurso(db, { nombre: 'C', lista: 'Ana; E1\nBeto; E1\nCarla; E2' });
  const a = T.guardarActividad(db, { titulo: 'A', rat: RAT, casos: '1. Caso\n*a) si\nb) no' });
  const s = T.crearSesion(db, { cursoId: c.id, actividadId: a.id, config }, 0);
  return { db, c, s, ids: c.alumnos.map(x => x.id), en: () => true };
}

test('lector: reconoce correcta, explicación y errores', () => {
  const { preguntas: [p, q], errores } = leerPreguntas(RAT);
  assert.deepEqual(errores, []);
  assert.equal(p.opciones.find(o => o.id === p.correcta).texto, 'y');
  assert.equal(p.explicacion, 'porque sí'); assert.equal(q.opciones.length, 2);
  assert.match(leerPreguntas('1. Uno\na) x\nb) y').errores[0], /asterisco/);
  assert.match(leerPreguntas('1. Uno\n*a) x\n*b) y').errores[0], /más de una/);
});

test('la clave nunca llega al estudiante durante las pruebas', () => {
  const { s, ids: [ana], en } = montar({ vigilarIrat: false, vigilarTrat: false });
  for (const f of ['irat', 'trat', 'aplicacion']) {
    T.cambiarFase(s, f);
    const t = JSON.stringify(T.vistaAlumno(s, ana, en));
    assert.ok(!t.includes('explicacion') && !t.includes('porque sí'));
    for (const p of T.vistaAlumno(s, ana, en).preguntas) assert.ok(!p.correcta);
  }
});

test('sin pantalla completa no hay preguntas ni se aceptan respuestas', () => {
  const { s, ids: [ana], en } = montar();
  T.cambiarFase(s, 'irat', 0);
  const p = s.actividad.rat[0];
  assert.equal(T.vistaAlumno(s, ana, en).preguntas, undefined);
  assert.throws(() => T.responderIrat(s, ana, p.id, p.correcta, 1), /pantalla completa/);
  T.ingreso(s, ana, {}, 1);
  assert.equal(T.vistaAlumno(s, ana, en).preguntas.length, 2);
  T.responderIrat(s, ana, p.id, p.correcta, 2);
  T.salida(s, ana, 'pestana', 0, 1000);
  assert.equal(T.vistaAlumno(s, ana, en).preguntas, undefined);
  assert.throws(() => T.responderIrat(s, ana, p.id, p.correcta, 1100));
});

test('tres salidas serias bloquean; desbloquear reinicia la cuenta', () => {
  const { s, ids: [ana] } = montar();
  T.cambiarFase(s, 'irat', 0); T.ingreso(s, ana, {}, 0);
  const v = T.vigDe(s, ana);
  const sale = (t, d) => { T.salida(s, ana, 'ventana', 0, t); T.ingreso(s, ana, {}, t + d); };
  sale(1000, 500); sale(10000, 5000); sale(20000, 5000);
  assert.equal(v.bloqueado, false);
  sale(30000, 5000);
  assert.equal(v.bloqueado, true);
  assert.deepEqual(v.incidentes.map(i => i.accion), ['registrar', 'avisar', 'avisar', 'bloquear']);
  T.accionDocente(s, ana, 'desbloquear'); sale(40000, 5000);
  assert.equal(v.bloqueado, false);
});

test('perder la conexión avisa pero no bloquea', () => {
  assert.equal(evaluarSalida({ motivo: 'desconexion', segundos: 500, salidasPrevias: 9, segundosTotal: 900, fase: 'irat' }), 'avisar');
});

test('un aviso que llega tarde corrige el motivo de la desconexión', () => {
  const { s, ids: [ana] } = montar();
  T.cambiarFase(s, 'irat', 0); T.ingreso(s, ana, {}, 0);
  T.salida(s, ana, 'desconexion', 0, 30000);
  T.salida(s, ana, 'pestana', 25000, 40000);
  T.ingreso(s, ana, { hace: 5000 }, 40000);
  const [i] = T.vigDe(s, ana).incidentes;
  assert.equal(i.motivo, 'pestana'); assert.equal(i.segundos, 20);
});

test('se acaba el tiempo y el docente puede ampliarlo', () => {
  const { s, ids: [ana] } = montar({ minIrat: 1, vigilarIrat: false });
  T.cambiarFase(s, 'irat', 0);
  const p = s.actividad.rat[0];
  assert.throws(() => T.responderIrat(s, ana, p.id, p.correcta, 63000), /tiempo/);
  T.sumarTiempo(s, 60, 63000); T.responderIrat(s, ana, p.id, p.correcta, 63000);
});

test('tRAT: 4-2-1-0, solo el portavoz, y la apelación aceptada devuelve los puntos', () => {
  const { s, ids: [ana, beto, carla] } = montar({ vigilarTrat: false });
  T.cambiarFase(s, 'trat', 0);
  const [p] = s.actividad.rat, mala = p.opciones.find(o => o.id !== p.correcta).id;
  T.portavoz(s, ana, 'tomar', () => true);
  assert.throws(() => T.portavoz(s, beto, 'tomar', () => true), /portavoz/);
  assert.throws(() => T.responderTrat(s, beto, p.id, mala, 1), /portavoz/);
  T.responderTrat(s, ana, p.id, mala, 1); T.responderTrat(s, ana, p.id, mala, 1); // repetir no gasta otro intento
  T.responderTrat(s, ana, p.id, p.correcta, 1);
  assert.equal(T.puntosTrat(s, 'E1', p), 2);
  T.portavoz(s, beto, 'tomar', () => false); // el anterior se desconectó
  T.cambiarFase(s, 'apelaciones'); T.apelar(s, beto, p.id, 'argumento');
  T.resolverApelacion(s, s.apelaciones[0].id, true);
  assert.equal(T.puntosTrat(s, 'E1', p), 4);
  assert.equal(T.notas(s, s.alumnos[0]).irat, 50);
  assert.equal(T.notas(s, s.alumnos.find(a => a.id === carla)).irat, 0);
});

test('pausar oculta todo, congela el reloj y conserva el trabajo', () => {
  const { s, ids: [ana], en } = montar({ minIrat: 10 });
  T.cambiarFase(s, 'irat', 0); T.ingreso(s, ana, {}, 0);
  const p = s.actividad.rat[0];
  T.responderIrat(s, ana, p.id, p.correcta, 1);
  T.accionDocente(s, ana, 'bloquear');
  T.pausar(s, 240000);
  const v = T.vistaAlumno(s, ana, en);
  assert.equal(v.fase, 'pausa'); assert.equal(v.preguntas, undefined);
  assert.throws(() => T.responderIrat(s, ana, p.id, p.correcta, 240001), /pausa/);
  assert.throws(() => T.cambiarFase(s, 'trat'), /pausa/);
  const dosDias = 172800000;
  T.reanudar(s, null, dosDias);
  assert.equal(s.finFase, dosDias + 360000);
  assert.equal(s.irat[ana].resp[p.id], p.correcta);
  assert.equal(T.vigDe(s, ana).bloqueado, true);
  T.pausar(s, dosDias); T.reanudar(s, 'aplicacion', dosDias);
  assert.equal(s.fase, 'aplicacion'); assert.equal(s.finFase, dosDias + 1200000);
});

test('tRAT: tres fallos cierran con 0 y muestran la correcta; con pocas opciones se cierra antes', () => {
  const { s, ids: [ana], en } = montar({ vigilarTrat: false });
  T.cambiarFase(s, 'trat', 0); T.portavoz(s, ana, 'tomar', () => true);
  const [p, q] = s.actividad.rat, malas = x => x.opciones.filter(o => o.id !== x.correcta);
  const ver = i => T.vistaAlumno(s, ana, en).preguntas[i];
  malas(p).slice(0, 2).forEach(o => T.responderTrat(s, ana, p.id, o.id, 1));
  assert.equal(ver(0).correcta, null);
  T.responderTrat(s, ana, p.id, malas(p)[2].id, 1);
  assert.equal(ver(0).correcta, p.correcta); assert.equal(ver(0).puntos, 0);
  assert.throws(() => T.responderTrat(s, ana, p.id, p.correcta, 1), /cerrada/);
  T.responderTrat(s, ana, q.id, malas(q)[0].id, 1); // dos opciones: un fallo la cierra
  assert.equal(ver(1).correcta, q.correcta);
});

test('la explicación espera a la aclaración', () => {
  const { s, ids: [ana], en } = montar();
  T.cambiarFase(s, 'apelaciones');
  const v = T.vistaAlumno(s, ana, en);
  assert.equal(v.preguntas[0].correcta, s.actividad.rat[0].correcta);
  assert.ok(!JSON.stringify(v).includes('porque sí'));
  T.cambiarFase(s, 'aclaracion');
  assert.ok(JSON.stringify(T.vistaAlumno(s, ana, en)).includes('porque sí'));
});

test('la proyección no lleva claves ni nombres hasta liberar; el caso tampoco llega al estudiante', () => {
  const { s, ids: [ana], en } = montar({ vigilarIrat: false, vigilarTrat: false });
  const [p] = s.actividad.rat, [c] = s.actividad.casos;
  for (const f of T.FASES) {
    T.cambiarFase(s, f);
    const t = JSON.stringify(T.vistaProyector(s, en));
    assert.ok(!/"correcta"|"explicacion"|Ana|Beto|porque sí/.test(t), f);
  }
  T.cambiarFase(s, 'trat'); assert.throws(() => T.liberar(s, p.id, true), /termine la prueba/);
  T.cambiarFase(s, 'aplicacion'); assert.throws(() => T.liberar(s, c.id, true), /discusión/);
  T.cambiarFase(s, 'aclaracion'); T.liberar(s, p.id, true);
  const v = T.vistaProyector(s, en).preguntas;
  assert.equal(v[0].correcta, p.correcta); assert.equal(v[0].explicacion, 'porque sí'); assert.equal(v[1].correcta, undefined);
  T.cambiarFase(s, 'revelar');
  assert.equal(T.vistaAlumno(s, ana, en).preguntas[0].correcta, undefined);
  T.liberar(s, c.id, true);
  assert.equal(T.vistaAlumno(s, ana, en).preguntas[0].correcta, c.correcta);
});

test('editar el curso conserva los códigos y reparte a quien no tiene equipo', () => {
  const { db, c } = montar();
  const antes = c.alumnos[0].codigo;
  T.guardarCurso(db, { id: c.id, nombre: 'C', lista: 'Ana; E1\n' + 'abcdefghij'.split('').join('\n'), tamano: 5 });
  assert.equal(c.alumnos[0].codigo, antes);
  assert.equal(c.alumnos.filter(a => a.equipo === 'Equipo 1').length, 5);
  assert.throws(() => T.guardarCurso(db, { nombre: 'X', lista: 'Ana\nana' }), /dos veces/);
});

test('el CSV neutraliza fórmulas', () => {
  const { db, c, s } = montar();
  s.alumnos[0].nombre = '=HYPERLINK("x")';
  assert.match(T.csvNotas(s), /"'=HYPERLINK/);
});

test('servidor: permisos, dispositivo único y persistencia', async () => {
  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'tbl-'));
  const abrir = async () => { const x = await crearServidor({ carpeta, clave: 'clave-de-prueba', demora: 0 }); await new Promise(r => x.listen(0, r)); return [x, `http://localhost:${x.address().port}`]; };
  let [srv, url] = await abrir();
  const post = async (r, d, cookie = '') => { const x = await fetch(url + '/api/' + r, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify(d) }); return { estado: x.status, d: await x.json(), cookie: x.headers.get('set-cookie')?.split(';')[0] }; };
  try {
    assert.equal((await fetch(url + '/api/docente/datos')).status, 401);
    assert.equal((await fetch(url + '/data/tbl.json')).status, 404);
    assert.equal((await fetch(url + '/ejemplos/rat.txt')).status, 404);
    assert.equal((await post('docente/entrar', { clave: 'mal' })).estado, 401);
    const doc = (await post('docente/entrar', { clave: 'clave-de-prueba' })).cookie;
    const datos = await (await fetch(url + '/api/docente/datos', { headers: { cookie: doc } })).json();
    const codigo = datos.cursos[0].alumnos[0].codigo;
    const a1 = (await post('alumno/entrar', { codigo })).cookie;
    assert.equal((await fetch(url + '/api/docente/datos', { headers: { cookie: a1 } })).status, 401);
    const a2 = (await post('alumno/entrar', { codigo: codigo.toLowerCase() })).cookie;
    assert.equal((await post('alumno/latido', {}, a1)).estado, 401);
    assert.equal((await post('alumno/latido', {}, a2)).estado, 200);
    await srv.apagar(); [srv, url] = await abrir();
    assert.equal((await post('alumno/latido', {}, a2)).estado, 200);
  } finally { await srv.apagar(); fs.rmSync(carpeta, { recursive: true }); }
});
