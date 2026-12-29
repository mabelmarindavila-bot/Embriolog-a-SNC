# Contexto para continuar este proyecto

Plataforma TBL para la docente dueña del repositorio. No programa: explícale en español, paso a paso, y pide capturas sin contraseñas. El README explica el uso; aquí están el estado y las decisiones.

## Dónde está todo
- Código: rama `claude/beautiful-sagan-xl9b4b`. Render despliega desde ella con `render.yaml` (plan gratuito).
- Web: https://teambasedlearning-mmd.onrender.com (estudiantes) y `/docente` (panel).
- Datos: Neon (PostgreSQL, Oregon) mediante `DATABASE_URL` en Render. La contraseña del panel es `CLAVE_DOCENTE`, también en Render. Nunca van en el repositorio.
- `neuroembriologia.html` es un recurso previo de la docente; no modificarlo sin que lo pida.

## Cuidado
- Cada push reinicia Render. No subir cambios durante una clase; si solo cambia documentación, incluir `[skip render]` en el mensaje del commit.
- Nunca conectar dos servicios a la misma base de Neon: se sobrescriben los datos.
- El servidor debe ser un solo proceso: el estado vive en memoria y se copia a la base.
- La clave de respuestas no debe llegar al navegador del estudiante antes de la fase de apelaciones.
- No poner preguntas reales ni datos de estudiantes en el repositorio.

## Decisiones
- Avisar siempre al docente cuando alguien sale; bloquear a la tercera salida seria o tras 30 s fuera (`politica.js`). La desconexión avisa y nunca bloquea.
- Sesiones de 1 hora: la primera cubre iRAT, tRAT y apelaciones; se usa «Pausar clase» y la segunda sigue con casos, discusión, pares y resultados.
- Moodle se usa como puerta de entrada (recurso URL en ventana nueva).

## Pendiente
- Confirmar que el panel dice «Base de datos conectada» y que un curso sobrevive a un reinicio.
- Decidir si la prueba en equipo debe avisar sin bloquear (recomendado).
- Confirmar que el servicio antiguo de Render, `tbl-embriologia`, está borrado.
- Decidir si se pasa la plataforma a `main`.
- Probar en teléfonos reales, sobre todo iPhone, y en Safari y Firefox.

## Comprobar cambios
`npm test`; con `PRUEBA_PG=postgresql://…` (base desechable) incluye la prueba de base de datos. Para probar la vigilancia en un navegador, Playwright finge que toda página tiene el foco: hay que manejar Chrome por CDP directo para ver el cambio real de ventana.
