// Necesita un PostgreSQL de usar y tirar: PRUEBA_PG=postgresql://… npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { abrirPostgres } from '../lib/almacen.js';

const url = process.env.PRUEBA_PG;
const vacio = () => ({ version: 1, cursos: [], actividades: [], sesiones: [], tokens: {} });
test('PostgreSQL conserva cambios, borrados y el orden de las clases', { skip: !url && 'sin PRUEBA_PG' }, async () => {
  let a = await abrirPostgres(`psql '${url}'`, vacio);
  a.db.cursos = [{ id: 'c', nombre: "Ñandú 'x'" }];
  a.db.sesiones = [{ id: 'b', creada: 2 }, { id: 'a', creada: 1 }];
  a.guardar(); assert.equal(await a.cerrar(), true);
  a = await abrirPostgres(url, vacio);
  assert.equal(a.db.cursos[0].nombre, "Ñandú 'x'");
  assert.deepEqual(a.db.sesiones.map(s => s.id), ['a', 'b']);
  a.db.sesiones.shift(); a.db.cursos = []; await a.cerrar();
  a = await abrirPostgres(url, vacio);
  assert.deepEqual([a.db.sesiones.length, a.db.cursos.length], [1, 0]);
  a.db.sesiones = []; await a.cerrar();
  // La copia previa se hace una sola vez y no cambia después.
  const { default: pg } = await import('pg'); const c = new pg.Client(url); await c.connect();
  const { rows } = await c.query("SELECT valor FROM tbl_respaldo WHERE clave = 'base'");
  await c.end();
  assert.equal(rows.length, 1); assert.match(rows[0].valor, /Ñandú/);
});
test('si la base no responde, falla en vez de empezar de cero', async () => {
  await assert.rejects(abrirPostgres('postgresql://u:p@127.0.0.1:1/x', vacio));
  await assert.rejects(abrirPostgres('no es una dirección', vacio), /postgresql/);
});
