import { $, esc, parrafos, api, pintar, brindis, fijarReloj, compara, CON_RELOJ, NOMBRE_FASE } from './comun.js';

const app = $('#app'), barra = $('#barra');
let datos = null, pagina = { nombre: 'clases' }, vivo = null, fuente = null, pestana = 'vigilancia', abierto = null, confirmar = null;
let fallaGuardado = null, vistos = null, sonido = localStorage.getItem('sonido') !== 'no', audio = null, sinVer = 0;

const pedir = (ruta, d) => api('/api/docente/' + ruta, d).catch(e => { if (e.entrar) entrada(); throw e; });
const num = (x, d = 0) => x == null ? '–' : x.toLocaleString('es', { maximumFractionDigits: d });
const hora = t => new Date(t).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const fecha = t => new Date(t).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' });

/* ==================== ALERTAS ==================== */
const MOTIVO = {
  pestana: 'cambió de pestaña o aplicación', ventana: 'hizo clic fuera de la ventana', pantalla: 'salió de pantalla completa', recarga: 'recargó o cerró la página',
  desconexion: 'perdió la conexión', copiar: 'intentó copiar', pegar: 'intentó pegar', menu: 'usó el clic derecho', captura: 'intentó capturar la pantalla',
  atajo: 'usó un atajo bloqueado', imprimir: 'intentó imprimir', dispositivo: 'entró desde otro dispositivo'
};
const DECISION = { registrar: 'fugaz', avisar: 'advertencia', bloquear: 'bloqueo' };
function pitar() {
  if (!sonido) return;
  try {
    audio ??= new AudioContext(); audio.resume();
    [0, .18].forEach(t => { const o = audio.createOscillator(), g = audio.createGain(); o.frequency.value = 880; g.gain.setValueAtTime(.15, audio.currentTime + t); g.gain.exponentialRampToValueAtTime(.001, audio.currentTime + t + .15); o.connect(g).connect(audio.destination); o.start(audio.currentTime + t); o.stop(audio.currentTime + t + .16); });
  } catch { /* el navegador exige un clic previo */ }
}
const alumnosDe = v => v.equipos.flatMap(e => e.alumnos.map(a => ({ ...a, equipo: e.nombre })));
function revisarAlertas() {
  const todos = alumnosDe(vivo).flatMap(a => a.incidentes.map(i => ({ a, i }))), ids = new Set();
  todos.forEach(({ i }) => { ids.add(i.id); if (i.accion === 'bloquear') ids.add(i.id + 'b'); });
  if (vistos) {
    let grave = false;
    for (const { a, i } of todos) {
      if (!vistos.has(i.id)) {
        brindis(`${a.nombre} (${a.equipo}) ${MOTIVO[i.motivo]}`, i.tipo === 'intento' ? '' : 'alerta');
        if (i.tipo !== 'intento') grave = true;
      } else if (i.accion === 'bloquear' && !vistos.has(i.id + 'b')) { brindis(`${a.nombre} quedó en bloqueo`, 'alerta'); grave = true; }
    }
    if (grave) {
      pitar();
      if (document.hidden) { sinVer++; document.title = `(${sinVer}) Aviso · Clase TBL`; }
    }
  }
  vistos = ids;
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) { sinVer = 0; document.title = 'Docente · Clase TBL'; } });

/* ==================== CLASE EN VIVO ==================== */
const esPrueba = x => x?.tipo === 'prueba';
function estado(a) {
  if (a.bloqueado) return ['bloqueado', 'Bloqueado'];
  if (a.fuera) return ['fuera', 'Fuera ahora'];
  if (esPrueba(vivo) && vivo.fase === 'irat' && a.entregado && !a.dentro) return ['ok', 'Entregó'];
  if (!a.enLinea) return ['off', 'Sin conectar'];
  if (!a.confirmado && !vivo.cerrada && vivo.fase !== 'fin') return ['espera', 'Falta el código'];
  if (vivo.vigilada && a.exento) return ['', 'Sin vigilancia'];
  if (vivo.vigilada && !a.dentro) return ['espera', 'Aún no entra'];
  return ['ok', vivo.vigilada ? 'En la prueba' : 'Conectado'];
}
const salidas = a => a.incidentes.filter(i => i.tipo === 'salida' && i.accion !== 'registrar');
function tarjeta(a) {
  const [clase, texto] = estado(a), s = salidas(a), fuera = s.reduce((t, i) => t + (i.segundos || 0), 0);
  const avance = vivo.fase === 'irat' ? (a.entregado ? 'entregó' : `${a.respondidas}/${vivo.total}`) : vivo.fase === 'pares' ? `evaluó a ${a.evaluo} de ${a.debeEvaluar}` : a.eligio != null ? a.eligio ? 'ya eligió' : 'no ha elegido' : '';
  return `<li class="al ${clase}"><button class="al-cab" data-a="abrir" data-id="${a.id}" aria-expanded="${abierto === a.id}"><strong>${esc(a.nombre)}</strong><span class="est">${texto}</span>
    <small>${[avance, s.length ? `${s.length} ${s.length === 1 ? 'salida' : 'salidas'}, ${num(fuera)} s` : '', a.avisos.monitores ? 'dos monitores' : '', a.avisos.sinPantalla ? 'sin pantalla completa' : ''].filter(Boolean).join(' · ')}</small></button>
    ${a.enLinea && !a.confirmado && !vivo.cerrada && !vivo.pausa && vivo.fase !== 'fin' ? `<button class="admitir" data-a="asistencia" data-id="${a.id}" data-f="codigo" data-v="1">Admitir sin código</button>` : ''}
    ${a.bloqueado ? `<button class="principal" data-a="alumno" data-id="${a.id}" data-v="desbloquear">Desbloquear</button>` : ''}
    ${abierto === a.id ? `<div class="al-det">${a.incidentes.length ? `<ol>${a.incidentes.toReversed().map(i => `<li><time>${hora(i.t)}</time> ${MOTIVO[i.motivo]}${i.veces ? ` (${i.veces} veces)` : ''}${i.segundos != null ? `, ${num(i.segundos)} s` : ''}${i.accion ? ` <em class="${i.accion}">${DECISION[i.accion]}</em>` : ''}</li>`).join('')}</ol>` : '<p>Sin incidentes.</p>'}
      ${vivo.cerrada ? '' : `${vivo.vigilada && !a.bloqueado && !a.exento && !(esPrueba(vivo) && a.entregado) ? `<button data-a="alumno" data-id="${a.id}" data-v="bloquear">Bloquear</button>` : ''}<button data-a="alumno" data-id="${a.id}" data-v="${a.exento ? 'vigilar' : 'eximir'}">${a.exento ? 'Volver a vigilar' : 'Quitar vigilancia'}</button>${!esPrueba(vivo) && ['espera', 'irat', 'trat', 'apelaciones', 'aplicacion'].includes(vivo.fase) && !a.portavoz ? `<button data-a="portavoz" data-id="${a.id}">${['espera', 'irat'].includes(vivo.fase) || vivo.pausa ? 'Proponer como portavoz' : 'Hacer portavoz'}</button>` : ''}`}</div>` : ''}</li>`;
}
// Las claves empiezan ocultas cada vez que se abre el panel, por si la pantalla se está proyectando.
let verClave = false;
const botonClave = () => `<p><button data-a="clave" aria-pressed="${verClave}">${verClave ? 'Ocultar respuestas correctas' : 'Mostrar respuestas correctas'}</button></p>`;
function botonLiberar(p, desde) {
  if (esPrueba(vivo) || vivo.cerrada || vivo.fases.indexOf(vivo.fase) < vivo.fases.indexOf(desde)) return '';
  const si = vivo.liberadas[p.id], quien = desde !== 'apelaciones' ? 'a los estudiantes y en la proyección' : 'en la proyección';
  return `<p class="liberar"><button data-a="liberar" data-id="${p.id}" data-v="${si ? '' : '1'}">${si ? 'Volver a ocultar' : 'Mostrar respuesta'} ${quien}</button></p>`;
}
/* ---------- Casos por etapas ---------- */
const letra = i => String.fromCharCode(65 + i);
const ESTADO_ETAPA = { sin_abrir: 'Sin abrir', abierta: 'Abierta ahora', cerrada: 'Cerrada', mostrada: 'Respuestas a la vista' };
const enCasos = v => v.reglas >= 3 && v.fase === 'aplicacion' && !v.cerrada && !v.pausa;
const etapaViva = v => enCasos(v) ? v.casos.find(p => p.estado === 'abierta') : null;
const etapaProxima = v => enCasos(v) ? v.casos.find(p => p.estado === 'sin_abrir') : null;
const porCalificar = v => v.reglas >= 3 ? v.casos.filter(p => p.estado !== 'abierta' || v.cerrada).reduce((t, p) => t + p.equipos.filter(e => e.valida == null).length, 0) : 0;
function etapas(v) {
  if (!v.casos.length) return '<p class="vacio">Esta actividad no tiene casos.</p>';
  const prox = etapaProxima(v), falta = porCalificar(v);
  return `${botonClave()}<p class="nota">Cada etapa vale 10: 8 por la respuesta correcta y 2 por una justificación válida. Si no hay respuesta correcta, una justificación válida vale la etapa completa.</p>${falta ? `<p class="banda activa"><span><strong>${falta === 1 ? 'Falta 1 justificación' : `Faltan ${falta} justificaciones`} por calificar.</strong> Hasta entonces cuentan como 0.</span></p>` : ''}
  ${v.casos.map((p, i) => {
    const bien = o => verClave && o.id === p.correcta, antes = v.casos[i - 1], votos = Object.values(p.eligieron).reduce((a, b) => a + b, 0);
    const inicio = (p.titulo || p.intro) && (p.titulo !== antes?.titulo || p.intro !== antes?.intro) ? `<h2>${esc(p.titulo || 'Caso')}</h2>${p.intro ? `<p>${parrafos(p.intro)}</p>` : ''}` : '';
    const califica = p.estado !== 'abierta' || v.cerrada;
    return `${inicio}<section class="hoja etapa ${p.estado}"><p class="cuenta">${esc(p.rotulo)} · <strong>${ESTADO_ETAPA[p.estado]}</strong> · ${p.minutos ? `${p.minutos} min` : 'sin límite'}${p.opciones.length ? p.correcta ? '' : ' · sin respuesta correcta' : ' · respuesta abierta'}${p.bloom ? ` · Bloom: ${p.bloom}` : ''}</p>
      ${p.info ? `<p class="info">${parrafos(p.info)}</p>` : ''}${p.imagen ? `<img class="lamina" src="${esc(p.imagen)}" alt="Imagen de la etapa">` : ''}<h2 class="enunciado">${parrafos(p.texto)}</h2>
      ${p.opciones.map((o, j) => `<div class="dist ${bien(o) ? 'bien' : ''}"><span><b>${letra(j)}</b> ${esc(o.texto)}${bien(o) ? ' <em>Correcta</em>' : ''}</span><i><b style="width:${votos ? p.eligieron[o.id] / votos * 100 : 0}%"></b></i><small>${p.eligieron[o.id]}</small></div>`).join('')}
      ${p.opciones.length && p.estado !== 'sin_abrir' ? `<p class="nota">Las barras muestran la elección individual (${votos}). No puntúa.</p>` : ''}
      ${verClave && p.explicacion ? `<p class="explica">${parrafos(p.explicacion)}</p>` : ''}
      ${p.equipos.map(e => { const k = p.opciones.findIndex(o => o.id === e.oid); return `<div class="respuesta"><p><strong>${esc(e.equipo)}</strong>${k < 0 ? '' : ` eligió <strong>${letra(k)}</strong>`}${verClave && califica ? ` · ${e.puntos} de 10` : ''}</p><p>${parrafos(e.texto)}</p>${califica ? `<div class="califica" role="group" aria-label="Justificación de ${esc(e.equipo)}"><button data-a="justificacion" data-e="${esc(e.equipo)}" data-p="${p.id}" data-v="1" aria-pressed="${e.valida === true}">✓ ${p.opciones.length ? 'Justificación válida' : 'Respuesta válida'}</button><button data-a="justificacion" data-e="${esc(e.equipo)}" data-p="${p.id}" data-v="" aria-pressed="${e.valida === false}">✗ No válida</button>${e.valida == null ? '<small class="rojo">Sin calificar</small>' : ''}</div>` : ''}</div>`; }).join('')}
      ${p.estado !== 'sin_abrir' && p.sinEnviar.length ? `<p class="nota">Sin respuesta: ${p.sinEnviar.map(esc).join(', ')}.</p>` : ''}
      ${enCasos(v) ? `<p>${p.estado === 'abierta' || p.estado === 'cerrada' ? `<button data-a="pedirMostrar" data-id="${p.id}">Mostrar respuestas de todos</button> ` : ''}${p.estado === 'cerrada' ? `<button data-a="pedirAbrir" data-id="${p.id}">Reabrir</button>` : ''}${p === prox ? `<button data-a="pedirAbrir" data-id="${p.id}">Abrir esta etapa</button>` : ''}</p>` : ''}
      ${p.estado === 'mostrada' && !v.cerrada && (p.correcta || p.explicacion) ? botonLiberar(p, 'aplicacion') : ''}</section>`;
  }).join('')}`;
}
/* ---------- Avance y avisos antes de cambiar de fase ---------- */
const nombres = (xs, max = 5) => xs.slice(0, max).map(esc).join(', ') + (xs.length > max ? ` y ${xs.length - max} más` : '');
// Quien nunca llegó no cuenta como «falta por entregar».
const vino = (v, a, f) => a.enLinea || (v.reglas >= 2 ? !!a.asistencia[f]?.presente : a.respondidas > 0);
const equiposCon = (v, f) => v.equipos.filter(e => e.alumnos.some(a => vino(v, a, f)));
function avance(v) {
  const as = alumnosDe(v), barra = (t, n, de, faltan) => `<div class="cmp"><span>${t}</span><i><b style="width:${de ? n / de * 100 : 0}%"></b></i><small>${n} de ${de}</small></div>${faltan.length && n ? `<p class="nota">Faltan: ${nombres(faltan, 8)}.</p>` : ''}`;
  if (v.fase === 'irat') { const p = as.filter(a => vino(v, a, 'irat')), si = p.filter(a => a.entregado), es = equiposCon(v, 'irat'), completos = es.filter(e => e.alumnos.every(a => a.entregado || !vino(v, a, 'irat'))); return barra('Estudiantes que entregaron', si.length, p.length, p.filter(a => !a.entregado).map(a => a.nombre)) + (esPrueba(v) ? '' : barra('Equipos completos', completos.length, es.length, [])); }
  if (v.fase === 'trat') { const es = equiposCon(v, 'trat'), no = es.filter(e => e.resueltas < v.total); return barra('Equipos que terminaron', es.length - no.length, es.length, no.map(e => e.nombre)); }
  if (v.fase === 'aplicacion' && v.reglas < 3) { const es = equiposCon(v, 'aplicacion'), no = es.filter(e => e.casos < v.totalCasos); return barra('Equipos que terminaron', es.length - no.length, es.length, no.map(e => e.nombre)); }
  if (etapaViva(v)) { const es = equiposCon(v, 'aplicacion'), no = es.filter(e => !e.envio), p = as.filter(a => vino(v, a, 'aplicacion')); return (etapaViva(v).opciones.length ? barra('Estudiantes que eligieron', p.filter(a => a.eligio).length, p.length, p.filter(a => !a.eligio).map(a => a.nombre)) : '') + barra('Equipos que enviaron', es.length - no.length, es.length, no.map(e => e.nombre)); }
  if (v.fase === 'pares') { const p = as.filter(a => a.debeEvaluar && vino(v, a, 'pares')), no = p.filter(a => a.evaluo < a.debeEvaluar); return barra('Estudiantes que completaron', p.length - no.length, p.length, no.map(a => a.nombre)); }
  return '';
}
function avisosAntes(v, destino) {
  const k = v.fases.indexOf(v.fase), d = v.fases.indexOf(destino), as = alumnosDe(v), r = [];
  if (!as.some(a => a.enLinea)) r.push('<strong>No hay ningún estudiante conectado.</strong> Si la fase tiene minutos, el reloj empezará a correr igual.');
  if (d < k) r.push('Es una fase anterior: puede que ya hayan visto respuestas.');
  if (d <= k) return r;
  if (v.fase === 'irat') { const no = as.filter(a => !a.entregado && vino(v, a, 'irat')); if (no.length) r.push(`<strong>${no.length === 1 ? 'Falta 1 estudiante' : `Faltan ${no.length} estudiantes`} por entregar:</strong> ${nombres(no.map(a => `${a.nombre} (${a.respondidas} de ${v.total})`))}. Lo que ya marcaron cuenta.`); }
  if (v.fase === 'trat') { const no = equiposCon(v, 'trat').filter(e => e.resueltas < v.total); if (no.length) r.push(`<strong>Preguntas sin resolver:</strong> ${nombres(no.map(e => `${e.nombre} (${v.total - e.resueltas})`))}. Valdrán 0.`); }
  const ap = v.apelaciones.filter(x => x.estado === 'pendiente').length;
  if (v.fase === 'apelaciones' && ap) r.push(`<strong>${ap === 1 ? 'Hay 1 apelación' : `Hay ${ap} apelaciones`} sin resolver.</strong> Puedes resolverlas más tarde en la pestaña Apelaciones.`);
  if (v.fase === 'aplicacion' && v.reglas >= 3) {
    const viva = v.casos.find(p => p.estado === 'abierta'), sin = v.casos.filter(p => p.estado === 'sin_abrir').length;
    if (viva?.sinEnviar.length) r.push(`<strong>${esc(viva.rotulo)} sigue abierta.</strong> No han enviado: ${nombres(viva.sinEnviar)}.`);
    if (sin) r.push(`<strong>${sin === 1 ? 'Queda 1 etapa' : `Quedan ${sin} etapas`} sin abrir.</strong> No ${sin === 1 ? 'contará' : 'contarán'} en la nota.`);
  } else if (v.fase === 'aplicacion') { const no = equiposCon(v, 'aplicacion').filter(e => e.casos < v.totalCasos); if (no.length) r.push(`<strong>Casos sin responder:</strong> ${nombres(no.map(e => e.nombre))}.`); }
  if (v.fase === 'pares') { const no = as.filter(a => a.evaluo < a.debeEvaluar && vino(v, a, 'pares')); if (no.length) r.push(`<strong>Faltan por evaluar a su equipo:</strong> ${nombres(no.map(a => a.nombre))}.`); }
  if (esPrueba(v) && destino === 'fin') r.push(`Cada estudiante verá su nota${v.config.verRespuestas ? ' y las respuestas correctas' : ''}. Si alguien rinde la prueba más tarde, espera a que termine.`);
  const saltadas = v.fases.slice(k + 1, d).filter(f => !v.abiertas?.[f]);
  if (saltadas.length) r.push(`<strong>Te saltas:</strong> ${saltadas.map(f => NOMBRE_FASE[f]).join(', ')}.`);
  return r;
}
const listaAvisos = r => r.length ? `<ul class="avisos">${r.map(x => `<li>${x}</li>`).join('')}</ul>` : '';
// Los porcentajes delatan la clave: se ven cuando los estudiantes ya la conocen o si la docente la muestra.
const claveConocida = v => esPrueba(v) ? v.fase === 'fin' && !v.pausa : v.fases.indexOf(v.fase) >= v.fases.indexOf('apelaciones') && !v.pausa;
let porFalladas = false;

const PESTANAS = {
  vigilancia: v => `<div class="equipos ${esPrueba(v) ? 'una' : ''}">${v.equipos.map(e => `<section class="eq"><h2>${esc(e.nombre)}</h2><p class="nota">${[v.fase === 'irat' ? `${e.alumnos.filter(a => a.entregado).length} de ${e.alumnos.length} entregaron` : v.fase === 'pares' ? `${e.alumnos.filter(a => a.evaluo >= a.debeEvaluar).length} de ${e.alumnos.length} completaron` : '', v.fase === 'trat' ? e.resueltas === v.total ? '<strong>terminó</strong>' : `${e.resueltas}/${v.total} resueltas` : '', e.envio != null ? e.envio ? '<strong>envió su respuesta</strong>' : 'aún no envía' : v.fase === 'aplicacion' && v.reglas < 3 ? e.casos === v.totalCasos ? '<strong>terminó</strong>' : `${e.casos}/${v.totalCasos} casos` : '', ['trat', 'aplicacion', 'apelaciones'].includes(v.fase) ? (e.portavoz ? `portavoz: ${esc(e.portavoz)}` : '<span class="rojo">sin portavoz</span>') : e.propuesto && ['espera', 'irat'].includes(v.fase) ? `portavoz propuesto: ${esc(e.propuesto)}` : ''].filter(Boolean).join(' · ')}</p><ul>${e.alumnos.map(tarjeta).join('')}</ul></section>`).join('')}</div>`,
  preguntas: v => {
    const datos = verClave || claveConocida(v), num1 = id => v.preguntas.findIndex(p => p.id === id) + 1;
    const lista = datos && porFalladas ? v.masFalladas.map(id => v.preguntas.find(p => p.id === id)) : v.preguntas;
    return `<p>${botonClave().slice(3, -4)}${datos ? ` <button data-a="orden" aria-pressed="${porFalladas}">${porFalladas ? 'Ver en orden normal' : 'Ver primero las más falladas'}</button>` : ''}</p>
    <p class="nota">Las barras de cada opción muestran la prueba individual.${verClave ? ' <strong class="rojo">Las respuestas correctas están a la vista: no proyectes esta pantalla.</strong>' : ''}${datos && !esPrueba(v) ? ' «Equipos, al final» cuenta los que acertaron en cualquiera de sus intentos.' : ''}</p>
    ${lista.map(p => { const bien = o => verClave && o.id === p.correcta; return `<section class="hoja"><p class="cuenta">Pregunta ${num1(p.id)}${p.bloom ? ` · Bloom: ${p.bloom}` : ''} · ${p.respondieron} ${p.respondieron === 1 ? 'respuesta' : 'respuestas'}</p><h2 class="enunciado">${parrafos(p.texto)}</h2>${p.opciones.map(o => { const n = p.conteo[o.id], w = p.respondieron ? n / p.respondieron * 100 : 0; return `<div class="dist ${bien(o) ? 'bien' : ''}"><span>${esc(o.texto)}${bien(o) ? ' <em>Correcta</em>' : ''}</span><i><b style="width:${w}%"></b></i><small>${n}</small></div>`; }).join('')}${datos ? esPrueba(v) ? `<p><strong>Acertaron ${p.comparacion.acertaron} de ${p.comparacion.respondieron}.</strong></p>` : `<h3>Aciertos</h3>${compara(p.comparacion)}` : ''}${verClave && p.explicacion ? `<p class="explica">${parrafos(p.explicacion)}</p>` : ''}${botonLiberar(p, 'apelaciones')}</section>`; }).join('')}`;
  },
  apelaciones: v => v.apelaciones.length ? v.apelaciones.map(x => `<section class="hoja"><p class="cuenta">${esc(x.equipo)} · Pregunta ${x.numero} · escrita por ${esc(x.por)}</p><p>${parrafos(x.texto)}</p>${x.estado === 'pendiente' ? '' : `<p><strong>${x.estado === 'aceptada' ? 'Aceptada' : 'Rechazada'}</strong></p>`}<button class="${x.estado === 'pendiente' ? 'principal' : ''}" data-a="apelacion" data-id="${x.id}" data-v="1" ${x.estado === 'aceptada' ? 'disabled' : ''}>Aceptar</button> <button data-a="apelacion" data-id="${x.id}" data-v="" ${x.estado === 'rechazada' ? 'disabled' : ''}>Rechazar</button></section>`).join('') + '<p class="nota">Al aceptar, el equipo y cada integrante reciben la pregunta como correcta.</p>' : '<p class="vacio">Las apelaciones de los equipos aparecerán aquí.</p>',
  casos: v => v.reglas >= 3 ? etapas(v) : v.casos.length ? botonClave() + v.casos.map((p, i) => { const bien = o => verClave && o.id === p.correcta; return `<section class="hoja"><p class="cuenta">Caso ${i + 1}</p><h2 class="enunciado">${parrafos(p.texto)}</h2>${p.opciones.map(o => `<div class="revela ${bien(o) ? 'bien' : ''}"><p>${esc(o.texto)}${bien(o) ? ' <em>Correcta</em>' : ''}</p>${p.equipos.filter(e => e.oid === o.id).map(e => `<p class="voto"><strong>${esc(e.equipo)}</strong>${e.texto ? ': ' + parrafos(e.texto) : ''}</p>`).join('')}</div>`).join('')}${verClave && p.explicacion ? `<p class="explica">${parrafos(p.explicacion)}</p>` : ''}${p.correcta || p.explicacion ? botonLiberar(p, 'revelar') : ''}</section>`; }).join('') : '<p class="vacio">Esta actividad no tiene casos.</p>',
  asistencia: v => {
    if (v.reglas < 2) return '<p class="vacio">Esta clase se creó antes de que existiera la asistencia. Sus notas se calculan como siempre.</p>';
    const fs = v.fases.filter(f => v.abiertas[f] && f !== 'espera' && f !== 'fin');
    if (!fs.length) return '<p class="vacio">La asistencia de cada fase aparecerá aquí cuando la abras.</p>';
    return `<p class="nota">Presente: escribió el código de hoy y estuvo conectado durante la fase. ${esPrueba(v) ? 'Ausente significa 0.' : 'Ausente en la individual, en equipo o en casos significa 0 en esa parte.'} Puedes corregirlo a mano, también después de cerrar.</p><p><a class="boton" href="/api/docente/asistencia.csv?id=${v.id}">Descargar asistencia</a></p>
    <div class="tabla"><table><thead><tr><th>Estudiante</th>${fs.map(f => `<th>${NOMBRE_FASE[f]}</th>`).join('')}</tr></thead><tbody>${alumnosDe(v).map(a => `<tr><td>${esc(a.nombre)}<small>${esc(a.equipo)}</small></td>${fs.map(f => { const x = a.asistencia[f], si = !!x?.presente; return `<td><span class="${si ? 'verde' : 'rojo'}">${si ? '✓ Presente' : '✗ Ausente'}</span>${x?.por === 'docente' ? '<small>corregido a mano</small>' : ''}<button class="mini" data-a="asistencia" data-id="${a.id}" data-f="${f}" data-v="${si ? '' : '1'}" aria-label="Marcar ${si ? 'ausente' : 'presente'} a ${esc(a.nombre)} en ${NOMBRE_FASE[f]}">Marcar ${si ? 'ausente' : 'presente'}</button></td>`; }).join('')}</tr>`).join('')}</tbody></table></div>
    ${v.cambiosAsistencia.length ? `<h2>Cambios a mano</h2><ul>${v.cambiosAsistencia.toReversed().map(c => `<li>${fecha(c.t)}, ${hora(c.t)}: ${esc(c.alumno)}, ${c.cambio} (${NOMBRE_FASE[c.fase]})</li>`).join('')}</ul>` : ''}`;
  },
  pares: v => {
    const as = alumnosDe(v), abierta = !v.abiertas || v.abiertas.pares;
    if (!abierta) return '<p class="vacio">Las evaluaciones aparecerán aquí cuando abras la fase «Evaluación de pares».</p>';
    const faltan = as.filter(a => a.notas.partes?.pares?.estado === 'sin_evaluar').length;
    return `<p class="nota">${as.filter(a => a.debeEvaluar && a.evaluo === a.debeEvaluar).length} de ${as.length} completaron. Solo tú ves quién escribió cada comentario.</p>${faltan ? `<p class="banda falla"><strong>${faltan === 1 ? '1 persona no recibió' : `${faltan} personas no recibieron`} ninguna evaluación.</strong> Tienen 0 en esta parte hasta que decidas su puntaje.</p>` : ''}
    <div class="tabla"><table><thead><tr><th>Estudiante</th><th>Completó</th><th>Promedio recibido</th><th>Comentarios recibidos</th></tr></thead><tbody>${as.map(a => {
      const n = a.comentarios.length, est = a.notas.partes?.pares?.estado;
      return `<tr><td>${esc(a.nombre)}<small>${esc(a.equipo)}</small></td><td>${!a.debeEvaluar ? '<small>Sin compañeros</small>' : `<span class="${a.evaluo === a.debeEvaluar ? 'verde' : 'rojo'}">${a.evaluo === a.debeEvaluar ? '✓' : '✗'} ${a.evaluo} de ${a.debeEvaluar}</span>`}</td>
      <td>${n ? `<strong>${dec(a.notas.pares)}</strong> de 5<small>${n} ${n === 1 ? 'evaluación' : 'evaluaciones'}</small>` : v.config.pares ? `${a.paresDocente ? `<strong>${a.paresDocente}</strong> de 5<small>puesto por ti</small>` : '<span class="rojo">Sin evaluaciones</span>'}<span class="elige" role="group" aria-label="Puntaje de ${esc(a.nombre)}">${[1, 2, 3, 4, 5].map(k => `<button data-a="puntajePares" data-id="${a.id}" data-v="${k}" aria-pressed="${a.paresDocente === k}">${k}</button>`).join('')}</span>` : '–'}${est === 'ausente' ? '<small class="rojo">ausente en esta fase: 0</small>' : ''}</td><td class="largo">${comentarios(a) || '<small>–</small>'}</td></tr>`; }).join('')}</tbody></table></div>`;
  },
  notas: v => v.reglas >= 2 ? tablaNotas(v) : `<p><a class="boton" href="/api/docente/notas.csv?id=${v.id}">Descargar notas</a> <a class="boton" href="/api/docente/incidentes.csv?id=${v.id}">Descargar registro de salidas</a></p><div class="tabla"><table><thead><tr><th>Estudiante</th><th>Equipo</th><th>Individual</th><th>En equipo</th><th>Casos</th><th>Nota / ${v.config.notaMaxima}</th><th>Pares</th><th>Salidas</th></tr></thead><tbody>${alumnosDe(v).map(a => `<tr><td>${esc(a.nombre)}${a.comentarios.filter(c => c.comentario).map(c => `<small>${esc(c.de)}: ${esc(c.comentario)}</small>`).join('')}</td><td>${esc(a.equipo)}</td><td>${num(a.notas.irat)}%</td><td>${num(a.notas.trat)}%</td><td>${a.notas.app == null ? '–' : num(a.notas.app) + '%'}</td><td><strong>${num(a.notas.final, 1)}</strong></td><td>${num(a.notas.pares, 1)}</td><td>${a.incidentes.filter(i => i.tipo === 'salida').length}</td></tr>`).join('')}</tbody></table></div>`
};
const dec = x => num(x, 2);
const comentarios = a => a.comentarios.filter(c => c.comentario).map(c => `<small>${esc(c.de)}: ${esc(c.comentario)}</small>`).join('');
function celda(x) {
  if (!x) return '–';
  if (x.estado === 'pendiente') return '<small>Aún no se hace</small>';
  if (x.estado === 'sin_evaluar') return '<strong>0</strong><small class="rojo">sin evaluaciones: decide en Pares</small>';
  if (x.estado === 'ausente') return '<strong>0</strong><small class="rojo">por ausencia</small>';
  const por = x.estado === 'sin_responder' ? 'presente, sin responder' : x.decidio ? 'puesto por ti' : x.logrado || x.porCalificar ? `${dec(x.logrado)} de ${x.total} ${x.unidad}` : 'por respuestas incorrectas';
  return `<strong>${dec(x.valor)}</strong><small>${por}</small>${x.porCalificar ? `<small class="rojo">${x.porCalificar} sin calificar: ve a Casos</small>` : ''}`;
}
function tablaNotas(v) {
  const p = v.config.pesos, as = alumnosDe(v), hayCasos = as.some(a => a.notas.partes.app);
  return `<p><a class="boton" href="/api/docente/notas.csv?id=${v.id}">Descargar notas</a> <a class="boton" href="/api/docente/incidentes.csv?id=${v.id}">Descargar registro de salidas</a></p>
  <div class="tabla"><table><thead><tr><th>Estudiante</th><th>${esPrueba(v) ? 'Prueba' : 'Individual'}<br>de ${dec(p.irat)}</th>${esPrueba(v) ? '' : `<th>En equipo<br>de ${dec(p.trat)}</th>`}${hayCasos ? `<th>Casos<br>de ${dec(p.app)}</th>` : ''}${v.config.pares ? `<th>Pares<br>de ${dec(p.pares)}</th>` : ''}<th>Nota</th><th>Salidas</th></tr></thead><tbody>${as.map(a => `<tr><td>${esc(a.nombre)}<small>${esc(a.equipo)}</small></td><td>${celda(a.notas.partes.irat)}</td>${esPrueba(v) ? '' : `<td>${celda(a.notas.partes.trat)}</td>`}${hayCasos ? `<td>${celda(a.notas.partes.app)}</td>` : ''}${v.config.pares ? `<td>${celda(a.notas.partes.pares)}</td>` : ''}<td><strong>${dec(a.notas.final)}</strong><small>de ${dec(a.notas.maxima)}</small></td><td>${a.incidentes.filter(i => i.tipo === 'salida').length}</td></tr>`).join('')}</tbody></table></div>
  <p class="nota">${esPrueba(v) ? '' : 'La nota suma solo las fases que ya se hicieron. '}Las salidas de la pantalla son informativas: no bajan la nota.</p>`;
}
const ROTULO = { asistencia: 'Asistencia', vigilancia: 'Estudiantes', preguntas: 'Preguntas', apelaciones: 'Apelaciones', casos: 'Casos', pares: 'Pares', notas: 'Notas' };
function dibujarVivo() {
  const v = vivo, k = v.fases.indexOf(v.fase), sig = v.fases[k + 1], todos = alumnosDe(v), dentro = todos.filter(a => a.enLinea).length;
  const n = { fuera: todos.filter(a => a.fuera).length, bloq: todos.filter(a => a.bloqueado).length, pend: v.apelaciones.filter(x => x.estado === 'pendiente').length };
  const dest = confirmar?.fase, salto = v.pausa && confirmar?.reanudar, viva = etapaViva(v), prox = viva ? null : etapaProxima(v), et = confirmar?.etapa && v.casos.find(p => p.id === confirmar.etapa);
  const cosa = esPrueba(v) ? 'prueba' : 'clase', Cosa = esPrueba(v) ? 'Prueba' : 'Clase';
  const botonCierre = `<button class="peligro cierre" data-a="pedirCierre">Cerrar ${cosa}</button>`;
  pintar(app, `${fallaGuardado ? `<p class="banda falla" role="alert"><strong>${esc(fallaGuardado)}</strong> La clase puede seguir y se reintenta cada pocos segundos. Descarga una copia en Cursos si este aviso no desaparece.</p>` : ''}<div class="cab"><div><h1>${esc(v.titulo)}</h1><p>${esc(v.curso)} · ${dentro} de ${todos.length} conectados${n.fuera ? ` · <strong class="rojo">${n.fuera} fuera</strong>` : ''}${n.bloq ? ` · <strong class="rojo">${n.bloq} en bloqueo</strong>` : ''}</p></div>${v.codigo && !v.cerrada && !v.pausa ? `<p class="codigo-dia"><small>Código de hoy</small><b>${v.codigo}</b></p>` : ''}<span id="reloj" hidden></span></div>
    ${v.cerrada ? `<p class="banda">${Cosa} cerrada. Aún puedes ver resultados${esPrueba(v) ? ' y corregir la asistencia' : ' y resolver apelaciones'}.</p>` : `
    ${v.pausa ? `<div class="banda activa"><span><strong>${Cosa} en pausa</strong> desde el ${fecha(v.pausa.desde)}, en ${NOMBRE_FASE[v.fase]}. Los estudiantes no ven nada.${v.pausa.restante != null ? ` Quedaban ${Math.ceil(v.pausa.restante / 60000)} min.` : ''}</span></div>` : ''}<h2 class="zona">Fase de la ${cosa} <small>lo que ven los estudiantes</small></h2><ol class="ruta">${v.fases.map((f, i) => `<li class="${i < k ? 'pasada' : ''}"><button data-a="pedirFase" data-f="${f}" ${f === v.fase ? 'aria-current="step" disabled' : v.pausa ? 'disabled' : ''}>${NOMBRE_FASE[f]}</button></li>`).join('')}</ol>
    ${v.pausa ? '' : avance(v)}
    <div class="mandos">${salto ? `<span>¿Reanudar la ${cosa} en <strong>${NOMBRE_FASE[salto]}</strong>?${listaAvisos(avisosAntes(v, salto))}</span><button class="principal" data-a="reanudar" data-f="${salto}">Sí, reanudar</button><button data-a="cancelar">Cancelar</button>`
      : dest ? `<span>¿Pasar a todos a <strong>${NOMBRE_FASE[dest]}</strong>?${listaAvisos(avisosAntes(v, dest))}</span><button class="principal" data-a="fase" data-f="${dest}">Sí, pasar</button><button data-a="cancelar">Cancelar</button>`
      : et ? `<span>${confirmar.mostrar ? `${et.sinEnviar.length ? `Faltan por enviar: <strong>${et.sinEnviar.map(esc).join(', ')}</strong>. ` : ''}¿Mostrar las respuestas de ${esc(et.rotulo)}? Ya nadie podrá cambiarlas.` : viva ? `¿Abrir ${esc(et.rotulo)}? Se cierra ${esc(viva.rotulo)} sin mostrar sus respuestas.` : `¿Abrir ${esc(et.rotulo)}?`}</span><button class="principal" data-a="${confirmar.mostrar ? 'mostrarEtapa' : 'abrirEtapa'}" data-id="${et.id}">Sí, ${confirmar.mostrar ? 'mostrar' : 'abrir'}</button><button data-a="cancelar">Cancelar</button>`
      : confirmar?.cerrar ? `<span>¿Cerrar la ${cosa} definitivamente? No se puede reabrir; si van a seguir otro día, usa Pausar.${esPrueba(v) ? ' Al cerrarla, los estudiantes dejan de ver su nota.' : ''}</span><button class="peligro" data-a="cerrar">Sí, cerrar</button><button data-a="cancelar">Cancelar</button>`
      : confirmar?.pausar ? `<span>¿Pausar la ${cosa}? Todo queda guardado y podrás seguir otro día.</span><button class="principal" data-a="pausar">Sí, pausar</button><button data-a="cancelar">Cancelar</button>`
      : v.pausa ? `<button class="principal" data-a="pedirReanudar" data-f="${v.fase}">Reanudar en: ${NOMBRE_FASE[v.fase]}</button>${sig ? `<button data-a="pedirReanudar" data-f="${sig}">Reanudar en: ${NOMBRE_FASE[sig]}</button>` : ''}${botonCierre}`
      : `${viva ? `<button class="principal" data-a="pedirMostrar" data-id="${viva.id}">Mostrar respuestas de ${esc(viva.rotulo)}</button>` : prox ? `<button class="principal" data-a="pedirAbrir" data-id="${prox.id}">Abrir ${esc(prox.rotulo)}</button>` : ''}${sig ? `<button class="${viva || prox ? '' : 'principal'}" data-a="pedirFase" data-f="${sig}">Pasar a: ${NOMBRE_FASE[sig]}</button>` : ''}
      ${v.restante != null ? '<button data-a="tiempo" data-s="60">+1 minuto</button><button data-a="tiempo" data-s="300">+5 minutos</button>' : ''}
      <a class="boton" href="/proyector?id=${v.id}" target="_blank" rel="noopener">Vista para proyectar</a><button data-a="pedirPausa">Pausar ${cosa}</button><button data-a="sonido" aria-pressed="${sonido}">Sonido: ${sonido ? 'sí' : 'no'}</button>${botonCierre}`}</div>`}
    <h2 class="zona">Lo que ves tú <small>cambiar de pestaña no afecta a los estudiantes</small></h2><div class="pestanas" role="tablist">${Object.keys(PESTANAS).filter(p => esPrueba(v) ? ['asistencia', 'vigilancia', 'preguntas', 'notas'].includes(p) : p !== 'pares' || v.fases.includes('pares')).map(p => `<button role="tab" aria-selected="${p === pestana}" data-a="pestana" data-v="${p}">${ROTULO[p]}${p === 'apelaciones' && n.pend ? ` (${n.pend})` : p === 'casos' && porCalificar(v) ? ` (${porCalificar(v)})` : ''}</button>`).join('')}</div>
    <div>${PESTANAS[pestana](v)}</div>`);
  fijarReloj(v.cerrada ? null : v.restante, v.cerrada || v.pausa || !CON_RELOJ.includes(v.fase) || (v.fase === 'aplicacion' && v.reglas >= 3 && !viva) ? '' : 'Sin límite');
}
function abrirVivo(id) {
  fuente?.close(); vistos = null; vivo = null;
  pintar(app, '<p class="centro">Abriendo la clase…</p>');
  fuente = new EventSource('/api/docente/vivo?id=' + encodeURIComponent(id));
  let caida = false;
  fuente.addEventListener('guardado', e => { const antes = fallaGuardado; fallaGuardado = JSON.parse(e.data).error; if (antes && !fallaGuardado) brindis('Los datos se guardan otra vez con normalidad.'); if (vivo) dibujarVivo(); });
  fuente.addEventListener('vista', e => {
    const v = JSON.parse(e.data); if (!v) return ir('clases');
    vivo = v; if (caida) { caida = false; brindis('Conexión recuperada.'); }
    revisarAlertas(); dibujarVivo();
  });
  fuente.onerror = () => {
    if (!caida) { caida = true; brindis('Se perdió la conexión: ahora mismo no recibes avisos. Reintentando…', 'alerta'); pitar(); }
    if (fuente.readyState === EventSource.CLOSED) setTimeout(() => { if (pagina.nombre === 'vivo') pedir('datos').then(() => abrirVivo(id)).catch(() => {}); }, 3000);
  };
}

/* ==================== PÁGINAS ==================== */
// Solo se muestra como ayuda: nunca está dentro del formulario, así que no puede guardarse por descuido.
const EJEMPLO = `1. ¿De qué capa germinal procede el sistema nervioso?
a) Mesodermo
*b) Ectodermo
c) Endodermo
> El ectodermo dorsal forma la placa neural.
Bloom: Recordar

2. Escribe aquí la siguiente pregunta…`;
const borrar = (tipo, id) => confirmar?.borrar === id ? `<button class="peligro" data-a="borrar" data-t="${tipo}" data-id="${id}">Sí, borrar</button><button data-a="cancelar">Cancelar</button>` : `<button data-a="pedirBorrar" data-id="${id}">Borrar</button>`;
const contarCasos = a => { const n = new Set(a.casos.map((p, i) => p.caso ?? i + 1)).size, e = a.casos.length; return `${n} ${n === 1 ? 'caso' : 'casos'}${e > n ? ` (${e} etapas)` : ''}`; };
const EJEMPLO_CASO = `CASO: Escribe aquí el título
Texto con el que empieza el caso.

ETAPA 1 (8 minutos)
Información: lo que se sabe al principio.
Pregunta: ¿Qué piensan primero?
a) Una opción
*b) La correcta
c) Otra opción
> Explicación, si quieres.
Bloom: Analizar

ETAPA 2 (5 minutos)
Información: un dato nuevo que cambia el panorama.
Pregunta: ¿Qué harían ahora y por qué?`;
/* ---------- Vista previa del formulario de actividades ---------- */
let sucio = false, turnoPrevia = 0, esperaPrevia = 0;
const formActividad = () => document.querySelector('form[data-f=actividad]');
async function previsualizar() {
  const f = formActividad(), z = $('#previa'); if (!f || !z) return;
  const turno = ++turnoPrevia, r = await pedir('revisar', { rat: f.rat.value, casos: f.casos?.value || '' });
  if (turno === turnoPrevia && z.isConnected) pintar(z, previa(r, !f.casos));
}
const programarPrevia = () => { clearTimeout(esperaPrevia); esperaPrevia = setTimeout(() => previsualizar().catch(() => {}), 500); };
function previa({ rat, casos }, sinCasos) {
  const todas = [...rat.preguntas, ...casos.preguntas], errores = [...rat.errores.map(e => 'Prueba · ' + e), ...casos.errores.map(e => 'Casos · ' + e)];
  if (!todas.length && !errores.length) return '<h2>Vista previa</h2><p class="nota">Aparecerá aquí mientras escribes.</p>';
  const larga = rat.preguntas.filter(p => p.masLarga).length, niveles = [...new Set(todas.map(p => p.bloom).filter(Boolean))].map(k => `${k}: ${todas.filter(p => p.bloom === k).length}`), sinNivel = todas.filter(p => !p.bloom).length;
  const una = (p, t) => `<li><p class="cuenta">${t}${p.bloom ? ` · Bloom: ${p.bloom}` : ''}${p.minutos ? ` · ${p.minutos} min` : ''}</p>${p.info ? `<p class="info">${parrafos(p.info)}</p>` : ''}<p><strong>${parrafos(p.texto)}</strong></p>${p.imagen ? `<img class="lamina" src="${esc(p.imagen)}" alt="Imagen de la pregunta">` : ''}
    ${p.opciones.length ? `<ul class="lista-op">${p.opciones.map((o, i) => `<li class="${o.id === p.correcta ? 'bien' : ''}">${letra(i)}. ${esc(o.texto)}${o.id === p.correcta ? ' <em>✓ Correcta</em>' : ''}</li>`).join('')}</ul>` : '<p class="nota">Respuesta abierta.</p>'}${p.masLarga ? '<p class="ambar">La correcta es la opción más larga: puede dar una pista.</p>' : ''}${p.explicacion ? `<p class="explica">${parrafos(p.explicacion)}</p>` : ''}</li>`;
  return `<h2>Vista previa</h2><p><strong>${rat.preguntas.length} ${rat.preguntas.length === 1 ? 'pregunta' : 'preguntas'}${sinCasos ? '' : ` · ${contarCasos({ casos: casos.preguntas })}`} · ${errores.length ? `<span class="rojo">${errores.length} ${errores.length === 1 ? 'error' : 'errores'}</span>` : '<span class="verde">sin errores</span>'}</strong></p>
    ${errores.length ? `<ul class="banda falla lista-errores">${errores.map(e => `<li>${esc(e)}</li>`).join('')}</ul>` : ''}
    ${larga ? `<p class="ambar">En ${larga} de ${rat.preguntas.length} preguntas la correcta es la opción más larga.</p>` : ''}${niveles.length ? `<p class="nota">Niveles de Bloom. ${niveles.join(' · ')}${sinNivel ? ` · Sin nivel: ${sinNivel}` : ''}</p>` : ''}
    ${todas.length ? `<details id="previaTodo" open><summary>Ver cómo se leyó cada pregunta</summary><p class="nota">Solo tú ves esto. Los estudiantes no ven la correcta, el nivel de Bloom ni estos avisos.</p><ol class="previa">${rat.preguntas.map((p, i) => una(p, `Pregunta ${i + 1}`)).join('')}${casos.preguntas.map((p, i) => { const antes = casos.preguntas[i - 1]; return `${p.caso !== antes?.caso && (p.titulo || p.intro) ? `<li><h3>${esc(p.titulo || 'Caso ' + p.caso)}</h3><p>${parrafos(p.intro)}</p></li>` : ''}${una(p, `Caso ${p.caso}, etapa ${p.etapa}`)}`; }).join('')}</ol></details>` : ''}`;
}
window.addEventListener('beforeunload', e => { if (sucio && formActividad()) e.preventDefault(); });

const listaAbiertas = xs => xs.map(s => `<section class="hoja fila"><div><h2>${esc(s.titulo)}</h2><p>${esc(s.curso)} · ${s.pausada ? 'en pausa' : 'abierta'} en ${NOMBRE_FASE[s.fase]}</p></div><button class="principal" data-a="ir" data-n="vivo" data-id="${s.id}">Abrir panel</button></section>`).join('');
const listaViejas = (xs, titulo) => xs.length ? `<h2>${titulo}</h2>${xs.map(s => `<section class="hoja fila"><div><strong>${esc(s.titulo)}</strong><p>${esc(s.curso)} · ${fecha(s.creada)} · ${s.alumnos} estudiantes</p></div><div><button data-a="ir" data-n="vivo" data-id="${s.id}">Ver resultados</button> ${borrar('sesion', s.id)}</div></section>`).join('')}` : '';
const listaActividades = xs => xs.map(a => `<section class="hoja fila"><div><h2>${esc(a.titulo)}</h2><p>${a.borrador ? `<strong class="ambar">Borrador:</strong> aún no se puede usar${esPrueba(a) ? '' : ' en clase'}` : `${a.rat.length} ${a.rat.length === 1 ? 'pregunta' : 'preguntas'}${esPrueba(a) ? '' : ` · ${contarCasos(a)}`}${a.edicion ? ' · <strong class="ambar">tiene cambios en borrador</strong>' : ''}`}</p></div><div><button data-a="ir" data-n="actividad" data-id="${a.id}">Editar</button> <button data-a="duplicar" data-id="${a.id}">Duplicar</button> ${borrar('actividad', a.id)}</div></section>`).join('');
const opcionesCurso = () => datos.cursos.map(c => `<option value="${c.id}">${esc(c.nombre)}</option>`).join('');
const opcionesActividad = xs => xs.filter(a => !a.borrador).map(a => `<option value="${a.id}">${esc(a.titulo)}</option>`).join('');
const PAGINAS = {
  pruebas: () => {
    const ses = datos.sesiones.filter(esPrueba), propias = datos.actividades.filter(esPrueba), tbl = opcionesActividad(datos.actividades.filter(a => !esPrueba(a))), hay = opcionesActividad(propias);
    return `<div class="cab"><h1>Pruebas</h1><button class="principal" data-a="ir" data-n="actividad" data-tipo="prueba">Nueva prueba</button></div><p>Pruebas individuales fuera de TBL: sin equipos, apelaciones ni casos, con la misma vigilancia de pantalla completa.</p>${listaAbiertas(ses.filter(s => !s.cerrada))}
    <form class="hoja" data-f="prueba"><h2>Tomar una prueba</h2>
      <div class="campos"><label>Curso<select name="cursoId" required>${opcionesCurso()}</select></label>
      <label>Preguntas<select name="actividadId" required>${hay ? `<optgroup label="Tus pruebas">${hay}</optgroup>` : ''}${tbl ? `<optgroup label="Prueba de una actividad TBL">${tbl}</optgroup>` : ''}</select></label>
      <label>Minutos (0 = sin límite)<input type="number" name="minIrat" value="30" min="0" max="240"></label><label>Nota máxima<input type="number" name="notaMaxima" value="10" min="1" max="100" step="any"></label></div>
      <label class="casilla"><input type="checkbox" name="vigilarIrat" checked> Vigilar la pantalla completa</label><label class="casilla"><input type="checkbox" name="barajar" checked> Barajar preguntas y opciones (desmárcalo si usas «todas las anteriores»)</label><label class="casilla"><input type="checkbox" name="verRespuestas"> Mostrar las respuestas correctas junto con la nota</label>
      <button class="principal">Preparar prueba</button><p class="nota">Se abre la sala de espera. El tiempo empieza cuando pases a «Prueba individual».</p><p class="error" role="alert"></p></form>
    ${propias.length ? `<h2>Pruebas guardadas</h2>${listaActividades(propias)}` : ''}${listaViejas(ses.filter(s => s.cerrada), 'Pruebas anteriores')}`;
  },
  clases: () => {
    const ses = datos.sesiones.filter(s => !esPrueba(s));
    return `<h1>Clases</h1>${listaAbiertas(ses.filter(s => !s.cerrada))}
    <form class="hoja" data-f="sesion"><h2>Iniciar una clase</h2>
      <div class="campos"><label>Curso<select name="cursoId" id="fc" required>${opcionesCurso()}</select></label>
      <label>Actividad<select name="actividadId" id="fa" required>${opcionesActividad(datos.actividades.filter(a => !esPrueba(a)))}</select></label></div>
      <fieldset><legend>Minutos por fase (0 = sin límite)</legend><div class="campos"><label>Individual<input type="number" name="minIrat" value="15" min="0" max="240"></label><label>En equipo<input type="number" name="minTrat" value="20" min="0" max="240"></label><label>Cada etapa de casos<input type="number" name="minApp" value="10" min="0" max="240"></label><label>Apelaciones<input type="number" name="minApelaciones" value="10" min="0" max="240"></label><label>Aclaración<input type="number" name="minAclaracion" value="10" min="0" max="240"></label><label>Discusión<input type="number" name="minDiscusion" value="10" min="0" max="240"></label></div></fieldset>
      <fieldset><legend>Peso en la nota</legend><div class="campos"><label>Individual<input type="number" name="pesoIrat" value="4" min="0" max="100" step="any"></label><label>En equipo<input type="number" name="pesoTrat" value="2" min="0" max="100" step="any"></label><label>Casos<input type="number" name="pesoApp" value="4" min="0" max="100" step="any"></label><label id="cajaPares" hidden>Pares<input type="number" name="pesoPares" value="1" min="0" max="100" step="any"></label></div><label class="casilla"><input type="checkbox" name="pares"> Evaluación de pares en la plataforma</label><p class="nota" id="maxima"></p></fieldset>
      <fieldset><legend>Seguridad</legend><label class="casilla"><input type="checkbox" name="vigilarIrat" checked> Vigilar la prueba individual</label><label class="casilla"><input type="checkbox" name="vigilarTrat" checked> Vigilar la prueba en equipo</label><label class="casilla"><input type="checkbox" name="barajar" checked> Barajar preguntas y opciones (desmárcalo si usas «todas las anteriores»)</label></fieldset>
      <button class="principal">Iniciar clase</button><p class="error" role="alert"></p></form>
    ${listaViejas(ses.filter(s => s.cerrada), 'Clases anteriores')}`;
  },
  actividades: () => `<div class="cab"><h1>Actividades</h1><button class="principal" data-a="ir" data-n="actividad">Nueva actividad</button></div>${listaActividades(datos.actividades.filter(a => !esPrueba(a))) || '<p class="vacio">Crea tu primera actividad para poder iniciar una clase.</p>'}`,
  actividad: ({ id, tipo }) => {
    const act = datos.actividades.find(x => x.id === id), a = act?.edicion || act || { titulo: '', enlace: '', indicaciones: '', ratTexto: '', casosTexto: '' }, prueba = esPrueba(act || { tipo }), cosa = prueba ? 'prueba' : 'actividad';
    return `<h1>${id ? 'Editar' : 'Nueva'} ${cosa}</h1>${act?.edicion && !act.borrador ? `<p class="banda activa"><span><strong>Estás viendo tu borrador.</strong> Se sigue usando la última versión guardada hasta que pulses «Guardar ${cosa}».</span><button data-a="descartar" data-id="${id}">Descartar borrador</button></p>` : ''}
    <form class="hoja" data-f="actividad"><input type="hidden" name="id" value="${id || ''}">${prueba ? '<input type="hidden" name="tipo" value="prueba">' : ''}
      <label>Título<input type="text" name="titulo" value="${esc(a.titulo)}" maxlength="150" required></label>
      <label>Indicaciones para los estudiantes<textarea name="indicaciones" rows="2">${esc(a.indicaciones)}</textarea></label>
      ${prueba ? '' : `<label>Enlace al material de preparación (opcional)<input type="text" name="enlace" value="${esc(a.enlace)}" placeholder="https://…"></label>`}
      <details class="nota" ${id ? '' : 'open'}><summary>Cómo escribir las preguntas</summary><p>Puedes pegarlas desde Word. Numera cada pregunta, pon las opciones con a) b) c) y marca la correcta con <strong>*</strong>. Son opcionales la explicación con <strong>&gt;</strong>, <strong>imagen: https://…</strong> y el nivel de <strong>Bloom:</strong> Recordar, Comprender, Aplicar, Analizar, Evaluar o Crear, que solo ves tú. Esto es solo un ejemplo: no se guarda.</p><pre>${esc(EJEMPLO)}</pre></details>
      <label>Preguntas de la prueba${prueba ? '' : ' (individual y en equipo)'}<textarea name="rat" class="codigo" rows="16" required>${esc(a.ratTexto)}</textarea></label>
      ${prueba ? '' : `<details class="nota"><summary>Cómo escribir un caso por etapas</summary><p>Los minutos, la información, el asterisco, la explicación y el nivel de Bloom son opcionales. Una etapa sin opciones es de respuesta abierta. Esto es solo un ejemplo: no se guarda.</p><pre>${esc(EJEMPLO_CASO)}</pre><p>También puedes escribir preguntas numeradas, como en la prueba: cada una será un caso de una sola etapa.</p></details>
      <label>Casos de aplicación (opcional)<textarea name="casos" class="codigo" rows="10">${esc(a.casosTexto)}</textarea></label>`}
      <div id="previa" aria-live="polite"></div>
      <button class="principal">Guardar ${cosa}</button> <button type="button" data-a="borrador">Guardar como borrador</button> <button type="button" data-a="ir" data-n="${prueba ? 'pruebas' : 'actividades'}">Cancelar</button><p class="error" role="alert"></p><p class="nota">${prueba ? 'Un borrador puede tener errores y no se puede tomar. Los cambios valen para las próximas veces; una prueba ya iniciada conserva sus preguntas.' : 'Un borrador puede tener errores y no se usa en clase. Los cambios valen para las próximas clases; las ya iniciadas conservan sus preguntas.'}</p></form>`;
  },
  cursos: () => `<div class="cab"><h1>Cursos</h1><button class="principal" data-a="ir" data-n="curso">Nuevo curso</button></div>${datos.cursos.map(c => `<section class="hoja fila"><div><h2>${esc(c.nombre)}</h2><p>${c.alumnos.length} estudiantes · ${new Set(c.alumnos.map(a => a.equipo)).size} equipos</p></div><div><button data-a="ir" data-n="codigos" data-id="${c.id}">Ver códigos</button> <button data-a="ir" data-n="curso" data-id="${c.id}">Editar</button> ${borrar('curso', c.id)}</div></section>`).join('') || '<p class="vacio">Crea un curso y pega tu lista de estudiantes.</p>'}
    <section class="hoja"><h2>Copia de seguridad</h2><p>${datos.guardado.error ? `<strong class="rojo">${esc(datos.guardado.error)}</strong> ` : ''}${datos.guardado.tipo === 'nube' ? '<strong>Base de datos conectada:</strong> todo se guarda solo.' : '<strong>Sin base de datos:</strong> los datos están en el disco del servidor. Algunos servicios gratuitos lo borran al reiniciarse.'}</p><p>Guarda cursos, actividades y resultados en un archivo. Contiene datos de tus estudiantes: guárdalo en un lugar privado.</p><a class="boton" href="/api/docente/respaldo">Descargar copia</a> <label class="boton">Restaurar copia<input type="file" id="archivo" accept=".json" hidden></label>${confirmar?.restaurar ? '<p>La copia reemplaza <strong>todo</strong> lo que hay ahora. <button class="peligro" data-a="restaurar">Sí, reemplazar</button> <button data-a="cancelar">Cancelar</button></p>' : ''}</section>`,
  curso: ({ id }) => {
    const c = datos.cursos.find(x => x.id === id);
    return `<h1>${c ? 'Editar curso' : 'Nuevo curso'}</h1><form class="hoja" data-f="curso"><input type="hidden" name="id" value="${id || ''}">
      <label>Nombre del curso<input type="text" name="nombre" value="${esc(c?.nombre)}" maxlength="100" required></label>
      <label>Estudiantes, uno por línea: nombre; equipo<textarea name="lista" class="codigo" rows="14" placeholder="Ana Pérez; Equipo 1&#10;Luis Gómez; Equipo 1&#10;Marta Ruiz" required>${esc(c?.alumnos.map(a => `${a.nombre}; ${a.equipo}`).join('\n'))}</textarea></label>
      <p class="nota">También puedes pegar dos columnas de Excel. A quien no tenga equipo se le asigna uno al azar.</p>
      <label class="corto">Personas por equipo al azar<input type="number" name="tamano" value="5" min="2" max="12"></label>
      <button class="principal">Guardar curso</button> <button type="button" data-a="ir" data-n="cursos">Cancelar</button><p class="error" role="alert"></p></form>`;
  },
  codigos: ({ id }) => {
    const c = datos.cursos.find(x => x.id === id);
    return `<div class="cab noimp"><h1>Códigos de ${esc(c.nombre)}</h1><button data-a="imprimir">Imprimir</button></div><p class="noimp">Cada código es personal y sirve todo el curso. Entrégalo en privado: quien lo tenga puede entrar con ese nombre. Los estudiantes entran en <strong>${esc(location.origin)}</strong>.</p><div class="recortes">${c.alumnos.map(a => `<div><strong>${esc(a.nombre)}</strong><small>${esc(a.equipo)}</small><b>${a.codigo}</b><small>${esc(location.host)}</small></div>`).join('')}</div>`;
  }
};
function dibujar() {
  const base = { actividad: 'actividades', curso: 'cursos', codigos: 'cursos', vivo: 'clases' }[pagina.nombre] || pagina.nombre;
  const dePrueba = pagina.nombre === 'vivo' ? esPrueba(vivo || datos.sesiones.find(x => x.id === pagina.id)) : pagina.nombre === 'actividad' && esPrueba(datos.actividades.find(x => x.id === pagina.id) || pagina);
  barra.hidden = false;
  pintar(barra, `<strong>Clase TBL</strong><nav>${[['clases', 'Clases'], ['actividades', 'Actividades'], ['pruebas', 'Pruebas'], ['cursos', 'Cursos']].map(([k, t]) => `<button data-a="ir" data-n="${k}" ${k === (dePrueba ? 'pruebas' : base) ? 'aria-current="page"' : ''}>${t}</button>`).join('')}</nav><button data-a="salir">Salir</button>`);
  if (pagina.nombre === 'vivo') { if (vivo) dibujarVivo(); } else pintar(app, PAGINAS[pagina.nombre](pagina));
  calcularMaxima();
}
async function ir(nombre, id, tipo) {
  if (sucio && formActividad() && !window.confirm('Hay cambios sin guardar en esta actividad. ¿Salir y perderlos?')) return;
  sucio = false;
  if (nombre !== 'vivo') { fuente?.close(); fuente = null; vivo = null; }
  confirmar = null; datos = await pedir('datos');
  pagina = { nombre, id, tipo }; app._html = null; dibujar(); scrollTo(0, 0);
  if (nombre === 'actividad') previsualizar().catch(() => {});
  if (nombre === 'vivo') { pestana = 'vigilancia'; verClave = false; abrirVivo(id); }
}
function entrada() {
  fuente?.close(); fuente = null; barra.hidden = true; app._html = null;
  pintar(app, '<form class="hoja entrada" data-f="entrar"><h1>Panel del docente</h1><label>Contraseña<input type="password" name="clave" autocomplete="current-password" required></label><button class="principal">Entrar</button><p class="error" role="alert"></p></form>');
}

/* ==================== ACCIONES ==================== */
const enSesion = (ruta, d) => pedir('sesion/' + ruta, { id: vivo.id, ...d });
let copia = null;
const ACCIONES = {
  ir: d => ir(d.n, d.id, d.tipo), salir: () => pedir('salir', {}).then(entrada), imprimir: () => print(),
  pestana: d => { pestana = d.v; dibujar(); }, abrir: d => { abierto = abierto === d.id ? null : d.id; dibujar(); },
  pedirFase: d => { confirmar = { fase: d.f }; dibujar(); }, pedirCierre: () => { confirmar = { cerrar: true }; dibujar(); },
  pedirBorrar: d => { confirmar = { borrar: d.id }; dibujar(); }, cancelar: () => { confirmar = null; dibujar(); },
  fase: d => { confirmar = null; if (d.f === 'aclaracion') { pestana = 'preguntas'; porFalladas = true; } if (d.f === 'aplicacion' && vivo.reglas >= 3) pestana = 'casos'; return enSesion('fase', { fase: d.f }); },
  // Mostrar no tiene vuelta atrás: si falta algún equipo, se confirma. Abrir solo se confirma si cierra otra etapa.
  pedirMostrar: d => { if (!vivo.casos.find(p => p.id === d.id).sinEnviar.length) return ACCIONES.mostrarEtapa(d); confirmar = { etapa: d.id, mostrar: true }; dibujar(); scrollTo(0, 0); },
  pedirAbrir: d => { if (!etapaViva(vivo)) return ACCIONES.abrirEtapa(d); confirmar = { etapa: d.id }; dibujar(); scrollTo(0, 0); },
  mostrarEtapa: d => { confirmar = null; return enSesion('etapa', { etapa: d.id, accion: 'mostrar' }); },
  abrirEtapa: d => { confirmar = null; return enSesion('etapa', { etapa: d.id, accion: 'abrir' }); },
  justificacion: d => enSesion('justificacion', { equipo: d.e, etapa: d.p, valida: !!d.v }), cerrar: () => { confirmar = null; return enSesion('cerrar'); },
  pedirPausa: () => { confirmar = { pausar: true }; dibujar(); }, pausar: () => { confirmar = null; return enSesion('pausar'); }, reanudar: d => { confirmar = null; if (d.f === 'aplicacion' && vivo.reglas >= 3) pestana = 'casos'; return enSesion('reanudar', { fase: d.f }); },
  pedirReanudar: d => { if (!avisosAntes(vivo, d.f).length) return ACCIONES.reanudar(d); confirmar = { reanudar: d.f }; dibujar(); },
  orden: () => { porFalladas = !porFalladas; dibujar(); },
  portavoz: d => enSesion('portavoz', { alumno: d.id }),
  puntajePares: d => enSesion('pares', { alumno: d.id, puntos: Number(d.v) }),
  asistencia: d => enSesion('asistencia', { alumno: d.id, fase: d.f, presente: !!d.v }),
  clave: () => { verClave = !verClave; dibujar(); }, liberar: d => enSesion('liberar', { pregunta: d.id, mostrar: !!d.v }),
  tiempo: d => enSesion('tiempo', { segundos: Number(d.s) }), alumno: d => enSesion('alumno', { alumno: d.id, accion: d.v }),
  apelacion: d => enSesion('apelacion', { apelacion: d.id, aceptar: !!d.v }),
  sonido: () => { sonido = !sonido; localStorage.setItem('sonido', sonido ? 'si' : 'no'); pitar(); dibujar(); },
  duplicar: d => pedir('actividad/duplicar', { id: d.id }).then(() => { brindis('Copia creada.'); return ir(pagina.nombre); }),
  descartar: d => { if (!window.confirm('¿Descartar el borrador y volver a la última versión guardada?')) return; sucio = false; return pedir('actividad/descartar', { id: d.id }).then(() => ir('actividad', d.id)); },
  borrador: async () => {
    const f = formActividad(), r = await pedir('actividad', { ...Object.fromEntries(new FormData(f)), borrador: true });
    f.elements.id.value = pagina.id = r.id; sucio = false; brindis('Borrador guardado. Puedes seguir escribiendo o salir.');
  },
  borrar: d => pedir(d.t + '/borrar', { id: d.id }).then(() => ir(pagina.nombre)),
  restaurar: () => pedir('restaurar', copia).then(() => { copia = null; brindis('Copia restaurada.'); return ir('cursos'); })
};
document.addEventListener('click', e => {
  const b = e.target.closest('[data-a]');
  if (b && !b.disabled) Promise.resolve(ACCIONES[b.dataset.a](b.dataset)).catch(x => brindis(x.message, 'alerta'));
});
// La nota máxima no se escribe: es la suma de los pesos que de verdad se califican.
function calcularMaxima() {
  const z = $('#maxima'); if (!z) return;
  const f = z.closest('form'), a = datos.actividades.find(x => x.id === f.actividadId.value), casos = !!a?.casos.length;
  $('#cajaPares').hidden = !f.pares.checked;
  const total = [f.pesoIrat, f.pesoTrat, ...(casos ? [f.pesoApp] : []), ...(f.pares.checked ? [f.pesoPares] : [])].reduce((t, x) => t + (Number(x.value) || 0), 0);
  z.textContent = `Nota en la plataforma: ${dec(total)}.${casos ? '' : ' Esta actividad no tiene casos, así que su peso no cuenta; puedes repartirlo entre las otras dos.'}`;
}
document.addEventListener('input', e => {
  if (e.target.form?.dataset.f === 'actividad') { sucio = true; programarPrevia(); }
  // Al activar o quitar los pares, los casos ceden o recuperan 1 punto; un peso cambiado a mano se respeta.
  if (e.target.name === 'pares') { const c = e.target.form.pesoApp, si = e.target.checked; if (c.value === (si ? '4' : '3')) c.value = si ? '3' : '4'; }
  calcularMaxima();
});
document.addEventListener('change', async e => {
  if (e.target.id !== 'archivo') return;
  try { copia = JSON.parse(await e.target.files[0].text()); confirmar = { restaurar: true }; dibujar(); } catch { brindis('Ese archivo no se puede leer como copia de seguridad.', 'alerta'); }
});
const ENVIOS = {
  entrar: d => api('/api/docente/entrar', d).then(() => ir('clases')),
  sesion: d => pedir('sesion/crear', { cursoId: d.cursoId, actividadId: d.actividadId, config: { ...d, vigilarIrat: !!d.vigilarIrat, vigilarTrat: !!d.vigilarTrat, barajar: !!d.barajar, pares: !!d.pares } }).then(r => ir('vivo', r.id)),
  prueba: d => pedir('sesion/crear', { tipo: 'prueba', cursoId: d.cursoId, actividadId: d.actividadId, config: { ...d, vigilarIrat: !!d.vigilarIrat, barajar: !!d.barajar, verRespuestas: !!d.verRespuestas } }).then(r => ir('vivo', r.id)),
  actividad: d => pedir('actividad', d).then(() => { sucio = false; brindis(d.tipo ? 'Prueba guardada.' : 'Actividad guardada.'); return ir(d.tipo ? 'pruebas' : 'actividades'); }),
  curso: d => pedir('curso', d).then(r => { brindis('Curso guardado.'); return ir('codigos', r.id); })
};
document.addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, b = f.querySelector('button.principal'), err = f.querySelector('.error');
  b.disabled = true; err.textContent = '';
  try { await ENVIOS[f.dataset.f](Object.fromEntries(new FormData(f))); } catch (x) { err.textContent = x.message; } finally { b.disabled = false; }
});
setInterval(() => { if (vivo && !vivo.cerrada) pedir('latido', {}).catch(() => {}); }, 60000);
ir('clases').catch(e => { if (!e.entrar) pintar(app, `<p class="centro">${esc(e.message)}</p>`); });
