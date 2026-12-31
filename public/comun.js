export const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const parrafos = t => esc(t).replaceAll('\n', '<br>');
export const $ = s => document.querySelector(s);

export async function api(ruta, datos) {
  let r;
  try {
    r = await fetch(ruta, datos === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(datos), keepalive: JSON.stringify(datos).length < 50000 });
  } catch { throw Object.assign(new Error('Sin conexión. Tu último cambio no se guardó; inténtalo de nuevo.'), { red: true }); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error || 'Algo falló. Inténtalo de nuevo.'), { estado: r.status, entrar: d.entrar });
  return d;
}

/* Repinta sin perder el campo activo, el cursor ni lo ya escrito. */
export function pintar(nodo, html) {
  if (nodo._html === html) return;
  const a = document.activeElement, id = nodo.contains(a) ? a.id : '';
  const sel = id && 'selectionStart' in a ? [a.selectionStart, a.selectionEnd] : null;
  const textos = Object.fromEntries([...nodo.querySelectorAll('textarea[id],input[type=text][id]')].map(x => [x.id, x.value]));
  const abiertos = [...nodo.querySelectorAll('details[open][id]')].map(x => x.id);
  nodo.innerHTML = nodo._html = html;
  for (const [k, v] of Object.entries(textos)) { const x = document.getElementById(k); if (x && x.dataset.conservar !== undefined) x.value = v; }
  abiertos.forEach(k => document.getElementById(k)?.setAttribute('open', ''));
  const nuevo = id && document.getElementById(id);
  if (nuevo) { nuevo.focus({ preventScroll: true }); if (sel && sel[0] != null) try { nuevo.setSelectionRange(...sel); } catch { /* no aplica */ } }
}

export function brindis(texto, tipo = '') {
  let z = $('#brindis');
  if (!z) { z = document.createElement('div'); z.id = 'brindis'; z.setAttribute('role', 'status'); z.setAttribute('aria-live', 'polite'); document.body.append(z); }
  const d = document.createElement('div');
  d.className = 'brindis ' + tipo; d.textContent = texto; z.append(d);
  setTimeout(() => d.remove(), tipo === 'alerta' ? 9000 : 4500);
}

let fin = null, sinFin = '', previo = null, oyente = null; const ultimos = {};
/* «texto» es lo que se lee cuando la fase no tiene reloj, por ejemplo «Sin límite». */
export function fijarReloj(restante, texto = '') { fin = restante == null ? null : performance.now() + restante; sinFin = texto; marcar(); }
/* Avisa al cruzar 5 minutos, 1 minuto y cero mientras el reloj corre (no por saltos al cambiar de fase). */
export const alMarcar = f => { oyente = f; };
function marcar() {
  const r = $('#reloj'), s = fin == null ? null : Math.max(0, Math.ceil((fin - performance.now()) / 1000));
  if (s == null || s > previo + 5) for (const u in ultimos) delete ultimos[u]; // reloj nuevo o más tiempo: se vuelve a avisar
  if (s != null && previo != null && previo > s && previo - s <= 5) for (const u of [300, 60, 0])
    if (previo > u && s <= u && !(performance.now() - ultimos[u] < 20000)) { ultimos[u] = performance.now(); oyente?.(u); }
  previo = s;
  if (!r) return;
  r.hidden = s == null && !sinFin;
  r.textContent = s == null ? sinFin : s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : document.body.classList.contains('alumno') ? '0:00' : 'Se acabó el tiempo';
  r.classList.toggle('poco', s != null && s <= 60); r.classList.toggle('quieto', s == null);
}
setInterval(marcar, 500);

/* Barras de acierto individual y del equipo para una pregunta. */
export function compara(c) {
  const fila = (t, n, de) => `<div class="cmp"><span>${t}</span><i><b style="width:${de ? n / de * 100 : 0}%"></b></i><small>${de ? `${Math.round(n / de * 100)}% (${n} de ${de})` : 'sin datos'}</small></div>`;
  return `<div class="compara">${fila('Individual', c.acertaron, c.respondieron)}${fila('Equipos, primer intento', c.alPrimero, c.equipos)}${fila('Equipos, al final', c.alFinal, c.equipos)}</div>`;
}

// Fases en las que tiene sentido decir «Sin límite».
export const CON_RELOJ = ['irat', 'trat', 'apelaciones', 'aclaracion', 'aplicacion', 'revelar'];
export const NOMBRE_FASE = {
  pausa: 'En pausa', asistencia: 'Asistencia',
  espera: 'Inicio', irat: 'Prueba individual', trat: 'Prueba en equipo', apelaciones: 'Apelaciones', aclaracion: 'Aclaración',
  aplicacion: 'Casos', revelar: 'Discusión', pares: 'Evaluación de pares', fin: 'Resultados'
};
