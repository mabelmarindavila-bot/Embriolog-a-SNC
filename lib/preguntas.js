import { randomBytes } from 'node:crypto';

export const nuevoId = () => randomBytes(6).toString('hex');

/*
  Convierte texto plano en preguntas:

    1. ¿Enunciado?
    imagen: https://…        (opcional)
    a) opción
    *b) opción correcta
    > explicación            (opcional)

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
    } else if (p.explicacion) p.explicacion += '\n' + linea;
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
