# Clase TBL

Plataforma de Aprendizaje Basado en Equipos con vigilancia durante las pruebas. Incluye una actividad de neuroembriología y un curso de prueba para ensayar.

## Probarla en tu computador

1. Instala [Node.js](https://nodejs.org) (versión 20 o posterior).
2. Descarga este repositorio y, dentro de la carpeta, ejecuta `node server.js`. No hay que instalar nada más, salvo que uses una base de datos (`npm install`).
3. Abre `http://localhost:3000/docente`. La contraseña aparece en la terminal.
4. En **Cursos → Ver códigos** están los códigos de los estudiantes. Para hacer de estudiante, usa otro navegador o una ventana de incógnito en `http://localhost:3000`.

En la misma red wifi, los estudiantes pueden entrar por la dirección que muestra la terminal. Muchas redes universitarias impiden que los equipos se vean entre sí; en ese caso hay que publicarla en internet.

## Publicarla en internet

`render.yaml` trae la configuración para el **plan gratuito** de Render: *New → Blueprint*, elige este repositorio y escribe tu contraseña (mínimo 10 caracteres) cuando la pida.

El plan gratuito se duerme tras un rato sin visitas (tarda cerca de un minuto en despertar) y borra su disco. Para conservar los datos, conecta una base de datos gratuita:

1. Crea una cuenta y un proyecto en [Neon](https://neon.com).
2. Copia la dirección que empieza por `postgresql://` (botón **Connect**).
3. En Render, abre el servicio → **Environment** → añade `DATABASE_URL` con esa dirección y guarda.
4. En **Cursos → Copia de seguridad** debe decir «Base de datos conectada».

La dirección contiene una contraseña: no la compartas ni la subas a GitHub. Descarga de todos modos una copia de vez en cuando. No publiques cambios ni reinicies el servicio durante una clase, porque podrían perderse las respuestas de ese momento.

En **Moodle**, añade un recurso *URL* con la dirección de la plataforma y configúralo para abrirse en una ventana nueva (incrustado no funciona).

| Variable | Para qué |
|---|---|
| `CLAVE_DOCENTE` | Contraseña del panel. Si falta, se genera una y se guarda en `data/`. |
| `DATABASE_URL` | Base PostgreSQL donde guardar los datos. Si falta, se usa el disco. |
| `CARPETA_DATOS` | Dónde se guardan los datos. Por defecto, `data/`. |
| `PORT` | Puerto. Por defecto, 3000. |

## Fases de una clase

| Fase | Qué pasa |
|---|---|
| Inicio | Material de preparación y equipo |
| Prueba individual (iRAT) | Cada quien responde; preguntas barajadas |
| Prueba en equipo (tRAT) | Mismas preguntas, respuesta inmediata: 4, 2, 1 o 0 puntos según el intento. Tras tres fallos se cierra con 0 (antes, si solo queda una opción) |
| Apelaciones | Respuestas correctas (sin explicación) y argumentos de los equipos |
| Aclaración | Explicación de cada pregunta |
| Casos | Todos los equipos resuelven los mismos casos |
| Discusión | Las decisiones de todos los equipos se muestran a la vez |
| Evaluación de pares | Opcional: se activa al iniciar la clase. De 1 a 5, con peso 1 de 10 |
| Resultados | Nota ponderada |

### Repartir una actividad en dos sesiones

Al terminar las apelaciones pulsa **Pausar clase**: los estudiantes dejan de ver las respuestas y todo queda guardado. El otro día abre **Clases → Abrir panel** y pulsa **Reanudar en: Casos**. Los estudiantes entran con el mismo código. No uses **Cerrar clase** hasta terminar del todo. Mientras está en pausa, ese curso no puede iniciar otra actividad.

### Portavoz

En las fases de equipo solo una persona marca las respuestas; las demás ven en vivo la pregunta que tiene abierta. La plataforma propone a alguien distinto en cada clase. Puedes cambiarlo tocando al estudiante en la pestaña **Estudiantes** (**Proponer como portavoz** antes de empezar, **Hacer portavoz** durante la fase). Si se desconecta más de 20 segundos, cualquiera de su equipo puede tomar el turno y continúa donde quedaron.

### Asistencia y notas

Cada clase tiene un **código de 4 cifras** que aparece en tu panel y en la vista para proyectar. Los estudiantes lo escriben una vez al entrar. Quien lo confirma y está conectado durante una fase queda presente en ella; quien falta tiene 0 en esa parte, aunque su equipo acierte. Si la clase se reanuda otro día, el código cambia.

En la pestaña **Asistencia** puedes corregirlo a mano, también después de cerrar, y cada cambio queda anotado. Si alguien no puede escribir el código, usa **Admitir sin código** en su tarjeta.

La nota es sobre 10: individual 4, equipo 2 y casos 4. Puedes cambiar los pesos al iniciar la clase; la nota máxima se calcula sola. Las clases anteriores a este cambio conservan su cálculo. El código demuestra que alguien lo recibió, no que esté en el aula: podrían enviárselo por mensaje.

### Proyectar sin mostrar respuestas

Pulsa **Vista para proyectar** y proyecta esa pestaña, no tu panel. No lleva nombres de estudiantes ni respuestas correctas hasta que pulses **Mostrar respuesta**. En los casos, ese botón también la envía a los estudiantes. En tu panel las respuestas están ocultas hasta que pulses **Mostrar respuestas correctas**. El formulario de editar actividades sí las muestra siempre.

## Qué hace la vigilancia y qué no

**Sí:** exige pantalla completa; detecta cambio de pestaña o aplicación, clic en otra ventana, salida de pantalla completa, recarga y pérdida de conexión; tapa las preguntas y te avisa con nombre, motivo y duración; bloquea copiar, pegar y clic derecho; pone el nombre del estudiante de fondo; permite un solo dispositivo por persona. Las respuestas correctas no se envían al navegador durante la prueba.

**No:** ningún sitio web puede impedir que alguien salga, ni ver un segundo teléfono, una foto o a quien está al lado. Alguien con conocimientos técnicos podría falsear los avisos. Las capturas de pantalla casi nunca se detectan. En iPhone no hay pantalla completa: se detecta el cambio de aplicación, y el panel lo indica. Para exámenes de mucho peso, añade [Safe Exam Browser](https://safeexambrowser.org) y vigilancia presencial.

Una salida es un indicio, no una prueba: una notificación o una llamada también la provocan. Si alguien usa lector de pantalla u otra ayuda técnica, abre su tarjeta y pulsa **Quitar vigilancia**.

En la prueba en equipo las salidas solo avisan. Los límites de la individual (3 salidas o más de 30 segundos fuera) se cambian en [`politica.js`](politica.js).

## Desarrollo

`npm test` ejecuta las pruebas. `lib/tbl.js` contiene las reglas; `server.js`, las rutas y los avisos en vivo; `public/`, las pantallas.
