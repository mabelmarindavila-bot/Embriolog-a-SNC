import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as T from '../lib/tbl.js';
import { leerPreguntas, leerCasos, correctaMasLarga } from '../lib/preguntas.js';
import { evaluarSalida } from '../politica.js';
import { crearServidor } from '../server.js';

const RAT = '1. Uno\na) x\n*b) y\nc) z\nd) w\n> porque sí\n2. Dos\n*a) x\nb) y';
function montar(config = {}) {
  const db = { cursos: [], actividades: [], sesiones: [] };
  const c = T.guardarCurso(db, { nombre: 'C', lista: 'Ana; E1\nBeto; E1\nCarla; E2' });
  const a = T.guardarActividad(db, { titulo: 'A', rat: RAT, casos: '1. Caso\n*a) si\nb) no' });
  const s = T.crearSesion(db, { cursoId: c.id, actividadId: a.id, config }, 0);
  if (!config.sinCodigo) for (const x of c.alumnos) T.confirmarAsistencia(s, x.id, s.codigo, 0);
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
    if (f === 'aplicacion') T.abrirEtapa(s, s.actividad.casos[0].id);
    const v = T.vistaAlumno(s, ana, en), t = JSON.stringify(v);
    assert.ok(!t.includes('explicacion') && !t.includes('porque sí'));
    for (const p of v.preguntas || v.etapas) assert.ok(!p.correcta);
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
  T.cambiarFase(s, 'irat', 0); T.registrarPresencia(s, id => id !== carla, 1);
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
  assert.equal(T.notas(s, s.alumnos[0]).partes.irat.logrado, 1); // la apelación también corrige la individual
  assert.equal(T.notas(s, s.alumnos.find(a => a.id === carla)).partes.irat.valor, 0);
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
  assert.equal(T.vistaAlumno(s, ana, en).fase, 'asistencia'); // otro día, otro código
  T.confirmarAsistencia(s, ana, s.codigo, dosDias);
  assert.equal(T.vistaAlumno(s, ana, en).vigilancia.bloqueado, true);
  const c2 = s.codigo; T.pausar(s, dosDias); T.reanudar(s, 'aplicacion', dosDias);
  assert.equal(s.codigo, c2); // una pausa corta no cambia el código
  assert.equal(s.fase, 'aplicacion'); assert.equal(s.finFase, null); // el reloj empieza al abrir cada etapa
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
  const { s, ids: [ana], en } = montar({ pares: true, vigilarIrat: false, vigilarTrat: false });
  const [p] = s.actividad.rat, [c] = s.actividad.casos;
  for (const f of T.FASES) {
    T.cambiarFase(s, f); if (f === 'aplicacion') T.abrirEtapa(s, c.id);
    const t = JSON.stringify(T.vistaProyector(s, en));
    assert.ok(!/"correcta"|"explicacion"|Ana|Beto|porque sí/.test(t), f);
  }
  T.cambiarFase(s, 'trat'); assert.throws(() => T.liberar(s, p.id, true), /termine la prueba/);
  s.etapas = {}; T.cambiarFase(s, 'aplicacion'); T.abrirEtapa(s, c.id); assert.throws(() => T.liberar(s, c.id, true), /respuestas de los equipos/);
  T.cambiarFase(s, 'aclaracion'); T.liberar(s, p.id, true);
  const v = T.vistaProyector(s, en).preguntas;
  assert.equal(v[0].correcta, p.correcta); assert.equal(v[0].explicacion, 'porque sí'); assert.equal(v[1].correcta, undefined);
  T.cambiarFase(s, 'revelar');
  assert.equal(T.vistaAlumno(s, ana, en).preguntas[0].correcta, undefined);
  T.liberar(s, c.id, true);
  assert.equal(T.vistaAlumno(s, ana, en).preguntas[0].correcta, c.correcta);
});

/* Un equipo de cuatro que lo acierta todo; solo cambia quién estuvo. */
function equipoPerfecto(quienes) {
  const m = montar({ vigilarIrat: false, vigilarTrat: false, minIrat: 10, minTrat: 10, minApp: 10 });
  const { s } = m, e1 = s.alumnos.filter(a => a.equipo === 'E1'), [ana, beto] = e1.map(a => a.id);
  const fase = (f, t, ids) => { T.cambiarFase(s, f, t); T.registrarPresencia(s, id => ids.includes(id), t + 1); };
  fase('irat', 0, quienes.irat(ana, beto));
  for (const p of s.actividad.rat) T.responderIrat(s, ana, p.id, p.correcta, 2);
  fase('trat', 1e6, quienes.trat(ana, beto)); T.portavoz(s, ana, 'tomar', () => true);
  for (const p of s.actividad.rat) T.responderTrat(s, ana, p.id, p.correcta, 1e6 + 2);
  fase('aplicacion', 2e6, quienes.casos(ana, beto));
  for (const p of s.actividad.casos) {
    T.abrirEtapa(s, p.id, 2e6); T.elegirCaso(s, ana, p.id, p.correcta, 2e6 + 1); T.responderCaso(s, ana, p.id, p.correcta, 'x', 2e6 + 2);
    T.mostrarEtapa(s, p.id); T.calificarJustificacion(s, 'E1', p.id, true);
  }
  T.cambiarFase(s, 'fin');
  const nota = id => T.notas(s, s.alumnos.find(a => a.id === id));
  return { ...m, ana, beto, nota };
}
const ambos = (a, b) => [a, b], soloAna = a => [a];

test('asistencia: el ausente tiene 0 aunque su equipo acierte todo', () => {
  const { s, ana, beto, nota } = equipoPerfecto({ irat: soloAna, trat: soloAna, casos: soloAna });
  assert.deepEqual([nota(ana).final, nota(ana).maxima], [10, 10]);
  assert.deepEqual([nota(beto).final, nota(beto).maxima], [0, 10]);
  assert.equal(nota(beto).partes.trat.estado, 'ausente');
  assert.match(T.csvNotas(s), /Beto;E1;0;0;0;0;10;Ausente;Ausente;Ausente/);
});
test('asistencia: quien llega tras la individual tiene 0 en ella y la nota del equipo después', () => {
  const { beto, nota } = equipoPerfecto({ irat: soloAna, trat: ambos, casos: ambos });
  assert.equal(nota(beto).final, 6); assert.equal(nota(beto).partes.irat.estado, 'ausente');
});
test('asistencia: quien falta solo al caso pierde solo el caso', () => {
  const { s, beto, nota } = equipoPerfecto({ irat: ambos, trat: ambos, casos: soloAna });
  assert.equal(nota(beto).final, 2); assert.equal(nota(beto).partes.irat.estado, 'sin_responder'); // presente, pero no respondió
  T.corregirAsistencia(s, beto, 'aplicacion', true, 5);
  assert.equal(nota(beto).final, 6); assert.equal(s.cambiosAsistencia[0].cambio, 'marcado presente');
});
test('asistencia: quien llega a mitad usa el tiempo que queda; vencido el tiempo ya no cuenta', () => {
  const { s, ids: [ana, beto] } = montar({ minIrat: 10, vigilarIrat: false, sinCodigo: true });
  T.cambiarFase(s, 'irat', 0);
  const p = s.actividad.rat[0];
  assert.equal(T.vistaAlumno(s, ana, () => true, 300000).fase, 'asistencia');
  assert.throws(() => T.responderIrat(s, ana, p.id, p.correcta, 300000), /código/);
  T.confirmarAsistencia(s, ana, s.codigo, 300000);
  assert.equal(T.vistaAlumno(s, ana, () => true, 300000).restante, 300000);
  T.responderIrat(s, ana, p.id, p.correcta, 300001);
  T.confirmarAsistencia(s, beto, s.codigo, 700000);
  assert.equal(T.notas(s, s.alumnos[1]).partes.irat.estado, 'ausente');
});
test('asistencia: adivinar el código se frena y la corrección a mano manda', () => {
  const { s, ids: [ana] } = montar({ sinCodigo: true });
  const malo = s.codigo === '0000' ? '1111' : '0000';
  for (let i = 0; i < 5; i++) assert.throws(() => T.confirmarAsistencia(s, ana, malo, 1), /no es el código/);
  assert.throws(() => T.confirmarAsistencia(s, ana, s.codigo, 2), /Demasiados/);
  T.corregirAsistencia(s, ana, 'codigo', true, 3);
  T.cambiarFase(s, 'irat', 4); T.corregirAsistencia(s, ana, 'irat', false, 5); T.registrarPresencia(s, () => true, 6);
  assert.equal(s.asistencia[ana].fases.irat.presente, false);
});
test('las salidas no bajan la nota y en equipo no bloquean', () => {
  const { s, ids: [ana] } = montar(); T.cambiarFase(s, 'trat', 0); T.ingreso(s, ana, {}, 0);
  for (let i = 1; i < 7; i++) { T.salida(s, ana, 'pestana', 0, i * 1e5); T.ingreso(s, ana, {}, i * 1e5 + 4e4); }
  assert.equal(T.vigDe(s, ana).bloqueado, false); assert.equal(T.vigDe(s, ana).incidentes.length, 6);
});
test('las clases anteriores conservan su nota y no piden código', () => {
  const { s, ids: [ana, beto] } = montar({ vigilarIrat: false, vigilarTrat: false });
  for (const k of ['reglas', 'codigo', 'asistencia', 'cambiosAsistencia', 'abiertas']) delete s[k];
  s.config.pesos = { irat: 40, trat: 40, app: 20 }; s.config.notaMaxima = 100;
  T.cambiarFase(s, 'trat', 0); T.portavoz(s, ana, 'tomar', () => true);
  for (const p of s.actividad.rat) T.responderTrat(s, ana, p.id, p.correcta, 1);
  T.registrarPresencia(s, () => true); T.pausar(s); T.reanudar(s, 'fin', Date.now() + 1e9);
  assert.equal(T.notas(s, s.alumnos[1]).final, 40); assert.equal(T.vistaAlumno(s, beto, () => true).notas.notaMaxima, 100);
  assert.match(T.csvNotas(s), /iRAT %/); T.vistaDocente(s, () => true);
});

test('pares: desactivada no aparece ni cuenta', () => {
  const { s } = montar();
  assert.ok(!T.fasesDe(s).includes('pares')); assert.throws(() => T.cambiarFase(s, 'pares'), /no válida/);
  assert.equal(s.config.pesos.app, 4);
});
test('pares: con peso 1 el total sigue en 10, es anónima y sin autoevaluación', () => {
  const { s, ids: [ana, beto, carla], en } = montar({ pares: true, vigilarIrat: false, vigilarTrat: false });
  for (const f of ['irat', 'trat', 'aplicacion', 'pares']) { T.cambiarFase(s, f, 0); if (f === 'aplicacion') T.abrirEtapa(s, s.actividad.casos[0].id, 0); T.registrarPresencia(s, en, 1); }
  assert.throws(() => T.evaluarPar(s, ana, ana, 5, ''), /compañeros/);
  assert.throws(() => T.evaluarPar(s, ana, carla, 5, ''), /compañeros/);
  T.evaluarPar(s, ana, beto, 3, 'secreto');
  const nota = id => T.notas(s, s.alumnos.find(a => a.id === id));
  assert.equal(nota(beto).maxima, 10); assert.ok(Math.abs(nota(beto).partes.pares.valor - .6) < 1e-9);
  assert.equal(nota(ana).partes.pares.estado, 'sin_evaluar');
  T.decidirPares(s, ana, 5); assert.equal(nota(ana).partes.pares.valor, 1);
  assert.throws(() => T.decidirPares(s, beto, 5), /ya evaluó/);
  for (const f of ['pares', 'fin']) { T.cambiarFase(s, f, 0); assert.ok(!JSON.stringify(T.vistaAlumno(s, beto, en)).includes('secreto')); }
  T.corregirAsistencia(s, beto, 'pares', false); assert.equal(nota(beto).partes.pares.valor, 0);
  assert.match(T.csvNotas(s), /Pares \(de 1\)/);
});

test('equipo: los demás siguen la pregunta del portavoz y nadie más la mueve', () => {
  const { s, ids: [ana, beto], en } = montar({ vigilarTrat: false });
  T.cambiarFase(s, 'trat', 0, en); assert.equal(s.portavoz.E1, ana);
  const q = s.actividad.rat[1];
  T.mirar(s, ana, q.id); assert.throws(() => T.mirar(s, beto, s.actividad.rat[0].id), /portavoz/);
  const [va, vb] = [ana, beto].map(i => T.vistaAlumno(s, i, en));
  assert.equal(vb.enPantalla, q.id);
  assert.deepEqual(va.preguntas.map(p => p.opciones), vb.preguntas.map(p => p.opciones));
});
test('equipo: «Tú marcaste» es privado y solo lleva el texto', () => {
  const { s, ids: [ana, beto], en } = montar({ vigilarIrat: false, vigilarTrat: false });
  T.cambiarFase(s, 'irat', 0); const p = s.actividad.rat[0], z = p.opciones.find(o => o.texto === 'z');
  T.responderIrat(s, ana, p.id, z.id, 1); T.cambiarFase(s, 'trat', 0, en);
  assert.equal(T.vistaAlumno(s, ana, en).preguntas[0].marcaste, 'z');
  assert.equal(T.vistaAlumno(s, beto, en).preguntas[0].marcaste, null);
  T.responderTrat(s, ana, p.id, z.id, 1);
  assert.equal(T.vistaAlumno(s, beto, en).preguntas[0].siguiente, 2);
});
test('equipo: el portavoz rota entre clases y la docente puede cambiarlo', () => {
  const { db, c, s, ids: [ana, beto], en } = montar({ vigilarTrat: false });
  T.cambiarFase(s, 'trat', 0, en); T.responderTrat(s, ana, s.actividad.rat[0].id, s.actividad.rat[0].correcta, 1);
  s.cerrada = true;
  const nueva = () => { const x = T.crearSesion(db, { cursoId: c.id, actividadId: db.actividades[0].id, config: { vigilarTrat: false } }, 0); c.alumnos.forEach(a => T.confirmarAsistencia(x, a.id, x.codigo, 0)); return x; };
  const s2 = nueva(); assert.equal(T.vistaDocente(s2, en).equipos[0].propuesto, 'Beto');
  T.cambiarFase(s2, 'trat', 0, en); assert.equal(s2.portavoz.E1, beto);
  T.nombrarPortavoz(s2, ana, en); assert.equal(s2.portavoz.E1, ana);
  assert.throws(() => T.nombrarPortavoz(s2, beto, () => false), /no está en la clase/);
  s2.cerrada = true;
  const s3 = nueva(); T.cambiarFase(s3, 'trat', 0, id => id !== beto); // el propuesto faltó
  assert.equal(s3.portavoz.E1, ana);
});

const ETAPAS = `CASO: Bebé con hidrocefalia
Texto inicial.
Segundo renglón.
ETAPA 1 (8 minutos)
Información: dato A
a) esto sigue siendo información
Pregunta: ¿Qué falló?
a) uno
*b) dos
c) tres
> CLAVE-UNO
ETAPA 2
Información: dato SECRETO
Pregunta: ¿Qué harían?
a) operar
b) esperar
Etapa 3 - 5 min
Pregunta: Explíquenlo.
CASO: Otro
ETAPA 1
Pregunta: ¿Sí o no?
a) sí
*b) no`;
function montarEtapas(config = {}) {
  const m = montar({ vigilarIrat: false, vigilarTrat: false, minApp: 10, ...config });
  m.s.cerrada = true;
  const act = T.guardarActividad(m.db, { titulo: 'E', rat: RAT, casos: ETAPAS });
  const s = T.crearSesion(m.db, { cursoId: m.c.id, actividadId: act.id, config: { vigilarIrat: false, vigilarTrat: false, minApp: 10, ...config } }, 0);
  for (const x of m.c.alumnos) T.confirmarAsistencia(s, x.id, s.codigo, 0);
  T.cambiarFase(s, 'aplicacion', 0, m.en); T.registrarPresencia(s, m.en, 1);
  return { ...m, s, e: s.actividad.casos };
}
test('casos: lee etapas y conserva los casos numerados como casos de una etapa', () => {
  const { preguntas: [a, b, c, d], errores } = leerCasos(ETAPAS);
  assert.deepEqual(errores, []);
  assert.deepEqual([a, b, c, d].map(p => [p.caso, p.etapa, p.minutos, p.opciones.length, !!p.correcta]), [[1, 1, 8, 3, true], [1, 2, null, 2, false], [1, 3, 5, 0, false], [2, 1, null, 2, true]]);
  assert.equal(a.intro, 'Texto inicial.\nSegundo renglón.'); assert.match(a.info, /sigue siendo/); assert.equal(a.explicacion, 'CLAVE-UNO');
  const viejo = leerCasos('1. Uno\na) x\n*b) y\n2. Dos\na) x\nb) y');
  assert.deepEqual(viejo.preguntas.map(p => [p.caso, p.etapa]), [[1, 1], [2, 1]]); assert.deepEqual(viejo.errores, []);
  assert.match(leerCasos('CASO: x\nETAPA 1\nhola').errores[0], /Pregunta/);
  assert.match(leerCasos('CASO: x\nETAPA 1\nPregunta: y\na) sola').errores[0], /dos opciones/);
  assert.match(leerCasos('CASO: x\nhola').errores.join(), /ETAPA 1/);
});
test('casos: una etapa cerrada no llega a nadie y la clave tampoco', () => {
  const { s, e, ids: [ana, , carla], en } = montarEtapas();
  assert.deepEqual(T.vistaAlumno(s, ana, en).etapas, []);
  assert.throws(() => T.abrirEtapa(s, e[1].id), /en orden/); assert.throws(() => T.elegirCaso(s, ana, e[0].id, e[0].correcta), /no está abierta/);
  T.abrirEtapa(s, e[0].id, 0); assert.equal(s.finFase, 480000);
  for (const v of [T.vistaAlumno(s, ana, en, 1), T.vistaProyector(s, en, 1)]) assert.ok(!/SECRETO|CLAVE-UNO|"correcta"|Otro/.test(JSON.stringify(v)));
  T.elegirCaso(s, ana, e[0].id, e[0].correcta, 1); T.responderCaso(s, ana, e[0].id, e[0].correcta, 'mi porqué', 2);
  assert.ok(!JSON.stringify([T.vistaAlumno(s, carla, en, 3), T.vistaProyector(s, en, 3)]).includes('mi porqué')); // otro equipo no la ve aún
  T.mostrarEtapa(s, e[0].id);
  const v = T.vistaAlumno(s, carla, en); assert.equal(v.etapas[0].equipos[0].texto, 'mi porqué'); assert.equal(v.etapas[0].correcta, undefined);
  T.liberar(s, e[0].id, true); assert.equal(T.vistaAlumno(s, carla, en).etapas[0].correcta, e[0].correcta);
});
test('casos: primero la elección propia, después letra y justificación del portavoz', () => {
  const { s, e: [p], ids: [ana, beto], en } = montarEtapas(); T.abrirEtapa(s, p.id, 0);
  assert.throws(() => T.responderCaso(s, ana, p.id, p.correcta, 'x', 1), /elección individual/);
  T.elegirCaso(s, ana, p.id, p.opciones[0].id, 1);
  assert.throws(() => T.responderCaso(s, ana, p.id, p.correcta, '  ', 1), /por qué/);
  assert.throws(() => T.responderCaso(s, ana, p.id, null, 'x', 1), /letra/);
  assert.throws(() => T.responderCaso(s, beto, p.id, p.correcta, 'x', 1), /portavoz/);
  assert.deepEqual(T.vistaAlumno(s, ana, en).etapas[0].faltan, ['Beto']);
  T.responderCaso(s, ana, p.id, p.correcta, 'razón', 2);
  assert.equal(T.vistaAlumno(s, beto, en).etapas[0].respuesta, undefined); // Beto aún no eligió
  T.elegirCaso(s, beto, p.id, p.opciones[2].id, 3);
  assert.equal(T.vistaAlumno(s, beto, en).etapas[0].respuesta.texto, 'razón');
  assert.throws(() => T.elegirCaso(s, beto, p.id, p.correcta, 4), /ya envió/);
  assert.throws(() => T.responderCaso(s, ana, p.id, p.correcta, 'tarde', 5e6), /tiempo/);
});
test('casos: 8 + 2 por etapa; sin correcta la justificación vale la etapa; lo no abierto no cuenta', () => {
  const { s, e, ids: [ana, , carla] } = montarEtapas();
  const app = id => T.notas(s, s.alumnos.find(a => a.id === id)).partes.app;
  assert.equal(app(ana).estado, 'pendiente');
  T.abrirEtapa(s, e[0].id, 0); T.elegirCaso(s, ana, e[0].id, e[0].correcta, 1); T.responderCaso(s, ana, e[0].id, e[0].correcta, 'x', 1);
  assert.throws(() => T.calificarJustificacion(s, 'E1', e[0].id, true), /cierres la etapa/);
  T.mostrarEtapa(s, e[0].id); assert.deepEqual([app(ana).logrado, app(ana).total, app(ana).porCalificar], [8, 10, 1]);
  T.calificarJustificacion(s, 'E1', e[0].id, true); assert.equal(app(ana).valor, 4); assert.equal(app(carla).valor, 0);
  T.abrirEtapa(s, e[1].id, 0); T.elegirCaso(s, ana, e[1].id, e[1].opciones[0].id, 1); T.responderCaso(s, ana, e[1].id, e[1].opciones[0].id, 'x', 1);
  T.abrirEtapa(s, e[2].id, 2); // la 2 se cierra sin mostrarse
  assert.throws(() => T.responderCaso(s, ana, e[1].id, e[1].opciones[1].id, 'y', 3), /no está abierta/);
  T.responderCaso(s, ana, e[2].id, null, 'respuesta abierta', 3); T.mostrarEtapa(s, e[2].id);
  T.calificarJustificacion(s, 'E1', e[1].id, false); T.calificarJustificacion(s, 'E1', e[2].id, true);
  assert.deepEqual([app(ana).logrado, app(ana).total, app(ana).porCalificar], [20, 30, 0]);
  assert.throws(() => T.calificarJustificacion(s, 'E2', e[0].id, true), /no envió/);
});
test('casos: pausar con una etapa abierta y seguir otro día conserva todo', () => {
  const { s, e: [p], ids: [ana], en } = montarEtapas(); T.abrirEtapa(s, p.id, 0);
  T.elegirCaso(s, ana, p.id, p.correcta, 1); T.responderCaso(s, ana, p.id, p.correcta, 'x', 2);
  T.pausar(s, 60000); assert.ok(!JSON.stringify(T.vistaAlumno(s, ana, en)).includes('falló'));
  assert.throws(() => T.mostrarEtapa(s, p.id), /durante la fase/);
  T.reanudar(s, null, 1e9); T.confirmarAsistencia(s, ana, s.codigo, 1e9);
  assert.equal(s.finFase, 1e9 + 420000); assert.equal(T.vistaAlumno(s, ana, en).etapas[0].respuesta.texto, 'x');
  T.cambiarFase(s, 'revelar', 1e9); assert.equal(T.vistaAlumno(s, ana, en).preguntas.length, 1); // solo la etapa abierta
});
test('casos: una clase iniciada antes de las etapas conserva su pantalla y su nota', () => {
  const { s, ids: [ana], en } = montar({ vigilarIrat: false, vigilarTrat: false }); s.reglas = 2;
  for (const k of ['etapas', 'elecciones', 'justificaciones']) delete s[k];
  for (const p of s.actividad.casos) for (const k of ['caso', 'etapa']) delete p[k];
  T.cambiarFase(s, 'aplicacion', 0, en); T.registrarPresencia(s, en, 1); const [p] = s.actividad.casos;
  assert.ok(s.finFase); assert.equal(T.vistaAlumno(s, ana, en).preguntas.length, 1);
  T.responderCaso(s, ana, p.id, p.correcta, '', 1); T.cambiarFase(s, 'revelar', 2); T.liberar(s, p.id, true);
  assert.equal(T.vistaAlumno(s, ana, en).preguntas[0].correcta, p.correcta);
  assert.equal(T.notas(s, s.alumnos[0]).partes.app.valor, 4); T.vistaDocente(s, en); T.vistaProyector(s, en); T.csvNotas(s);
});

test('aclaración: más falladas primero y comparación individual/equipo, sin delatar la clave', () => {
  const { s, ids: [ana, beto, carla], en } = montar({ vigilarIrat: false, vigilarTrat: false }), [p, q] = s.actividad.rat;
  T.cambiarFase(s, 'irat', 0);
  for (const id of [ana, beto, carla]) T.responderIrat(s, id, p.id, p.correcta, 1);
  T.responderIrat(s, ana, q.id, q.correcta, 1); T.responderIrat(s, beto, q.id, q.opciones[1].id, 1);
  T.cambiarFase(s, 'trat', 0, en); const mal = p.opciones.find(o => o.id !== p.correcta).id;
  T.responderTrat(s, ana, p.id, mal, 1); T.responderTrat(s, ana, p.id, p.correcta, 1); T.responderTrat(s, ana, q.id, q.correcta, 1);
  T.cambiarFase(s, 'aclaracion', 0);
  const d = T.vistaDocente(s, en); assert.deepEqual(d.masFalladas, [q.id, p.id]);
  assert.deepEqual(d.preguntas[0].comparacion, { respondieron: 3, acertaron: 3, equipos: 1, alPrimero: 0, alFinal: 1 });
  let v = T.vistaProyector(s, en).preguntas; assert.deepEqual([v[0].numero, v[1].numero], [2, 1]); assert.equal(v[0].comparacion, undefined);
  T.liberar(s, q.id, true); v = T.vistaProyector(s, en).preguntas; assert.equal(v[0].comparacion.acertaron, 1); assert.equal(v[1].comparacion, undefined);
});
test('minutos en apelaciones, aclaración y discusión: opcionales y con +1', () => {
  const { s, ids: [ana], en } = montar({ minApelaciones: 2, vigilarTrat: false }), p = s.actividad.rat[0];
  T.cambiarFase(s, 'apelaciones', 0, en); assert.equal(s.finFase, 120000);
  T.apelar(s, ana, p.id, 'a tiempo', 1000); assert.throws(() => T.apelar(s, ana, p.id, 'tarde', 200000), /tiempo/);
  T.sumarTiempo(s, 60, 200000); T.apelar(s, ana, p.id, 'con prórroga', 201000);
  T.cambiarFase(s, 'aclaracion', 0); assert.equal(s.finFase, null);
  delete s.config.minutos.revelar; T.cambiarFase(s, 'revelar', 0); assert.equal(s.finFase, null); // clase anterior
});

test('individual: a cero se entrega sola y con más tiempo se reabre', () => {
  const { s, ids: [ana, beto, carla], en } = montar({ minIrat: 1, vigilarIrat: false }), [p, q] = s.actividad.rat;
  T.cambiarFase(s, 'irat', 0); T.registrarPresencia(s, id => id !== carla, 1);
  T.responderIrat(s, ana, p.id, p.correcta, 1); T.marcarRevisar(s, ana, q.id, true); T.entregarIrat(s, beto, 2);
  assert.throws(() => T.marcarRevisar(s, beto, q.id, true), /entregaste/);
  assert.deepEqual(T.vistaAlumno(s, ana, en, 10).revisar, { [q.id]: true }); assert.equal(T.vistaAlumno(s, ana, en, 10).entregado, false);
  let v = T.vistaAlumno(s, ana, en, 70000); assert.deepEqual([v.entregado, v.porTiempo], [true, true]);
  assert.equal(T.vistaAlumno(s, beto, en, 70000).porTiempo, false);
  assert.deepEqual(T.vistaDocente(s, en, 70000).equipos.flatMap(e => e.alumnos).map(a => a.entregado), [true, true, false]); // Carla no vino
  T.sumarTiempo(s, 300, 70000); v = T.vistaAlumno(s, ana, en, 71000); assert.equal(v.entregado, false);
  T.responderIrat(s, ana, q.id, q.correcta, 72000); assert.equal(T.vistaAlumno(s, beto, en, 71000).entregado, true); // quien entregó, entregó
});

test('Bloom: opcional, validado y nunca llega al estudiante ni a la proyección', () => {
  const r = leerPreguntas('1. Uno\na) x\n*b) y\n> porque\nbloom: análizar.\n2. Dos\n*a) x\nb) y\nBloom: Memorizar');
  assert.equal(r.preguntas[0].bloom, 'Analizar'); assert.equal(r.preguntas[0].explicacion, 'porque'); assert.match(r.errores[0], /Línea 9: el nivel de Bloom/);
  const db = { cursos: [], actividades: [], sesiones: [] }, c = T.guardarCurso(db, { nombre: 'C', lista: 'Ana; E1' }), id = c.alumnos[0].id;
  const a = T.guardarActividad(db, { titulo: 'A', rat: '1. Uno\na) x\n*b) y\nBloom: Crear', casos: 'ETAPA 1\nPregunta: p\nBloom: Evaluar' });
  const s = T.crearSesion(db, { cursoId: c.id, actividadId: a.id, config: { vigilarIrat: false, vigilarTrat: false } }, 0); T.confirmarAsistencia(s, id, s.codigo, 0);
  for (const f of T.fasesDe(s)) { T.cambiarFase(s, f, 0); if (f === 'aplicacion') T.abrirEtapa(s, s.actividad.casos[0].id, 0); assert.ok(!/bloom|Crear|Evaluar|masLarga/i.test(JSON.stringify([T.vistaAlumno(s, id, () => true), T.vistaProyector(s, () => true)])), f); }
  assert.equal(T.vistaDocente(s, () => true).preguntas[0].bloom, 'Crear'); assert.equal(T.vistaDocente(s, () => true).casos[0].bloom, 'Evaluar');
});
test('aviso de la correcta más larga', () => {
  const [a, b, c] = leerPreguntas('1. U\na) corta\n*b) mucho más larga\n2. D\n*a) igual\nb) igual\n3. T\na) la incorrecta es larga\n*b) no').preguntas;
  assert.deepEqual([a, b, c].map(correctaMasLarga), [true, false, false]);
});
test('borradores: guardan con errores, no se usan en clase ni tocan la versión publicada; duplicar', () => {
  const { db, c } = montar(), pub = db.actividades[0], antes = structuredClone(pub); db.sesiones = [];
  const b = T.guardarActividad(db, { borrador: true, titulo: '', rat: 'a medias', casos: '' });
  assert.equal(b.titulo, 'Sin título'); assert.throws(() => T.crearSesion(db, { cursoId: c.id, actividadId: b.id }), /borrador/);
  T.guardarActividad(db, { id: pub.id, borrador: true, titulo: 'Nuevo', rat: 'roto', casos: '' });
  const { edicion, ...resto } = pub; assert.deepEqual(resto, antes); assert.equal(edicion.ratTexto, 'roto');
  const s = T.crearSesion(db, { cursoId: c.id, actividadId: pub.id }); assert.equal(s.actividad.titulo, 'A');
  const d = T.duplicarActividad(db, pub.id); assert.notEqual(d.id, pub.id); assert.equal(d.titulo, 'A (copia)'); assert.deepEqual(d.rat, pub.rat); assert.equal(db.actividades.indexOf(d), 1);
  T.descartarBorrador(db, pub.id); assert.deepEqual(pub, antes); assert.throws(() => T.descartarBorrador(db, b.id), /bórrala/);
  assert.throws(() => T.guardarActividad(db, { id: b.id, titulo: 'X', rat: 'roto' }), /Línea 1/); assert.equal(b.borrador, true);
  T.guardarActividad(db, { id: b.id, titulo: 'X', rat: RAT }); assert.ok(!('borrador' in b) && !('edicion' in b)); assert.equal(b.rat.length, 2);
});

function montarPrueba(config = {}) {
  const m = montar(), act = T.guardarActividad(m.db, { tipo: 'prueba', titulo: 'P', rat: RAT }); m.db.sesiones = [];
  const s = T.crearSesion(m.db, { cursoId: m.c.id, actividadId: act.id, tipo: 'prueba', config }, 0);
  for (const id of m.ids) T.confirmarAsistencia(s, id, s.codigo, 0);
  return { ...m, s, act };
}
test('prueba normal: tres fases, vigilancia, nota sobre el máximo y sin equipos', () => {
  const { s, ids: [ana, beto, carla], en } = montarPrueba({ notaMaxima: 20, minIrat: 1 }), [p, q] = s.actividad.rat;
  assert.deepEqual(T.fasesDe(s), ['espera', 'irat', 'fin']); assert.throws(() => T.cambiarFase(s, 'trat'), /no válida/);
  T.cambiarFase(s, 'irat', 0); T.registrarPresencia(s, id => id !== carla, 1);
  assert.equal(T.vistaAlumno(s, ana, en, 1).preguntas, undefined); T.ingreso(s, ana, {}, 1);
  const v = T.vistaAlumno(s, ana, en, 1); assert.deepEqual(v.companeros, []); assert.ok(!/correcta|explicacion|porque sí/.test(JSON.stringify(v)));
  T.responderIrat(s, ana, p.id, p.correcta, 2);
  const sale = t => { T.salida(s, ana, 'pestana', 0, t); T.ingreso(s, ana, {}, t + 3000); };
  sale(1000); sale(5000); sale(9000); assert.equal(T.vigDe(s, ana).bloqueado, true); T.accionDocente(s, ana, 'desbloquear');
  T.entregarIrat(s, ana, 20000); const n = T.vigDe(s, ana).incidentes.length;
  T.salida(s, ana, 'pestana', 0, 21000); assert.equal(T.vigDe(s, ana).incidentes.length, n); // quien entregó puede irse
  assert.equal(T.vistaAlumno(s, ana, en, 22000).vigilancia.activa, false); assert.equal(T.vistaAlumno(s, beto, en, 22000).vigilancia.activa, true);
  assert.throws(() => T.responderIrat(s, ana, q.id, q.correcta, 22000), /entregaste/);
  T.cambiarFase(s, 'fin', 30000); const f = T.vistaAlumno(s, ana, en, 30000);
  assert.equal(f.notas.final, 10); assert.equal(f.notas.maxima, 20); assert.deepEqual(Object.keys(f.notas.partes), ['irat']); assert.equal(f.preguntas, undefined);
  assert.equal(T.vistaDocente(s, en).equipos.length, 1);
  const csv = T.csvNotas(s); assert.match(csv, /Ana;10;20;1;2;1;Presente;3/); assert.match(csv, /Carla;0;20;0;2;0;Ausente/); assert.ok(!/equipo/i.test(csv));
});
test('prueba normal: las respuestas correctas solo si la docente lo pide, y nunca a quien faltó', () => {
  const { s, ids: [ana, , carla], en } = montarPrueba({ verRespuestas: true, vigilarIrat: false });
  T.cambiarFase(s, 'irat', 0); T.registrarPresencia(s, id => id === ana, 1);
  assert.ok(!/correcta/.test(JSON.stringify(T.vistaAlumno(s, ana, en, 1)))); T.cambiarFase(s, 'fin', 2);
  assert.ok(T.vistaAlumno(s, ana, en, 3).preguntas.every(p => p.correcta)); assert.equal(T.vistaAlumno(s, carla, en, 3).preguntas, undefined);
});
test('prueba normal: convive con una clase TBL en pausa, sin tocarla', () => {
  const { db, c, s: clase, ids: [ana], en } = montar({ vigilarIrat: false }), pedir = tipo => T.crearSesion(db, { cursoId: c.id, actividadId: db.actividades[0].id, tipo }, 5);
  T.cambiarFase(clase, 'irat', 1); T.responderIrat(clase, ana, clase.actividad.rat[0].id, clase.actividad.rat[0].correcta, 2);
  assert.throws(() => pedir('prueba'), /Páusala o ciérrala/); T.pausar(clase, 3); const antes = structuredClone(clase);
  assert.throws(() => pedir(), /Ciérrala antes/); const s = pedir('prueba');
  assert.deepEqual(s.actividad.casos, []); assert.equal(T.sesionDeAlumno(db, ana), s); assert.equal(T.otraEnMarcha(db, clase), s);
  T.guardarCurso(db, { id: c.id, nombre: 'C', lista: 'Ana; E9\nBeto; E1\nCarla; E2' });
  assert.equal(clase.alumnos[0].equipo, 'E9'); assert.equal(s.alumnos[0].equipo, 'C'); clase.alumnos[0].equipo = 'E1';
  s.cerrada = true; assert.deepEqual(clase, antes); assert.equal(T.sesionDeAlumno(db, ana), clase); assert.equal(T.vistaAlumno(clase, ana, en).fase, 'pausa');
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

test('servidor: portavoz desconectado, dos piden el turno a la vez y solo uno lo recibe', async () => {
  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'tbl-'));
  const srv = await crearServidor({ carpeta, clave: 'clave-de-prueba', demora: 0, relevoMs: 600 }); await new Promise(r => srv.listen(0, r));
  const url = `http://localhost:${srv.address().port}`, esperar = ms => new Promise(r => setTimeout(r, ms));
  const post = async (r, d, cookie = '') => { const x = await fetch(url + '/api/' + r, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify(d) }); return { estado: x.status, d: await x.json(), cookie: x.headers.get('set-cookie')?.split(';')[0] }; };
  try {
    const doc = (await post('docente/entrar', { clave: 'clave-de-prueba' })).cookie;
    const ver = async () => (await fetch(url + '/api/docente/datos', { headers: { cookie: doc } })).json();
    const cursoId = (await post('docente/curso', { nombre: 'X', lista: 'A;E\nB;E\nC;E' }, doc)).d.id, datos = await ver();
    const id = (await post('docente/sesion/crear', { cursoId, actividadId: datos.actividades[0].id, config: { vigilarTrat: false } }, doc)).d.id;
    const vistas = {}, cortes = [];
    const as = await Promise.all(datos.cursos.find(c => c.id === cursoId).alumnos.map(async (a, i) => {
      const cookie = (await post('alumno/entrar', { codigo: a.codigo })).cookie, corte = new AbortController(); cortes.push(corte);
      const r = await fetch(url + '/api/alumno/vivo', { headers: { cookie }, signal: corte.signal });
      (async () => { let b = ''; for await (const x of r.body) { b += Buffer.from(x); const p = b.split('\n\n'); b = p.pop(); for (const e of p) { const m = e.match(/data: (.*)/); if (m) vistas[i] = JSON.parse(m[1]); } } })().catch(() => {});
      await post('docente/sesion/asistencia', { id, alumno: a.id, fase: 'codigo' }, doc);
      return cookie;
    }));
    await post('docente/sesion/fase', { id, fase: 'trat' }, doc); await esperar(150);
    assert.equal(vistas[0].portavoz.soyYo, true);
    const p = vistas[0].preguntas[0];
    await post('alumno/trat', { pregunta: p.id, opcion: p.opciones[0].id }, as[0]);
    cortes[0].abort(); await esperar(150);
    assert.equal((await post('alumno/portavoz', { accion: 'tomar' }, as[1])).estado, 400); // aún dentro del plazo
    await esperar(700);
    const r = await Promise.all([1, 2].map(i => post('alumno/portavoz', { accion: 'tomar' }, as[i])));
    assert.deepEqual(r.map(x => x.estado).sort(), [200, 400]);
    await esperar(150);
    assert.equal([1, 2].filter(i => vistas[i].portavoz.soyYo).length, 1);
    assert.equal(vistas[1].preguntas[0].intentos.length, 1); // el intento anterior sigue contando
    cortes.forEach(c => c.abort());
  } finally { await srv.apagar(); fs.rmSync(carpeta, { recursive: true }); }
});
