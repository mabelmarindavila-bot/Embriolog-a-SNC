import { $, esc, parrafos, api, pintar, brindis, fijarReloj, compara, NOMBRE_FASE } from './comun.js';

const app = $('#app'), barra = $('#barra'), id = new URLSearchParams(location.search).get('id') || '';
let v = null, actual = 0, fase = '', cuantas = 0;
const letra = i => String.fromCharCode(65 + i);
const TEXTO = {
  espera: 'Entra con tu código personal', irat: 'Prueba individual en curso', trat: 'Prueba en equipo en curso', pares: 'Evalúa el aporte de cada integrante de tu equipo',
  fin: 'Tus resultados están en tu pantalla', pausa: 'La clase está en pausa', cerrada: 'La clase terminó'
};
const avance = (es, etapa) => `<ul class="avance">${es.map(e => `<li><strong>${esc(e.nombre)}</strong><i><b style="width:${e.de ? e.hechas / e.de * 100 : 0}%"></b></i><span>${etapa ? e.hechas ? 'envió' : 'pendiente' : `${e.hechas} de ${e.de}`}</span></li>`).join('')}</ul>`;

function pregunta() {
  // En las pruebas cada estudiante tiene otro orden de opciones: aquí las letras confundirían.
  const deCaso = ['aplicacion', 'revelar'].includes(v.fase);
  const p = v.preguntas[actual], n = v.preguntas.length, votos = p.conteo && Object.values(p.conteo).reduce((a, b) => a + b, 0);
  return `<section class="hoja"><p class="cuenta">${deCaso ? `${esc(p.rotulo)}${p.titulo ? ` · ${esc(p.titulo)}` : ''}` : `Pregunta ${p.numero ?? actual + 1}${fase === 'aclaracion' ? ` · ${actual + 1}.ª más fallada de ${n}` : ` de ${n}`}`}</p>${p.intro ? `<p>${parrafos(p.intro)}</p>` : ''}${p.info ? `<p class="info">${parrafos(p.info)}</p>` : ''}<h1 class="enunciado">${parrafos(p.texto)}</h1>${p.imagen ? `<img class="lamina" src="${esc(p.imagen)}" alt="Imagen de la pregunta">` : ''}
    ${p.opciones.map((o, i) => `<div class="revela ${o.id === p.correcta ? 'bien' : ''}"><p>${deCaso ? `<b>${letra(i)}</b> ` : ''}${esc(o.texto)}${o.id === p.correcta ? ' <em>Correcta</em>' : ''}${votos ? `<small>${p.conteo[o.id]} de ${votos} en la individual</small>` : ''}</p>${(p.equipos || []).filter(e => e.oid === o.id).map(e => `<p class="voto"><strong>${esc(e.equipo)}</strong>${e.texto ? ': ' + parrafos(e.texto) : ''}</p>`).join('')}</div>`).join('')}
    ${p.opciones.length ? '' : (p.equipos || []).map(e => `<p class="voto"><strong>${esc(e.equipo)}</strong>: ${parrafos(e.texto)}</p>`).join('')}
    ${p.comparacion ? compara(p.comparacion) : ''}
    ${p.explicacion ? `<p class="explica">${parrafos(p.explicacion)}</p>` : ''}</section>
    <div class="mandos"><button data-a="ir" data-i="${actual - 1}" ${actual ? '' : 'disabled'}>Anterior</button><button data-a="ir" data-i="${actual + 1}" ${actual < n - 1 ? '' : 'disabled'}>Siguiente</button>${p.puedeLiberar ? `<button data-a="liberar" data-v="${p.correcta || p.explicacion ? '' : '1'}">${p.correcta || p.explicacion ? 'Ocultar respuesta' : 'Mostrar respuesta'}</button>` : ''}</div>`;
}
function dibujar() {
  const hay = v.preguntas?.length || 0;
  if (v.fase !== fase) { fase = v.fase; actual = 0; cuantas = 0; }
  if (fase === 'aplicacion' && hay > cuantas && v.porEtapas) actual = hay - 1; // se proyecta la etapa recién abierta
  cuantas = hay;
  barra.hidden = false;
  pintar(barra, `<div><strong>${esc(v.titulo)}</strong><small>${esc(v.curso)}</small></div><span class="fase">${esc(NOMBRE_FASE[v.fase] || '')}</span>${v.codigo && v.fase !== 'espera' && v.fase !== 'fin' ? `<span class="codigo-dia"><small>Asistencia</small><b>${v.codigo}</b></span>` : ''}<span id="reloj" hidden></span>`);
  const aviso = TEXTO[v.fase] ? `<div class="cartel"><h1>${TEXTO[v.fase]}</h1>${v.fase === 'espera' ? `<p class="direccion">${esc(location.host)}</p>${v.codigo ? `<p>Código de asistencia de hoy</p><p class="gigante">${v.codigo}</p>` : ''}<p>${v.conectados} de ${v.total} conectados</p>` : ''}${v.fase === 'pares' ? `<p>${v.completaron} de ${v.total} completaron</p>` : ''}${v.fase === 'irat' ? `<p>${v.entregaron} de ${v.total} entregaron</p>` : ''}</div>` : '';
  pintar(app, aviso + (v.equipos ? avance(v.equipos, v.porEtapas) : '') + (v.preguntas?.length ? pregunta() : fase === 'aplicacion' ? '<div class="cartel"><h1>Casos de aplicación</h1><p>En un momento empieza la primera etapa</p></div>' : ''));
  fijarReloj(v.restante);
}
const mover = i => { if (v?.preguntas?.[i]) { actual = i; dibujar(); } };
document.addEventListener('click', e => {
  const b = e.target.closest('[data-a]'); if (!b || b.disabled) return;
  if (b.dataset.a === 'ir') mover(Number(b.dataset.i));
  else api('/api/docente/sesion/liberar', { id, pregunta: v.preguntas[actual].id, mostrar: !!b.dataset.v }).catch(x => brindis(x.message, 'alerta'));
});
document.addEventListener('keydown', e => { if (e.key === 'ArrowRight' || e.key === 'PageDown') mover(actual + 1); if (e.key === 'ArrowLeft' || e.key === 'PageUp') mover(actual - 1); });
function conectar() {
  const f = new EventSource('/api/docente/proyector?id=' + encodeURIComponent(id));
  f.addEventListener('vista', e => { v = JSON.parse(e.data); if (v) dibujar(); else pintar(app, '<p class="centro">Esa clase ya no existe.</p>'); });
  f.onerror = () => { if (f.readyState !== EventSource.CLOSED) return; if (!v) pintar(app, '<p class="centro">No se pudo abrir. Entra primero a tu panel y pulsa «Vista para proyectar».</p>'); setTimeout(conectar, 4000); };
}
conectar();
