# Correcciones pedidas por la docente

**Forma de trabajo:** un bloque cada vez, en orden. Al terminar cada uno: probarlo, explicar cómo comprobarlo y **esperar su visto bueno**. No alterar actividades, clases ni notas guardadas. Presentación a su jefe: **4 de enero de 2027**; no publicar nada el día anterior.

Quiere mostrar todas las secciones, así que se publica la versión completa y no `0b7d9a2`. Comprobado que los datos creados con `84a5729` y `0b7d9a2` se abren con la nueva sin cambiar notas ni respuestas.

No debe romperse: reloj, +1 y +5 minutos, pausar y reanudar otro día, ocultar todo en la pausa, confirmar al pausar y cerrar, barajado, vigilancia, portavoz, corrección inmediata y puntaje 4-2-1.

| Bloque | Estado |
|---|---|
| 0. Copia de seguridad (`tbl_respaldo` en Neon, automática) | Hecho |
| 1. Seguridad de las respuestas | Hecho y aprobado |
| 2. Asistencia y notas | Hecho y aprobado |
| 3. Evaluación de pares | Hecho y aprobado |
| 4. Prueba en equipo | Hecho y aprobado |
| 5. Casos por etapas | Hecho y aprobado |
| 6. Pantalla de la docente | Hecho y aprobado |
| 7. Pantalla del estudiante | Hecho y aprobado. Falta probar en teléfonos reales |
| 8. Formulario de actividades | Hecho y aprobado |
| Sección «Pruebas» (pedida aparte de la lista) | Hecha y aprobada |
| Pruebas finales | Las 8 pasan (31 dic 2026, sobre `5bf4119`, con PostgreSQL). Falta: iPhone, Safari y Firefox |

## Decisiones
- **Notas sobre 10.** Sin pares: individual 4, equipo 2, casos 4. Con pares: individual 4, equipo 2, casos 3, pares 1. (Sustituye los totales de los puntos 17 y 18.)
- Las clases creadas antes del bloque 2 conservan sus reglas: las notas se calculan al leerlas, así que hay que marcar cada clase con la versión de sus reglas.
- **Asistencia:** un código de 4 cifras por día para todo el grupo, generado por la plataforma y otro nuevo al reanudar. El código personal no cambia. Una pausa de menos de 2 horas conserva el código. Quien llega con el tiempo de la fase vencido cuenta como ausente en ella. Conectado durante una fase = presente en ella.
- **Nota máxima:** suma de los pesos de las fases ya realizadas; si no hay casos calificables, su peso no cuenta.
- **Reglas:** las clases nuevas llevan `reglas: 3` (casos por etapas). Con `reglas: 2` los casos se abren todos a la vez y solo puntúa la opción; sin `reglas` se usa `notasAntiguas`.
- **Portavoz:** al abrir una fase de equipo se nombra al propuesto (quien menos veces lo ha sido en el curso; si falta, el siguiente conectado). Quien vuelve tras el relevo no recupera el turno solo. Los demás no navegan: siguen al portavoz.
- **Salidas:** bloqueo a la tercera en la individual; en equipo, solo aviso.
- **Apelaciones:** los equipos ven la correcta al empezar, sin explicación. Si la docente acepta, se corrige también la individual, solo a los presentes en esa prueba.
- **Tres intentos**, o menos si solo queda una opción por descarte (0 puntos).
- **Casos:** cada etapa vale 10: 8 la respuesta correcta y 2 la justificación, que la docente marca como válida con un botón. La elección individual no puntúa. Etapa sin correcta: la justificación válida da 2 de 2 (nota completa de esa etapa).
- **Etapas:** se abren en orden y de una en una. El reloj es de cada etapa. Mostrar las respuestas no tiene vuelta atrás y es distinto de mostrar la correcta. Quien no ha marcado su elección no ve la respuesta de su equipo. El portavoz puede enviar aunque falte alguien por elegir. Las etapas sin abrir no cuentan en la nota y las justificaciones sin calificar cuentan 0, con aviso. La asistencia es de toda la fase, no de cada etapa.
- **Avisos al cambiar de fase:** informan, nunca impiden pasar. Quien no asistió no cuenta como entrega pendiente.
- **Comparación individual/equipo:** en el panel, desde Apelaciones; en la proyección, solo al mostrar la respuesta, porque los porcentajes delatan la clave.
- **A cero:** la individual se da por entregada (se calcula, no se guarda: con más tiempo se reabre, salvo para quien pulsó Entregar). En los casos se envía lo que el portavoz tenía escrito si está completo. Las apelaciones a medio escribir no se envían.
- **Sin conexión:** las respuestas se reintentan en orden y se guardan también en el navegador. Si llegan con el tiempo vencido, no cuentan.
- **Borradores:** los de una actividad ya publicada se guardan en `edicion`, sin tocar la versión que se usa en clase; los de una nueva llevan `borrador: true` y no se pueden usar para iniciar clase.
- **Pruebas normales:** son sesiones con `tipo: 'prueba'` y fases inicio, individual y resultados. Quien entrega deja de estar vigilado; en TBL no, porque sigue la prueba en equipo. Un curso puede tener a la vez una clase en pausa y una prueba, pero solo una en marcha.
- **Bloom y «la correcta es la más larga»:** solo en el panel; nunca se envían a estudiantes ni a la proyección.
- **Pares:** promedio de 1 a 5 convertido en proporción (5 = todo). Si nadie evaluó a alguien, avisar y que decida la docente (0 hasta entonces). Ausente en esa fase = 0, como en las demás.
- Los integrantes siguen automáticamente la pregunta del portavoz.
- **Fotos:** no se pueden impedir. Nombre muy tenue en el fondo y en una línea pequeña entre enunciado y opciones.

## Bloque 1. Seguridad de las respuestas
1. El servidor no envía la correcta ni la explicación antes de tiempo.
2. Tras la individual, sin nota, aciertos ni correctas hasta terminar la de equipo.
3. En equipo, la correcta se envía al acertar o agotar los intentos.
4. La explicación se muestra al terminar las apelaciones (fase «Aclaración», adelantada del punto 37).
5. En el panel, correctas ocultas por defecto, con botón.
6. Vista para proyectar sin correctas hasta que la docente las libere.

## Bloque 2. Asistencia y notas
7. Asistencia por fase. Ausente = 0 en esa fase.
8. El ausente no recibe la nota de equipo ni de casos.
9. Quien llega tarde usa el tiempo que queda.
10. Quien llega tras la individual: 0 en ella y nota de equipo desde esa fase.
11. Código mostrado en el aula; corrección manual registrada.
12. Tras perder la conexión, vuelve con sus respuestas y el tiempo restante.
13. En Notas, distinguir «0 por ausencia» de «0 por respuestas incorrectas».
14. Las salidas no bajan la nota.
15. Convertir los puntos al peso de cada fase (32 de 32 = todo el peso).

## Bloque 3. Evaluación de pares (opcional)
16. Opción al iniciar la clase, desactivada por defecto.
17. Desactivada: la fase no aparece ni cuenta.
18. Activada: fase con su peso y pestaña «Pares» (quién completó, promedio, comentarios). Sin autoevaluación y anónima entre estudiantes.
19. Nota máxima = suma de los pesos activos.

## Bloque 4. Prueba en equipo
20. Solo envía el portavoz; los demás ven la misma pregunta, orden e intentos en vivo.
21. Portavoz desconectado 20 s: cualquier presente puede tomar el turno. Nunca dos.
22. La docente puede cambiarlo; proponer uno distinto cada clase.
23. Recordatorio privado «Tú marcaste: [texto]», sin letra, color, ícono ni nota.
24. Tras un error: «Vuelvan a discutir. Si aciertan ahora: X puntos».
25. Tres fallos: 0 y se muestra la correcta (hecho en el bloque 1).

## Bloque 5. Casos por etapas
26. Texto inicial y etapas ordenadas: información, pregunta, opciones, correcta opcional, explicación opcional y minutos.
27. La docente abre cada etapa; las cerradas no se envían.
28. Elección individual y después el portavoz envía letra y justificación obligatoria.
29. Respuestas de todos a la vez cuando la docente lo indique.
30. Calificar la justificación.
31. Etapas de respuesta abierta.
32. Los casos guardados se conservan como casos de una etapa.

## Bloque 6. Pantalla de la docente
33. Títulos «Fase de la clase» y «Lo que ves tú».
34. Cuántos entregaron, por estudiante y por equipo.
35. Avisar al cambiar de fase o reanudar saltando: entregas que faltan, preguntas sin resolver o nadie conectado.
36. Separar «Cerrar clase».
37. Aclaración con las más falladas y comparación individual/equipo (la fase ya existe).
38. Minutos para apelaciones, aclaración y discusión.

## Bloque 7. Pantalla del estudiante
39. Marca de agua más tenue y nunca sobre preguntas y opciones, pero que una foto delate de quién era la pantalla.
40. Confirmar al entregar con las que faltan (ya existía).
41. «Marcar para revisar» y estados distinguibles sin depender del color.
42. Avisos a 5 y 1 minuto; a cero se entrega sola; «Sin límite».
43. Estado siempre visible: «Guardado» o «Sin conexión, reintentando».
44. Funcionar bien en teléfonos.

## Bloque 8. Formulario de actividades
45. Vista previa con número de preguntas y errores.
46. El ejemplo es solo ayuda visual y nunca se guarda.
47. Formato de ejemplo para casos por etapas.
48. Borradores y duplicar.
49. Bloom opcional y aviso si la correcta es la más larga (solo docente).

## Pruebas finales (mostrar el resultado de cada una)
- Un ausente cuyo equipo saca nota alta.
- Uno que llega a mitad de la individual y otro cuando ya terminó.
- Uno que falta solo al caso.
- Uno que pierde internet, recarga y vuelve a entrar.
- El portavoz se desconecta y dos intentan tomar el turno a la vez.
- Pausar y reanudar otro día sin perder respuestas ni tiempo.
- El tiempo llega a cero con preguntas sin responder.
- La correcta no llega antes de tiempo: individual, equipo ni etapas cerradas.
