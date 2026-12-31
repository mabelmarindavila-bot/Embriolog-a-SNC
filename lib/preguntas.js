import { randomBytes } from 'node:crypto';

export const nuevoId = () => randomBytes(6).toString('hex');

// Nivel de Bloom, opcional y solo para la docente: nunca se envía a los estudiantes.
export const BLOOM = ['Recordar', 'Comprender', 'Aplicar', 'Analizar', 'Evaluar', 'Crear'];
const llano = t => t.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\.$/, '');
function ponerBloom(p, linea, n, errores) {
  const m = linea.match(/^bloom\s*:\s*(.*)$/i);
  if (!m) return false;
  const nivel = BLOOM.find(b => llano(b) === llano(m[1]));
  if (nivel) p.bloom = nivel; else errores.push(`Línea ${n}: el nivel de Bloom debe ser ${BLOOM.join(', ')}.`);
  return true;
}
// Una correcta más larga que todas las demás es una pista para quien no sabe la respuesta.
export function correctaMasLarga(p) {
  const c = p.opciones.find(o => o.id === p.correcta);
  return !!c && p.opciones.every(o => o === c || o.texto.length < c.texto.length);
}

/*
  Convierte texto plano en preguntas:

    1. ¿Enunciado?
    imagen: https://…        (opcional)
    a) opción
    *b) opción correcta
    > explicación            (opcional)
    Bloom: Aplicar           (opcional)

  Los identificadores de las opciones son aleatorios a propósito: si fueran
  0,1,2… el estudiante podría deducir el orden original desde el navegador.
*/
export function leerPreguntas(texto, { exigirCorrecta = true } = {}) {
  const preguntas = [], errores = [];
  let p = null;
  String(texto || '').split(/\r?\n/).forEach((cruda, i) => {
    const linea = cruda.trim(), n = i + 1;
    if (!linea) return;
    let m;
    if ((m = linea.match(/^(\d+)\s*[.)-]\s+(.+)$/))) {
      p = { id: nuevoId(), linea: n, texto: m[2], imagen: '', opciones: [], correcta: null, explicacion: '' };
      preguntas.push(p);
    } else if (!p) {
      errores.push(`Línea ${n}: cada pregunta debe empezar con un número, por ejemplo «1. …».`);
    } else if ((m = linea.match(/^(\*)?\s*([a-h])\s*[.)]\s*(\*)?\s*(.+)$/i))) {
      const o = { id: nuevoId(), texto: m[4] };
      p.opciones.push(o);
      if (m[1] || m[3]) {
        if (p.correcta) errores.push(`Línea ${n}: esta pregunta tiene más de una opción marcada con *.`);
        p.correcta = o.id;
      }
    } else if ((m = linea.match(/^>\s*(.*)$/))) {
      p.explicacion += (p.explicacion ? '\n' : '') + m[1];
    } else if ((m = linea.match(/^imagen:\s*(\S+)$/i))) {
      if (/^(https:\/\/|\/material\/)/.test(m[1])) p.imagen = m[1];
      else errores.push(`Línea ${n}: la imagen debe ser un enlace que empiece por https://`);
    } else if (ponerBloom(p, linea, n, errores)) return;
    else if (p.explicacion) p.explicacion += '\n' + linea;
    else if (p.opciones.length) p.opciones.at(-1).texto += ' ' + linea;
    else p.texto += '\n' + linea;
  });
  preguntas.forEach((q, i) => {
    if (q.opciones.length < 2) errores.push(`Pregunta ${i + 1} (línea ${q.linea}): necesita al menos dos opciones.`);
    else if (exigirCorrecta && !q.correcta) errores.push(`Pregunta ${i + 1} (línea ${q.linea}): marca la opción correcta con un asterisco, por ejemplo «*b) …».`);
    delete q.linea;
  });
  return { preguntas, errores };
}

/*
  Casos. Dos formatos:
  - El de siempre: preguntas numeradas. Cada una es un caso de una sola etapa.
  - Por etapas, en cuanto aparece una línea «ETAPA»:

    CASO: título
    Texto inicial.
    ETAPA 1 (8 minutos)
    Información: …           (opcional)
    Pregunta: …
    a) …                     (sin opciones = respuesta abierta)
    *b) …                    (el asterisco es opcional)
    > explicación            (opcional)

  Devuelve siempre una lista plana de etapas; «caso» dice a cuál pertenece cada una.
*/
const ETAPA = /^etapa\s*\d*\s*(?:[(:.-]?\s*(\d+)\s*min[a-z]*\.?\s*\)?)?\s*[:.]?$/i;
const CASO = /^caso\s*\d*\s*(?:[:.-]\s*(.*))?$/i;
export function leerCasos(texto) {
  const lineas = String(texto || '').split(/\r?\n/).map(l => l.trim());
  if (!lineas.some(l => ETAPA.test(l))) {
    const r = leerPreguntas(texto, { exigirCorrecta: false });
    if (r.errores.length && lineas.some(l => /^caso\s*\d*\s*:/i.test(l))) r.errores.push('Si es un caso por etapas, escribe una línea «ETAPA 1» antes de cada etapa.');
    return { preguntas: r.preguntas.map((p, i) => ({ ...p, caso: i + 1, etapa: 1 })), errores: r.errores };
  }
  const casos = [], errores = [];
  let caso = null, p = null, destino = 'intro';
  const sumar = (o, k, t, sep = '\n') => { o[k] += (o[k] ? sep : '') + t; };
  lineas.forEach((l, i) => {
    if (!l) return;
    const n = i + 1; let m;
    if ((m = l.match(ETAPA))) {
      if (!caso) casos.push(caso = { titulo: '', intro: '', etapas: [], linea: n });
      p = { id: nuevoId(), linea: n, info: '', texto: '', imagen: '', opciones: [], correcta: null, explicacion: '', minutos: m[1] ? Math.min(240, Number(m[1])) : null };
      caso.etapas.push(p); destino = 'info';
    } else if ((m = l.match(CASO))) {
      casos.push(caso = { titulo: m[1] || '', intro: '', etapas: [], linea: n }); p = null; destino = 'intro';
    } else if (!caso) errores.push(`Línea ${n}: empieza con «CASO: título» o «ETAPA 1».`);
    else if (!p) sumar(caso, 'intro', l);
    else if ((m = l.match(/^informaci[oó]n\s*:\s*(.*)$/i))) { destino = 'info'; if (m[1]) sumar(p, 'info', m[1]); }
    else if ((m = l.match(/^pregunta\s*:\s*(.*)$/i))) { destino = 'texto'; if (m[1]) sumar(p, 'texto', m[1]); }
    else if (ponerBloom(p, l, n, errores)) return;
    else if ((m = l.match(/^minutos\s*:\s*(\d+)$/i))) p.minutos = Math.min(240, Number(m[1]));
    else if ((m = l.match(/^imagen:\s*(\S+)$/i))) {
      if (/^(https:\/\/|\/material\/)/.test(m[1])) p.imagen = m[1];
      else errores.push(`Línea ${n}: la imagen debe ser un enlace que empiece por https://`);
    } else if ((m = l.match(/^>\s*(.*)$/))) { destino = 'explicacion'; sumar(p, 'explicacion', m[1]); }
    // Las opciones solo se buscan después de «Pregunta:», para no confundir una lista dentro de la información.
    else if (destino !== 'info' && (m = l.match(/^(\*)?\s*([a-h])\s*[.)]\s*(\*)?\s*(.+)$/i))) {
      const o = { id: nuevoId(), texto: m[4] };
      p.opciones.push(o); destino = 'opcion';
      if (m[1] || m[3]) {
        if (p.correcta) errores.push(`Línea ${n}: esta etapa tiene más de una opción marcada con *.`);
        p.correcta = o.id;
      }
    } else if (destino === 'opcion') p.opciones.at(-1).texto += ' ' + l;
    else sumar(p, destino, l);
  });
  const preguntas = casos.flatMap((c, i) => {
    if (!c.etapas.length) errores.push(`Caso ${i + 1} (línea ${c.linea}): necesita al menos una línea «ETAPA 1».`);
    return c.etapas.map(({ linea, ...e }, j) => {
      const donde = `Caso ${i + 1}, etapa ${j + 1} (línea ${linea})`;
      if (!e.texto) errores.push(`${donde}: falta la línea «Pregunta: …».`);
      if (e.opciones.length === 1) errores.push(`${donde}: pon al menos dos opciones, o ninguna si es de respuesta abierta.`);
      return { ...e, caso: i + 1, etapa: j + 1, titulo: c.titulo, intro: c.intro };
    });
  });
  return { preguntas, errores };
}
