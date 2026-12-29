/*
  POLÍTICA ANTICOPIA — este es el archivo para ajustar qué tan estricta es la prueba.

  El docente SIEMPRE recibe el aviso en el instante en que alguien sale.
  Esta función decide qué pasa cuando el estudiante REGRESA:

    'registrar' → queda anotado, sin consecuencias (p. ej. una notificación fugaz)
    'avisar'    → cuenta como salida seria y se le advierte al estudiante
    'bloquear'  → no ve más preguntas hasta que el docente lo desbloquee

  Datos que recibe:
    motivo         'pestana' | 'ventana' | 'pantalla' | 'desconexion' | 'recarga'
    segundos       cuánto estuvo fuera esta vez
    salidasPrevias cuántas salidas serias ('avisar' o 'bloquear') llevaba ya
    segundosTotal  tiempo total fuera en esta sesión, incluida esta salida
    fase           'irat' | 'trat'
*/
export const LIMITES = {
  segundosFugaz: 2,        // por debajo de esto no cuenta como salida seria
  salidasParaBloquear: 3,  // a la tercera salida seria se bloquea
  segundosParaBloquear: 30 // o si acumula más de este tiempo fuera
};

export function evaluarSalida({ motivo, segundos, salidasPrevias, segundosTotal, fase }) {
  // Perder la conexión no demuestra trampa: se avisa, pero nunca bloquea.
  if (motivo === 'desconexion') return 'avisar';
  // En equipo conversan y es fácil salir sin querer: ahí nunca se bloquea.
  if (fase === 'trat') return segundos < LIMITES.segundosFugaz ? 'registrar' : 'avisar';
  if (segundos < LIMITES.segundosFugaz) return 'registrar';
  if (salidasPrevias + 1 >= LIMITES.salidasParaBloquear) return 'bloquear';
  if (segundosTotal > LIMITES.segundosParaBloquear) return 'bloquear';
  return 'avisar';
}
