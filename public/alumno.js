import { $, esc, parrafos, api, pintar, brindis, fijarReloj, alMarcar, CON_RELOJ, NOMBRE_FASE } from './comun.js';

const app = $('#app'), barra = $('#barra'), cortina = $('#cortina');
let vista = null, actual = 0, eraPortavoz = false, faseVista = '', fuente = null, confirmar = null;

/* ==================== VIGILANCIA ====================
   El navegador no permite retener a nadie en la página: lo que hacemos es
   detectar la salida al instante, tapar las preguntas y avisar al servidor,
   que deja de enviarlas hasta que el estudiante regresa. */
let dentro = false;      // este navegador está en la prueba con el foco puesto
let entrando = false;    // el cambio a pantalla completa provoca parpadeos de foco
let ultimaPantalla = '';
const raiz = document.documentElement;
const pedirPantalla = raiz.requestFullscreen || raiz.webkitRequestFullscreen;
const enPantalla = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
const activa = () => !!vista?.vigilancia?.activa;

// Los avisos se envían en orden y se reintentan: si se corta la red, llegan al volver.
const cola = []; let enviando = false;
function avisar(ruta, datos = {}) { cola.push({ ruta, datos, t: performance.now() }); vaciar(); }
async function vaciar() {
  if (enviando) return; enviando = true;
  while (cola.length) {
    const { ruta, datos, t } = cola[0];
    try { await api('/api/alumno/' + ruta, { ...datos, hace: performance.now() - t }); cola.shift(); red(true); }
    catch (e) { if (e.red) { red(false); await new Promise(r => setTimeout(r, 2000)); continue; } cola.shift(); if (e.entrar) { cola.length = 0; pedirCodigo(); } }
  }
  enviando = false;
}

function salio(motivo) {
  if (!activa() || !dentro || entrando) return;
  dentro = false;
  avisar('salida', { motivo });
  dibujarCortina();
}
async function entrar() {
  entrando = true;
  let sinPantalla = !pedirPantalla;
  if (pedirPantalla && !enPantalla()) {
    try { await pedirPantalla.call(raiz, { navigationUI: 'hide' }); }
    catch { entrando = false; brindis('Tu navegador no permitió la pantalla completa. Toca el botón otra vez.', 'alerta'); return; }
  }
  // En Chrome y Edge (con https) esto captura Esc y Alt+Tab; en otros simplemente no existe.
  try { await navigator.keyboard?.lock?.(); } catch { /* no disponible */ }
  await new Promise(r => setTimeout(r, 600));
  entrando = false;
  if (document.hidden || !document.hasFocus() || (!sinPantalla && !enPantalla())) { dibujarCortina(); return; }
  dentro = true;
  avisar('ingreso', { sinPantalla, monitores: !!window.screen.isExtended });
  dibujarCortina();
}
document.addEventListener('visibilitychange', () => { if (document.hidden) salio('pestana'); else volver(); });
window.addEventListener('blur', () => setTimeout(() => { if (!document.hasFocus()) salio('ventana'); }, 120));
window.addEventListener('focus', () => volver());
window.addEventListener('pagehide', () => salio('recarga'));
for (const e of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(e, () => { if (!enPantalla() && pedirPantalla) salio('pantalla'); });
// Si solo perdió el foco un instante y sigue en pantalla completa, continúa sin tener que pulsar nada.
function volver() { if (activa() && !dentro && !entrando && enPantalla() && !document.hidden && document.hasFocus() && ultimaPantalla === 'fuera') entrar(); }

const intento = (e, motivo) => { if (!activa()) return; e.preventDefault(); if (dentro) avisar('intento', { motivo }); };
document.addEventListener('copy', e => intento(e, 'copiar'));
document.addEventListener('cut', e => intento(e, 'copiar'));
document.addEventListener('paste', e => intento(e, 'pegar'));
document.addEventListener('contextmenu', e => intento(e, 'menu'));
document.addEventListener('dragstart', e => { if (activa()) e.preventDefault(); });
window.addEventListener('beforeprint', e => intento(e, 'imprimir'));
document.addEventListener('keydown', e => {
  const k = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
  if (k === 'f12' || (ctrl && ['p', 's', 'u', 'f'].includes(k)) || (ctrl && e.shiftKey && ['i', 'j', 'c'].includes(k))) intento(e, 'atajo');
});
document.addEventListener('keyup', e => { if (e.key === 'PrintScreen') intento(e, 'captura'); });

function dibujarCortina() {
  const v = vista?.vigilancia;
  let tipo = '';
  if (activa()) {
    if (v.bloqueado) tipo = 'bloqueado';
    else if (!dentro) tipo = v.dentro || v.fuera || v.salidas || ultimaPantalla === 'fuera' ? 'fuera' : 'inicio';
  }
  ultimaPantalla = tipo;
  app.inert = barra.inert = !!tipo;
  cortina.hidden = !tipo;
  if (!tipo) { cortina._html = null; return; }
  pintar(cortina, `<div class="hoja">${{
    inicio: `<h1 id="cortinaTitulo">${esc(NOMBRE_FASE[vista.fase])}</h1>
      <p>Esta prueba se hace en pantalla completa. Mientras dure:</p>
      <ul><li>No cambies de pestaña, ventana ni aplicación.</li><li>Cierra o silencia las notificaciones.</li><li>Si sales, tu docente recibe un aviso con tu nombre y el tiempo que estuviste fuera.</li>${vista.fase === 'irat' ? '<li>Si sales varias veces, la prueba se bloquea.</li>' : ''}</ul>
      <button class="principal" data-a="entrar">Entrar en pantalla completa</button>`,
    fuera: `<h1 id="cortinaTitulo">Saliste de la prueba</h1>
      <p>Tu docente ya recibió el aviso. El tiempo sigue corriendo: vuelve para continuar donde ibas.</p>
      <button class="principal" data-a="entrar">Volver a la prueba</button>`,
    bloqueado: `<h1 id="cortinaTitulo">Prueba bloqueada</h1>
      <p>Saliste de la pantalla más de lo permitido. Levanta la mano y habla con tu docente para que la desbloquee. Tus respuestas están guardadas.</p>
      ${dentro ? '' : '<button class="principal" data-a="entrar">Volver a pantalla completa</button>'}`
  }[tipo]}</div>`);
  cortina.querySelector('button')?.focus();
}

/* ==================== ENVÍOS Y CONEXIÓN ====================
   Lo que se responde sale en orden y se reintenta hasta que llega. Se guarda además en este
   navegador, por si la persona recarga antes de recuperar la conexión. */
const REINTENTA = new Set(['irat', 'marcar', 'entregar', 'trat', 'elegir', 'caso', 'par', 'apelar']);
const pendientes = []; let corriendo = false, sinRed = false;
const enCola = (ruta, id = '') => pendientes.some(x => x.clave === ruta + ':' + id);
function red(ok) { if (sinRed === !ok) return; sinRed = !ok; pintarEstado(); }
function pintarEstado() {
  const z = $('#estado'); if (!z) return;
  const borrador = [...app.querySelectorAll('textarea')].some(t => t.value.trim() !== t.defaultValue.trim());
  const [clase, texto] = sinRed ? ['mal', '⚠ Sin conexión, reintentando'] : pendientes.length ? ['', '… Guardando'] : borrador ? ['', '✎ Texto sin enviar'] : ['bien', '✓ Guardado'];
  if (z.textContent !== texto) { z.textContent = texto; z.className = clase; }
}
document.addEventListener('input', pintarEstado);
window.addEventListener('offline', () => red(false));
window.addEventListener('online', () => latir());
const LLAVE = 'tbl_pendientes';
function guardarCola() {
  try {
    if (!pendientes.length) localStorage.removeItem(LLAVE);
    else if (vista?.yo) localStorage.setItem(LLAVE, JSON.stringify({ sesion: vista.sesion, yo: vista.yo.id, lista: pendientes.map(({ ruta, datos, clave }) => ({ ruta, datos, clave })) }));
  } catch { /* navegación privada: se sigue reintentando mientras la página esté abierta */ }
}
function recuperarCola() {
  try {
    const g = JSON.parse(localStorage.getItem(LLAVE)); localStorage.removeItem(LLAVE);
    if (g && g.sesion === vista.sesion && g.yo === vista.yo?.id) { pendientes.unshift(...g.lista.map(x => ({ ...x, fin: [] }))); correr(); }
  } catch { /* nada que recuperar */ }
}
// Mientras algo no llega, la pantalla muestra lo que la persona marcó y no lo último que supo el servidor.
function superponer() {
  for (const { ruta, datos: d } of pendientes) {
    if (ruta === 'irat' && vista.respuestas) vista.respuestas = { ...vista.respuestas, [d.pregunta]: d.opcion };
    if (ruta === 'marcar' && vista.revisar) vista.revisar = { ...vista.revisar, [d.pregunta]: d.revisar };
    if (ruta === 'entregar' && vista.respuestas) vista.entregado ||= 'pendiente';
    if (ruta === 'elegir') { const e = vista.etapas?.find(x => x.id === d.pregunta); if (e) e.elegi = d.opcion; }
  }
}
function mandar(ruta, datos = {}) {
  if (!REINTENTA.has(ruta)) return api('/api/alumno/' + ruta, datos).then(r => { red(true); return r; }, e => { if (e.entrar) pedirCodigo(); else { if (e.red) red(false); brindis(e.message, 'alerta'); } throw e; });
  return new Promise((ok, mal) => {
    const clave = ruta + ':' + (datos.pregunta || datos.companero || ''), x = { ruta, datos, clave, fin: [{ ok, mal }] };
    if (ruta === 'trat' && enCola('trat', datos.pregunta)) return ok(); // un intento cada vez
    const i = pendientes.findIndex(y => y.clave === clave && !y.enviando);
    if (i >= 0) x.fin.push(...pendientes.splice(i, 1)[0].fin); // la última elección sustituye a la que no salió
    pendientes.push(x); guardarCola(); superponer(); dibujar(); correr();
  });
}
async function correr() {
  if (corriendo) return; corriendo = true;
  while (pendientes.length) {
    const x = pendientes[0]; x.enviando = true;
    try { await api('/api/alumno/' + x.ruta, x.datos); red(true); pendientes.shift(); x.fin.forEach(f => f.ok()); }
    catch (e) {
      if (e.red || e.estado >= 500) { red(false); x.enviando = false; await new Promise(r => setTimeout(r, 2000)); continue; }
      pendientes.shift(); x.fin.forEach(f => f.mal(e));
      if (e.entrar) { pendientes.length = 0; pedirCodigo(); } else brindis(e.message, 'alerta');
    }
    guardarCola(); if (vista) dibujar();
  }
  corriendo = false; pintarEstado();
}
const latir = () => api('/api/alumno/latido', {}).then(() => red(true), e => { if (e.entrar) pedirCodigo(); else red(false); });
alMarcar(u => {
  if (!vista || !['irat', 'trat', 'aplicacion', 'apelaciones'].includes(vista.fase)) return;
  if (u) return brindis(u === 300 ? 'Quedan 5 minutos.' : 'Queda 1 minuto.', 'alerta');
  brindis(vista.fase === 'irat' && !vista.entregado ? 'Se acabó el tiempo. Tu prueba se entrega sola.' : 'Se acabó el tiempo.', 'alerta');
  // El portavoz que ya había escrito la respuesta no la pierde por no pulsar el botón.
  const p = vista.etapas?.find(e => e.estado === 'abierta'), t = p && vista.portavoz?.soyYo && $('#ca-' + p.id);
  if (!t || !t.value.trim()) return;
  const letraSel = letraEquipo[p.id] ?? p.respuesta?.oid;
  if ((!p.opciones.length || letraSel) && (t.value.trim() !== p.respuesta?.texto || letraSel !== p.respuesta?.oid)) ACCIONES.enviarCaso({ p: p.id }).catch(() => {});
});

/* ==================== PANTALLAS ==================== */
const letra = i => String.fromCharCode(65 + i);
const imagen = p => p.imagen ? `<img class="lamina" src="${esc(p.imagen)}" alt="Imagen de la pregunta">` : '';
// El estado se lee por el signo y el borde, no solo por el color.
const navegador = (ps, hecha, fijo, revisar = {}) => `<nav class="numeros" aria-label="Preguntas">${ps.map((p, i) => { const h = hecha(p), r = revisar[p.id]; return `<button data-a="ir" data-i="${i}" class="${h ? 'hecha' : ''}" ${i === actual ? 'aria-current="true"' : ''} ${fijo ? 'disabled' : ''} aria-label="Pregunta ${i + 1}, ${h ? 'respondida' : 'sin responder'}${r ? ', para revisar' : ''}">${i + 1}<i>${h ? '✓' : ''}${r ? '⚑' : ''}</i></button>`; }).join('')}</nav>`;
// Línea pequeña con el nombre: una foto de la pregunta delata de quién era la pantalla.
const firma = () => `<p class="firma" aria-hidden="true">${esc(vista.yo.nombre)} · ${esc(vista.yo.equipo)}</p>`;
const pasos = n => `<div class="pasos"><button data-a="ir" data-i="${actual - 1}" ${actual ? '' : 'disabled'}>Anterior</button><button data-a="ir" data-i="${actual + 1}" ${actual < n - 1 ? '' : 'disabled'}>Siguiente</button></div>`;

function bandaPortavoz() {
  const p = vista.portavoz, tomar = '<button class="principal" data-a="portavoz" data-v="tomar">Ser portavoz</button>';
  if (p?.soyYo) return `<div class="banda activa"><span><strong>Eres portavoz.</strong> ${vista.fase === 'trat' ? 'Marca lo que acuerde tu equipo: todos ven la pregunta que tienes abierta.' : 'Envía lo que acuerde tu equipo.'}</span><button data-a="portavoz" data-v="soltar">Ceder el turno</button></div>`;
  if (!p) return `<div class="banda"><span>Tu equipo no tiene portavoz. Una sola persona marca las respuestas.</span>${tomar}</div>`;
  if (p.relevable) return `<div class="banda"><span><strong>${esc(p.nombre)}</strong> no está disponible. Alguien puede continuar donde quedaron.</span>${tomar}</div>`;
  if (!p.enLinea) return `<div class="banda"><span><strong>${esc(p.nombre)}</strong> perdió la conexión. Si no vuelve en 20 segundos, otra persona podrá tomar el turno.</span></div>`;
  return `<div class="banda"><span><strong>${esc(p.nombre)}</strong> es portavoz${vista.fase === 'trat' ? '. Tu pantalla sigue la pregunta que tiene abierta' : ' y envía por el equipo'}.</span></div>`;
}

/* ---------- Casos por etapas ---------- */
const letraEquipo = {}; // lo que el portavoz tiene marcado y aún no envía
const votosCaso = (p, o) => p.equipos.filter(e => e.oid === (o?.id ?? null)).map(e => `<p class="voto"><strong>${esc(e.equipo)}</strong>${e.texto ? ': ' + parrafos(e.texto) : ''}</p>`).join('');
const respuestasEquipos = p => (p.opciones.length
  ? p.opciones.map((o, j) => `<div class="revela ${o.id === p.correcta ? 'bien' : ''}"><p><b>${letra(j)}</b> ${esc(o.texto)}${o.id === p.correcta ? ' <em>Correcta</em>' : ''}${o.id === p.elegi ? ' <em class="tuya">Tu elección</em>' : ''}</p>${votosCaso(p, o)}</div>`).join('')
  : votosCaso(p) || '<p class="nota">Ningún equipo respondió.</p>') + (p.explicacion ? `<p class="explica">${parrafos(p.explicacion)}</p>` : '');
const enunciadoCaso = (p, h = 'h2') => `${p.info ? `<p class="info">${parrafos(p.info)}</p>` : ''}${imagen(p)}<${h} class="enunciado">${parrafos(p.texto)}</${h}>`;
const inicioCaso = p => p.titulo || p.intro ? `<section class="hoja inicio"><h1>${esc(p.titulo || 'Caso')}</h1>${p.intro ? `<p>${parrafos(p.intro)}</p>` : ''}</section>` : '';
const respuestaPropia = p => { const r = p.respuesta, i = p.opciones.findIndex(o => o.id === r?.oid); return r ? `<p class="voto">${i < 0 ? '' : `<strong>${letra(i)}. ${esc(p.opciones[i].texto)}</strong><br>`}${parrafos(r.texto)}</p>` : '<p class="nota">Tu equipo no envió respuesta.</p>'; };
function etapaActual(p) {
  const yo = vista.portavoz?.soyYo, abierta = !p.opciones.length, i = p.opciones.findIndex(o => o.id === p.elegi);
  if (p.estado === 'mostrada') return `<section class="hoja"><p class="cuenta">${esc(p.rotulo)} · respuestas de todos los equipos</p>${enunciadoCaso(p)}${respuestasEquipos(p)}</section>`;
  if (p.estado === 'cerrada') return `<section class="hoja"><p class="cuenta">${esc(p.rotulo)} · cerrada</p>${enunciadoCaso(p)}<h3>Respuesta de tu equipo</h3>${respuestaPropia(p)}</section>`;
  const individual = abierta ? '' : `<h3>1. Tu elección</h3><p class="nota">Piénsalo por tu cuenta. No suma puntos y tus compañeros no la ven.</p>${firma()}
    <div class="opciones">${p.opciones.map((o, j) => `<button data-a="elegir" data-p="${p.id}" data-o="${o.id}" aria-pressed="${p.elegi === o.id}" ${(p.elegi && p.respuesta) || vista.vencido ? 'disabled' : ''}><b>${letra(j)}</b><span>${esc(o.texto)}</span></button>`).join('')}</div>`;
  const titulo = `<h3>${abierta ? 'Respuesta del equipo' : '2. Respuesta del equipo'}</h3>`;
  let equipo;
  if (vista.vencido) equipo = `<p class="aviso">Se acabó el tiempo.</p>${p.respuesta || abierta || p.elegi ? respuestaPropia(p) : ''}`;
  else if (!abierta && !p.elegi) equipo = '<p class="nota">Se abre cuando marques tu elección.</p>';
  else {
    const sel = letraEquipo[p.id] ?? p.respuesta?.oid;
    equipo = `${p.respuesta ? '<div class="banda lista" role="status"><span><strong>Respuesta enviada.</strong> Pueden cambiarla hasta que su docente muestre las respuestas o se acabe el tiempo.</span></div>' : ''}${bandaPortavoz()}
      ${p.faltan?.length && !p.respuesta ? `<p class="nota">${p.faltan.length === 1 ? 'Falta' : 'Faltan'} por elegir: ${p.faltan.map(esc).join(', ')}.</p>` : ''}
      ${yo ? `${abierta ? '' : `<div class="letras" role="group" aria-label="Letra que envía el equipo">${p.opciones.map((o, j) => `<button data-a="letra" data-p="${p.id}" data-o="${o.id}" aria-pressed="${sel === o.id}">${letra(j)}</button>`).join('')}</div>`}
      <label for="ca-${p.id}">${abierta ? 'Respuesta' : '¿Por qué? (obligatorio)'}</label><textarea id="ca-${p.id}" data-conservar rows="4" maxlength="2000">${esc(p.respuesta?.texto)}</textarea><button class="principal" data-a="enviarCaso" data-p="${p.id}">${p.respuesta ? 'Enviar el cambio' : 'Enviar respuesta del equipo'}</button>`
      : p.respuesta ? respuestaPropia(p) : `<p class="nota">${i < 0 ? '' : `Elegiste ${letra(i)}. `}Discútanlo: la respuesta aparecerá aquí cuando se envíe.</p>`}`;
  }
  return `<section class="hoja"><p class="cuenta">${esc(p.rotulo)}</p>${enunciadoCaso(p)}${individual}${titulo}${equipo}</section>`;
}
function casosPorEtapas(v) {
  const p = v.etapas.at(-1);
  // Si la docente reabre una etapa anterior, esa pasa a ser la actual.
  const actual = v.etapas.find(e => e.estado === 'abierta') || p, otras = v.etapas.filter(e => e !== actual).reverse();
  if (!p) return '<section class="hoja centro"><h1>Casos de aplicación</h1><p>Quédate en esta pantalla. Tu docente abrirá la primera etapa.</p></section>';
  return `${inicioCaso(actual)}${etapaActual(actual)}${otras.length ? `<h2>Etapas anteriores</h2>${otras.map(e => `<details class="hoja" id="et-${e.id}"><summary>${esc(e.rotulo)}: ${esc(e.texto.slice(0, 80))}${e.texto.length > 80 ? '…' : ''}</summary>${e.titulo !== actual.titulo ? inicioCaso(e) : ''}${enunciadoCaso(e)}${e.estado === 'mostrada' ? respuestasEquipos(e) : respuestaPropia(e)}</details>`).join('')}` : ''}`;
}

const PANTALLAS = {
  sin_clase: () => `<section class="hoja centro"><h1>Todavía no hay clase abierta</h1><p>Deja esta página abierta. Empezará sola cuando tu docente inicie la actividad.</p><button data-a="salir">Usar otro código</button></section>`,
  asistencia: v => `<form class="hoja entrada" id="asistencia"><h1>Confirma tu asistencia</h1><p>Hola, ${esc(v.yo.nombre)}. Escribe el código de 4 cifras que se muestra hoy en el aula.</p><label for="codigoDia">Código de hoy</label><input id="codigoDia" class="cifras" type="text" inputmode="numeric" autocomplete="off" maxlength="4" pattern="[0-9]{4}" required data-conservar><button class="principal">Confirmar</button><p class="error" role="alert"></p></form>`,
  pausa: v => `<section class="hoja centro"><h1>La ${v.tipo === 'prueba' ? 'prueba' : 'clase'} está en pausa</h1><p><strong>${esc(v.titulo)}</strong></p><p>Todo lo que respondieron está guardado. Ya puedes cerrar esta página.</p><p>Para la próxima sesión, trae tu código personal: continuarán donde quedaron cuando tu docente la reanude.</p></section>`,
  espera: v => v.tipo === 'prueba' ? `<section class="hoja"><h1>${esc(v.titulo)}</h1><p>Hola, ${esc(v.yo.nombre)}. Ya estás en la lista.</p>${v.indicaciones ? `<p>${parrafos(v.indicaciones)}</p>` : ''}<p class="nota">La prueba es individual y empieza cuando lo indique tu docente.</p></section>` : `<section class="hoja"><h1>${esc(v.titulo)}</h1><p>Hola, ${esc(v.yo.nombre)}. Estás en <strong>${esc(v.yo.equipo)}</strong>.</p>
    ${v.indicaciones ? `<p>${parrafos(v.indicaciones)}</p>` : ''}
    ${v.enlace ? `<p><a class="boton" href="${esc(v.enlace)}" target="_blank" rel="noopener">Abrir el material de preparación</a></p>` : ''}
    <h2>Tu equipo</h2><ul class="equipo">${v.companeros.map(c => `<li class="${c.enLinea ? 'on' : ''}">${esc(c.nombre)}<small>${c.enLinea ? 'conectado' : 'sin conectar'}</small></li>`).join('') || '<li>Por ahora solo estás tú.</li>'}</ul>
    <p class="nota">La prueba individual empieza cuando lo indique tu docente.</p></section>`,
  irat: v => {
    const n = Object.keys(v.respuestas).length, total = v.preguntas.length;
    if (v.entregado) return `<section class="hoja centro"><h1>${v.entregado === 'pendiente' ? 'Entregando…' : v.porTiempo ? 'Se acabó el tiempo' : 'Prueba entregada'}</h1><p>${v.entregado === 'pendiente' ? 'No cierres esta página: se entregará en cuanto haya conexión.' : v.porTiempo ? `Tu prueba se entregó sola con ${n} de ${total} respuestas. Si tu docente da más tiempo, podrás seguir.` : v.tipo === 'prueba' ? 'Tus respuestas están guardadas. Ya puedes cerrar esta página. Si la dejas abierta, verás aquí tu nota cuando tu docente la publique.' : 'Quédate en esta pantalla hasta que empiece la prueba en equipo. Salir sigue generando un aviso.'}</p></section>`;
    const p = v.preguntas[actual], cuales = f => v.preguntas.map((q, i) => f(q) ? i + 1 : 0).filter(Boolean), faltan = cuales(q => !v.respuestas[q.id]), marcadas = cuales(q => v.revisar[q.id]);
    return `${navegador(v.preguntas, q => v.respuestas[q.id], false, v.revisar)}<p class="leyenda">✓ respondida · ⚑ para revisar · borde punteado: sin responder</p><section class="hoja"><p class="cuenta">Pregunta ${actual + 1} de ${total}</p><h1 class="enunciado">${parrafos(p.texto)}</h1>${imagen(p)}${firma()}
      <div class="opciones">${p.opciones.map((o, i) => `<button data-a="irat" data-p="${p.id}" data-o="${o.id}" aria-pressed="${v.respuestas[p.id] === o.id}"><b>${letra(i)}</b><span>${esc(o.texto)}</span></button>`).join('')}</div>
      <p><button data-a="marcar" data-p="${p.id}" aria-pressed="${!!v.revisar[p.id]}">⚑ ${v.revisar[p.id] ? 'Marcada para revisar' : 'Marcar para revisar'}</button></p>${pasos(total)}</section>
      <div class="entrega"><span>${n} de ${total} respondidas. Se guardan solas.</span>${confirmar === 'entregar' ? `<span>${faltan.length ? `<strong>Sin responder: ${faltan.join(', ')}.</strong> ` : ''}${marcadas.length ? `<strong>Para revisar: ${marcadas.join(', ')}.</strong> ` : ''}Al entregar ya no podrás cambiarlas.</span><button data-a="cancelar">Seguir revisando</button><button class="principal" data-a="entregar">Entregar prueba</button>` : '<button data-a="pedirEntrega">Entregar prueba</button>'}</div>`;
  },
  trat: v => {
    const yo = v.portavoz?.soyYo, sigue = v.portavoz && !yo;
    // Quien no es portavoz ve siempre la pregunta del portavoz. Al tomar el turno, se empieza por ella.
    if (sigue || (yo && !eraPortavoz)) actual = Math.max(0, v.preguntas.findIndex(q => q.id === v.enPantalla));
    eraPortavoz = !!yo;
    const p = v.preguntas[actual], enviando = enCola('trat', p.id), listas = v.preguntas.filter(q => q.correcta).length, total = v.preguntas.length;
    const cierre = listas === total
      ? `<div class="banda lista" role="status"><span><strong>Prueba en equipo enviada.</strong> ${v.preguntas.reduce((t, q) => t + q.puntos, 0)} de ${total * 4} puntos. Quédense en esta pantalla: su docente abrirá la siguiente fase.</span></div>`
      : `<p class="nota">${listas} de ${total} resueltas. Cada respuesta se envía al confirmarla.</p>`;
    return `${listas === total ? cierre : ''}${bandaPortavoz()}${navegador(v.preguntas, q => q.correcta, sigue)}<section class="hoja"><p class="cuenta">Pregunta ${actual + 1} de ${v.preguntas.length}</p><h1 class="enunciado">${parrafos(p.texto)}</h1>${imagen(p)}
      ${p.marcaste ? `<p class="marcaste">Tú marcaste: ${esc(p.marcaste)}</p>` : ''}${firma()}
      <div class="opciones">${p.opciones.map((o, i) => {
        const bien = p.correcta === o.id, mal = p.intentos.includes(o.id) && !bien;
        return `<button data-a="trat" data-p="${p.id}" data-o="${o.id}" class="${bien ? 'bien' : mal ? 'mal' : ''} ${confirmar === o.id ? 'elegida' : ''}" ${!yo || p.correcta || mal || v.vencido || enviando ? 'disabled' : ''}><b>${letra(i)}</b><span>${esc(o.texto)}</span>${bien ? '<em>Correcta</em>' : mal ? '<em>No es</em>' : confirmar === o.id ? '<em>Toca otra vez para confirmar</em>' : ''}</button>`;
      }).join('')}</div>
      <p class="${!p.correcta && p.intentos.length ? 'aviso' : 'nota'}" role="status">${v.vencido && !p.correcta ? 'Se acabó el tiempo. Cuenta lo que ya enviaron.' : enviando ? 'Enviando la respuesta…' : p.correcta ? (p.intentos.includes(p.correcta) ? `Resuelta: ${p.puntos} de 4 puntos.` : 'Se agotaron los intentos: 0 de 4 puntos. La opción correcta es la señalada.') : p.intentos.length ? `Vuelvan a discutir. Si aciertan ahora: ${p.siguiente} ${p.siguiente === 1 ? 'punto' : 'puntos'}.` : `Si aciertan al primer intento: ${p.siguiente} puntos.`}</p>${sigue ? '' : pasos(total)}</section>${listas === total ? '' : cierre}`;
  },
  aclaracion: v => PANTALLAS.apelaciones(v),
  apelaciones: v => {
    const abierta = v.fase === 'apelaciones', yo = abierta && v.portavoz?.soyYo;
    return `${abierta ? `<h1>Respuestas y apelaciones</h1><p>Si tu equipo cree que una pregunta es ambigua o que otra respuesta es válida, argumenten con el material. Las explicaciones se muestran al terminar las apelaciones.</p>${bandaPortavoz()}` : '<h1>Aclaración</h1><p>Estas son las explicaciones de cada pregunta. Aprovecha para preguntar lo que no quedó claro.</p>'}
    ${v.preguntas.map((p, i) => `<section class="hoja"><p class="cuenta">Pregunta ${i + 1} · equipo: ${p.puntos} de 4 · tú: ${p.mia === p.correcta ? 'acertaste' : p.mia ? 'fallaste' : 'sin responder'}</p><h2 class="enunciado">${parrafos(p.texto)}</h2>
      <ul class="lista-op">${p.opciones.map((o, j) => `<li class="${o.id === p.correcta ? 'bien' : ''}">${letra(j)}. ${esc(o.texto)}${o.id === p.correcta ? ' <em>Correcta</em>' : ''}${o.id === p.mia ? ' <em>Tu respuesta</em>' : ''}</li>`).join('')}</ul>
      ${p.explicacion ? `<p class="explica">${parrafos(p.explicacion)}</p>` : ''}
      ${p.apelacion && p.apelacion.estado !== 'pendiente' ? `<p class="nota">Apelación ${p.apelacion.estado}.</p>` : yo ? `<details id="d-${p.id}" ${p.apelacion ? 'open' : ''}><summary>${p.apelacion ? 'Apelación enviada; puedes editarla' : 'Apelar esta pregunta'}</summary><label for="ap-${p.id}">Argumento del equipo</label><textarea id="ap-${p.id}" data-conservar rows="3" maxlength="2000">${esc(p.apelacion?.texto)}</textarea><button data-a="apelar" data-p="${p.id}">Enviar apelación</button></details>` : p.apelacion ? `<p class="nota">Apelación enviada: ${esc(p.apelacion.texto)}</p>` : ''}</section>`).join('')}`;
  },
  aplicacion: v => {
    if (v.etapas) return casosPorEtapas(v);
    const yo = v.portavoz?.soyYo;
    return `<h1>Casos de aplicación</h1><p>Todos los equipos resuelven lo mismo. Las respuestas se muestran a la vez al final.</p>${v.preguntas.every(p => p.respuesta) ? '<div class="banda lista" role="status"><span><strong>Casos enviados.</strong> Pueden cambiar las respuestas hasta que su docente abra la discusión.</span></div>' : ''}${bandaPortavoz()}
    ${v.preguntas.map((p, i) => `<section class="hoja"><p class="cuenta">Caso ${i + 1}</p><h2 class="enunciado">${parrafos(p.texto)}</h2>${imagen(p)}
      <div class="opciones">${p.opciones.map((o, j) => `<button data-a="caso" data-p="${p.id}" data-o="${o.id}" aria-pressed="${p.respuesta?.oid === o.id}" ${yo ? '' : 'disabled'}><b>${letra(j)}</b><span>${esc(o.texto)}</span></button>`).join('')}</div>
      ${yo ? `<label for="ca-${p.id}">¿Por qué?</label><textarea id="ca-${p.id}" data-conservar rows="3" maxlength="2000">${esc(p.respuesta?.texto)}</textarea><button data-a="casoTexto" data-p="${p.id}" ${p.respuesta ? '' : 'disabled'}>Guardar justificación</button>` : p.respuesta?.texto ? `<p class="nota">${parrafos(p.respuesta.texto)}</p>` : ''}</section>`).join('')}`;
  },
  revelar: v => `<h1>Discusión</h1>${v.preguntas.map((p, i) => `${p.titulo !== v.preguntas[i - 1]?.titulo || p.intro !== v.preguntas[i - 1]?.intro ? inicioCaso(p) : ''}<section class="hoja"><p class="cuenta">${esc(p.rotulo)}</p>${enunciadoCaso(p)}${respuestasEquipos(p)}</section>`).join('') || '<p>No se abrió ninguna etapa.</p>'}`,
  pares: v => `<h1>Evalúa a tu equipo</h1><p>¿Cuánto aportó cada persona? Solo tu docente ve quién escribió cada puntaje y comentario.</p>${v.companeros.length && v.companeros.every(c => v.pares[c.id]) ? '<div class="banda lista" role="status"><span><strong>Evaluación enviada.</strong> Puedes cambiarla hasta que tu docente pase a la siguiente fase.</span></div>' : `<p class="nota">Por evaluar: ${v.companeros.filter(c => !v.pares[c.id]).length} de ${v.companeros.length}. Cada puntaje se envía al tocarlo.</p>`}${v.companeros.map(c => { const e = v.pares[c.id]; return `<section class="hoja"><h2>${esc(c.nombre)}</h2><div class="escala" role="group" aria-label="Puntaje de ${esc(c.nombre)}">${[1, 2, 3, 4, 5].map(n => `<button data-a="par" data-c="${c.id}" data-n="${n}" aria-pressed="${e?.puntos === n}">${n}</button>`).join('')}<small>1: casi nada · 5: muchísimo</small></div><label for="pa-${c.id}">Comentario (opcional)</label><textarea id="pa-${c.id}" data-conservar rows="2" maxlength="1000">${esc(e?.comentario)}</textarea><button data-a="parTexto" data-c="${c.id}" ${e ? '' : 'disabled'}>Guardar comentario</button></section>`; }).join('') || '<p>No tienes compañeros que evaluar.</p>'}`,
  fin: v => {
    if (!v.notas.partes) return finAntiguo(v);
    const n = v.notas, f = x => x.toLocaleString('es', { maximumFractionDigits: 2 });
    const fila = (t, x) => !x || x.estado === 'pendiente' ? '' : `<dt>${t}<small>${{ ausente: 'No asististe', sin_evaluar: 'Pendiente de tu docente', sin_responder: 'Sin respuestas', presente: x.decidio ? 'Asignado por tu docente' : `${f(x.logrado)} de ${x.total} ${x.unidad}` }[x.estado]}</small></dt><dd>${f(x.valor)} de ${f(x.peso)}</dd>`;
    return `<section class="hoja"><h1>Tus resultados</h1><p class="grande">${f(n.final)}<small> de ${f(n.maxima)}</small></p><dl class="notas">${fila('Prueba individual', n.partes.irat)}${fila('Prueba en equipo', n.partes.trat)}${fila('Casos', n.partes.app)}${fila('Evaluación de pares', n.partes.pares)}</dl>${n.partes.app?.porCalificar ? '<p class="nota">Tu docente aún está calificando justificaciones: la nota de Casos puede subir.</p>' : ''}</section>${v.preguntas ? `<h2>Tus respuestas</h2>${v.preguntas.map((p, i) => `<section class="hoja"><p class="cuenta">Pregunta ${i + 1} · ${p.mia === p.correcta ? '✓ acertaste' : p.mia ? '✗ fallaste' : 'sin responder'}</p><h3 class="enunciado">${parrafos(p.texto)}</h3>${imagen(p)}<ul class="lista-op">${p.opciones.map((o, j) => `<li class="${o.id === p.correcta ? 'bien' : ''}">${letra(j)}. ${esc(o.texto)}${o.id === p.correcta ? ' <em>Correcta</em>' : ''}${o.id === p.mia ? ' <em>Tu respuesta</em>' : ''}</li>`).join('')}</ul>${p.explicacion ? `<p class="explica">${parrafos(p.explicacion)}</p>` : ''}</section>`).join('')}` : ''}`;
  }
};
// Clases creadas antes de las notas por peso.
const finAntiguo = (v) => { const n = v.notas, f = x => x.toLocaleString('es', { maximumFractionDigits: 1 }); return `<section class="hoja"><h1>Tus resultados</h1><p class="grande">${f(n.final)}<small> de ${n.notaMaxima}</small></p><dl class="notas"><dt>Prueba individual</dt><dd>${n.aciertos} de ${n.total} (${f(n.irat)}%)</dd><dt>Prueba en equipo</dt><dd>${f(n.trat)}%</dd>${n.app == null ? '' : `<dt>Casos</dt><dd>${f(n.app)}%</dd>`}</dl></section>`; };

function dibujar() {
  const v = vista;
  if (v.fase !== faseVista) { faseVista = v.fase; actual = 0; eraPortavoz = false; confirmar = null; scrollTo(0, 0); }
  barra.hidden = v.fase === 'sin_clase';
  if (v.yo) {
    pintar(barra, `<div><strong>${esc(v.yo.nombre)}</strong><small>${esc(v.yo.equipo)}</small></div><span class="fase">${esc(NOMBRE_FASE[v.fase])}</span><span id="estado" role="status"></span><span id="reloj" hidden></span>`);
    // El nombre de fondo desanima a fotografiar la pantalla: la foto delata a su autor.
    pintar($('#marca'), activa() ? `<span>${esc(v.yo.nombre)}</span>`.repeat(60) : '');
  }
  fijarReloj(v.restante, CON_RELOJ.includes(v.fase) && (v.fase !== 'aplicacion' || !v.etapas || v.etapas.some(e => e.estado === 'abierta')) ? 'Sin límite' : '');
  document.body.classList.toggle('vigilada', activa());
  // En una prueba normal, al entregar termina la vigilancia y se devuelve la pantalla.
  if (v.tipo === 'prueba' && v.entregado === true && !activa() && enPantalla()) (document.exitFullscreen || document.webkitExitFullscreen)?.call(document)?.catch?.(() => {});
  const oculta = activa() && (!v.vigilancia.dentro || v.vigilancia.bloqueado);
  pintar(app, oculta ? '' : PANTALLAS[v.fase](v));
  pintarEstado();
  dibujarCortina();
}

/* ==================== ACCIONES ==================== */
const ACCIONES = {
  entrar, ir: d => {
    actual = Number(d.i); confirmar = null; dibujar();
    if (vista.fase === 'trat' && vista.portavoz?.soyYo) return mandar('mirar', { pregunta: vista.preguntas[actual].id });
  },
  pedirEntrega: () => { confirmar = 'entregar'; dibujar(); }, cancelar: () => { confirmar = null; dibujar(); },
  entregar: () => mandar('entregar').then(() => { confirmar = null; }),
  irat: d => {
    const antes = vista.respuestas;
    return mandar('irat', { pregunta: d.p, opcion: d.o }).catch(() => { vista.respuestas = antes; dibujar(); });
  },
  marcar: d => mandar('marcar', { pregunta: d.p, revisar: !vista.revisar[d.p] }),
  trat: d => { if (confirmar !== d.o) { confirmar = d.o; return dibujar(); } confirmar = null; return mandar('trat', { pregunta: d.p, opcion: d.o }); },
  portavoz: d => mandar('portavoz', { accion: d.v }),
  apelar: d => mandar('apelar', { pregunta: d.p, texto: $('#ap-' + d.p).value }).then(() => brindis('Apelación enviada.')),
  elegir: d => mandar('elegir', { pregunta: d.p, opcion: d.o }),
  letra: d => { letraEquipo[d.p] = d.o; dibujar(); },
  enviarCaso: d => mandar('caso', { pregunta: d.p, opcion: letraEquipo[d.p] ?? vista.etapas.find(e => e.id === d.p).respuesta?.oid, texto: $('#ca-' + d.p).value }).then(() => { delete letraEquipo[d.p]; }),
  caso: d => mandar('caso', { pregunta: d.p, opcion: d.o, texto: $('#ca-' + d.p).value }),
  casoTexto: d => mandar('caso', { pregunta: d.p, opcion: vista.preguntas.find(p => p.id === d.p).respuesta.oid, texto: $('#ca-' + d.p).value }).then(() => brindis('Justificación guardada.')),
  par: d => mandar('par', { companero: d.c, puntos: Number(d.n), comentario: $('#pa-' + d.c).value }),
  parTexto: d => mandar('par', { companero: d.c, puntos: vista.pares[d.c].puntos, comentario: $('#pa-' + d.c).value }).then(() => brindis('Comentario guardado.')),
  salir: () => mandar('salir').then(() => location.reload()),
  aqui: () => location.reload()
};
document.addEventListener('click', e => {
  const b = e.target.closest('[data-a]');
  if (b && !b.disabled) Promise.resolve(ACCIONES[b.dataset.a]?.(b.dataset)).catch(() => {});
});

/* ==================== CONEXIÓN ==================== */
function pedirCodigo() {
  fuente?.close(); fuente = null; vista = null; dentro = false;
  barra.hidden = true; cortina.hidden = true; app.inert = false; document.body.classList.remove('vigilada'); pintar($('#marca'), '');
  pintar(app, `<form class="hoja entrada" id="entrada"><h1>Entra a tu clase</h1><p>Escribe el código personal que te dio tu docente.</p><label for="codigo">Código personal</label><input id="codigo" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="8" required><button class="principal">Entrar</button><p class="error" id="errorEntrada" role="alert"></p></form>`);
  $('#codigo').focus();
}
document.addEventListener('submit', async e => {
  e.preventDefault();
  const b = e.target.querySelector('button'); b.disabled = true;
  if (e.target.id === 'asistencia') {
    try { await api('/api/alumno/asistencia', { codigo: $('#codigoDia').value }); }
    catch (x) { if (x.entrar) return pedirCodigo(); e.target.querySelector('.error').textContent = x.message; $('#codigoDia').select(); }
    b.disabled = false; return;
  }
  try { await api('/api/alumno/entrar', { codigo: $('#codigo').value }); conectar(); }
  catch (x) { $('#errorEntrada').textContent = x.message; b.disabled = false; }
});
async function conectar() {
  try { await api('/api/alumno/latido', {}); }
  catch (e) { if (e.entrar) return pedirCodigo(); return setTimeout(conectar, 2000); }
  let primera = true;
  fuente = new EventSource('/api/alumno/vivo');
  fuente.addEventListener('vista', e => {
    vista = JSON.parse(e.data); red(true);
    if (primera) recuperarCola();
    superponer();
    // Página recién cargada pero el servidor nos creía dentro: hubo una recarga.
    if (primera && activa() && vista.vigilancia.dentro && !dentro) avisar('salida', { motivo: 'recarga' });
    primera = false;
    if (!activa()) dentro = false;
    // La red volvió y aquí nunca se salió de la prueba: se reincorpora solo.
    else if (dentro && !vista.vigilancia.dentro && !cola.length && !enviando) avisar('ingreso', { sinPantalla: !pedirPantalla, monitores: !!window.screen.isExtended });
    dibujar();
  });
  fuente.addEventListener('reemplazado', () => {
    fuente.close(); fuente = null; vista = null; dentro = false; cortina.hidden = true; barra.hidden = true; app.inert = false;
    pintar(app, `<section class="hoja centro"><h1>Abriste la clase en otro lugar</h1><p>Solo puede estar abierta en un dispositivo o pestaña a la vez.</p><button class="principal" data-a="aqui">Continuar aquí</button></section>`);
  });
  fuente.onerror = () => { red(false); if (fuente?.readyState === EventSource.CLOSED) { fuente = null; setTimeout(conectar, 2000); } };
}
setInterval(() => { if (fuente) latir(); }, 8000);
conectar();
