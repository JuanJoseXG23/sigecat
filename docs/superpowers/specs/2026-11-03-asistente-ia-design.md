# Asistente IA para derechos de petición

Fecha: 3 de noviembre de 2026. Estado: borrador para aprobación.

Un asistente basado en Claude (API de Anthropic) que, dentro de cada expediente, lee el derecho de
petición y recomienda cómo responderlo, y una Zona de entrenamiento donde los mismos
funcionarios le enseñan los criterios, plantillas y ejemplos de la Alcaldía.

## Por qué

Responder una petición exige leerla, identificar qué se pide, aplicar el término legal, revisar
la norma y redactar desde cero o desde una plantilla. El asistente adelanta ese trabajo y deja un
borrador; el funcionario revisa, corrige y decide. Con el uso, lo que los funcionarios corrigen y
aportan vuelve al asistente, así el conocimiento de cada área deja de depender de una sola
persona.

## Objetivos

- Botón **Analizar petición** en el expediente: el funcionario adjunta el PDF (el mismo que subió
  a OneDrive) y recibe resumen, tipo de petición, pretensiones, término sugerido con fundamento,
  dependencia sugerida, documentos o datos faltantes, alertas y un borrador de respuesta.
- **Preguntas de seguimiento**: el funcionario conversa con el asistente sobre esa petición.
- **Todo queda consignado** en el expediente: cada análisis y cada pregunta con su respuesta,
  quién lo pidió y cuándo, con un registro en el historial. Nada se borra.
- **Calificación** de cada análisis (me sirvió / no me sirvió y por qué).
- **Zona de entrenamiento**: cualquier funcionario aporta plantillas, ejemplos, criterios y
  correcciones; el Administrador aprueba; el asistente solo usa lo aprobado.
- Costo bajo y con tope: límite de gasto en la Consola de Anthropic y límite diario por usuario.

## No objetivos

- **No responde solo.** Nada se envía al ciudadano ni se radica automáticamente; tampoco cambia el
  estado, el término ni el responsable del expediente.
- No lee OneDrive directamente (Opción B, fase posterior; requiere que sistemas registre la
  aplicación en Microsoft Entra ID).
- No analiza automáticamente al crear el expediente: lo pide el funcionario.
- No reentrena el modelo: el "entrenamiento" es el manual que el asistente lee en cada consulta.
- No hay manuales separados por dependencia: un solo manual general (decisión de Juan José).
  Cada aporte puede indicar a qué área se refiere, como dato informativo dentro del texto.
- No se busca dentro de un manual enorme (recuperación por fragmentos). Si el manual crece
  demasiado, se aborda después (ver Restricciones).

## Antiobjetivos

- Que el borrador se tome como respuesta oficial sin revisión: la interfaz lo dice siempre.
- Que la clave de API quede en el navegador, en el repositorio o en el chat.
- Que alguien ajeno a SIGECAT, o un usuario sin acceso al expediente, gaste créditos o lea
  análisis.
- Que un aporte con datos personales o un criterio equivocado llegue al asistente sin revisión.
- Que el asistente agote la cuota gratuita de Firestore o deje gastos sin control.

## Restricciones

- **Firebase sigue en el plan gratuito (Spark).** No hay Cloud Functions. El servidor intermedio
  corre en **Cloudflare Workers, plan gratuito** (cuenta ya creada, subdominio workers.dev).
- **SIGECAT no guarda documentos.** El PDF de la petición y los archivos de plantillas se quedan
  en OneDrive; en Firestore solo se guarda texto (transcripción, análisis, aportes) y enlaces.
- **Cuota gratuita de Firestore**: 1 GB, 50.000 lecturas y 20.000 escrituras al día. Un análisis
  lee el manual en pocas lecturas (ver Modelo de datos) y escribe 2 o 3 documentos.
- **Plan gratuito de Workers**: 10 ms de CPU por solicitud (la espera de red no cuenta). El
  Worker no debe decodificar ni recodificar el PDF: lo pasa como flujo hacia la API (ver
  Enfoques). Es el primer riesgo a medir; si no alcanza, el plan pago de Workers cuesta 5 USD al
  mes.
- **Permisos duplicados a propósito**: cada regla nueva en `src/lib/permissions.ts` (interfaz) y en
  `firestore.rules` (servidor), con pruebas en ambos lados.
- **Escrituras atómicas**: el análisis, su mensaje y su registro de historial se guardan en un
  solo commit.
- **Tamaño del manual**: cada análisis envía el manual completo. Más manual significa más costo
  por análisis y, pasado cierto tamaño, no cabe. Se fija un tope (ver Zona de entrenamiento) y se
  muestra el tamaño y el costo estimado al Administrador.
- **Ley 1581 de 2012**: la petición contiene datos personales y se envía a Anthropic para su
  procesamiento. Por defecto Anthropic no usa los datos de la API para entrenar modelos y los
  conserva por un tiempo limitado. Se deja constancia en `docs/cumplimiento-normativo.md` y la
  Alcaldía debe validarlo.

## Enfoques considerados

**Dónde corre el servidor que guarda la clave y llama a Claude.**

| Enfoque                                      | Ventaja                                          | Costo                                      |
| -------------------------------------------- | ------------------------------------------------ | ------------------------------------------ |
| **A. Cloudflare Workers gratuito** (elegido) | Sin pagos ni cuotas; clave cifrada en Cloudflare | Un servicio más; límite de CPU de 10 ms    |
| B. Firebase Cloud Functions                  | Todo en Firebase; disparador al crear            | Exige plan Blaze; Firebase pidió una cuota |
| C. Llamar a la API desde el navegador        | Sin servidor                                     | Expone la clave a cualquiera: descartado   |

**Cómo llega la petición al asistente.**

| Enfoque                                                    | Ventaja                                       | Costo                                      |
| ---------------------------------------------------------- | --------------------------------------------- | ------------------------------------------ |
| **A. El funcionario adjunta el PDF al analizar** (elegido) | Funciona ya; respeta la seguridad de OneDrive | Un paso manual: elegir el archivo          |
| B. SIGECAT lo lee de OneDrive con Microsoft Graph          | Sin paso manual                               | Requiere aprobación de sistemas (Entra ID) |
| C. Enlaces públicos de OneDrive                            | Automático                                    | Deja datos personales abiertos: descartado |

**Cómo se verifica quién llama al Worker.** El navegador envía el token de sesión de Firebase. El
Worker valida la firma del token (claves públicas de Google, audiencia `sigecat-7c6ec`) y, con ese
mismo token, lee por la API REST de Firestore el perfil del usuario y el expediente. Así las
**reglas de Firestore siguen siendo la única fuente de permisos**: si el usuario no puede leer el
expediente, el Worker tampoco. No se guarda ninguna credencial de Firebase en Cloudflare.

**Quién guarda el resultado.** El Worker escribe el análisis y su historial en Firestore con el
token del usuario (un solo `commit` de la API REST), sujeto a las mismas reglas. Así el
navegador solo recibe el id del análisis y lo lee de Firestore como cualquier otro dato. Limitación aceptada:
un usuario con acceso podría escribir un "análisis" a mano con su token; no tiene efecto sobre el
expediente y queda con su nombre.

**Cómo pasa el PDF sin gastar CPU.** El navegador envía el PDF como cuerpo binario. El Worker lo
reenvía como flujo a la Files API de Anthropic (sin leerlo entero), usa el `file_id` en la
consulta y **borra el archivo** al terminar. Para las preguntas de seguimiento no se reenvía el
PDF: el análisis incluye la transcripción de la petición y se usa esa.

## Funcionamiento

### Fase 0: preparación (hecha por Juan José)

Cuenta de la Consola con 5 USD, espacio de trabajo **SIGECAT** con límite de 10 USD al mes,
clave `sigecat-worker` (guardada fuera de OneDrive) y cuenta gratuita de Cloudflare.

### Fase 1: el Worker (`worker/` en el repositorio)

Funciones:

| Ruta           | Quién                               | Qué hace                                                           |
| -------------- | ----------------------------------- | ------------------------------------------------------------------ |
| `/analizar`    | Quien puede gestionar el expediente | PDF + id del expediente → análisis guardado en el expediente       |
| `/preguntar`   | Quien puede gestionar el expediente | Pregunta sobre un análisis → respuesta guardada en su conversación |
| `/transcribir` | Usuario operativo                   | PDF de una plantilla → texto (no se guarda en el Worker)           |
| `/anonimizar`  | Usuario operativo                   | Texto de un ejemplo → mismo texto sin datos personales             |

- Solo acepta solicitudes desde `https://juanjosexg23.github.io` y el servidor local de
  desarrollo (CORS).
- **Límite diario por usuario** (configurable; por defecto 20 análisis y 60 preguntas), contado en
  Cloudflare KV (gratuito). Al llegar al límite, mensaje claro con la hora de reinicio.
- Modelo y esfuerzo los lee de `configuracion/asistenteIA`. Por defecto **Claude Sonnet 5.5**;
  el Administrador puede cambiar a **Claude Opus 5.5** tras el piloto. Respaldo automático del
  servidor si el modelo declina una consulta (`fallbacks: "default"`).
- El análisis sale en formato estructurado (esquema JSON validado), no como texto libre.
- Las instrucciones base y el manual van primero y con caché de una hora, para que las consultas
  seguidas cuesten menos.
- La clave se carga con `npx wrangler secret put ANTHROPIC_API_KEY`, que Juan José ejecuta en su
  terminal. Nunca pasa por el chat ni por el repositorio.

### Fase 2: el asistente en el expediente

Una tarjeta **Asistente IA** en el detalle del expediente, debajo del resumen:

- **Sin análisis**: texto breve de qué hace y botón **Analizar petición**. El diálogo pide el PDF
  (recordando que es el mismo de OneDrive), muestra el nombre y tamaño, y avisa los límites
  (32 MB, 100 páginas).
- **Mientras analiza**: mensaje de progreso ("Leyendo la petición…") y aviso de no cerrar la
  ventana: el plan gratuito de Workers corta el trabajo poco después de que el navegador se
  desconecta, y un análisis interrumpido no se guarda (Anthropic sí lo cobra).
- **Resultado**, en secciones plegables: resumen, tipo y pretensiones, término sugerido con
  fundamento (comparado con el término del tipo de trámite del expediente; si no coinciden, se
  resalta), dependencia sugerida, faltantes, alertas y **borrador** con botón **Copiar**.
- Aviso fijo: "Sugerencia generada por IA. Revísala antes de usarla; la decisión es tuya."
- **Pregúntale al asistente**: caja de chat bajo el análisis, con preguntas rápidas ("¿Qué
  norma aplica?", "Hazlo más corto", "¿Qué documentos debo pedir?").
- **Calificar**: 👍/👎 y comentario opcional. Con 👎, opción **Enseñar la forma correcta**, que
  abre un aporte de tipo Corrección ya enlazado al expediente.
- **Analizar de nuevo**: crea un análisis nuevo; los anteriores quedan en una lista de versiones.
- Quien solo puede consultar el expediente (Directivo, Consulta, quien lo tuvo antes) ve los
  análisis y la conversación, pero no analiza ni pregunta.
- Historial del expediente: "Análisis IA" y "Pregunta al asistente IA", con el nombre de quien lo
  pidió.

### Fase 3: Zona de entrenamiento

Nueva entrada del menú **Entrenamiento IA** para Administrador, Coordinador y Funcionario.

- **Aportar**, con cuatro tipos:
  - **Plantilla**: subir Word (.docx; el texto se extrae en el navegador), subir PDF (lo
    transcribe `/transcribir`) o pegar texto. Nombre, cuándo se usa, campos variables entre
    corchetes (`[NOMBRE DEL SOLICITANTE]`) y enlace opcional de OneDrive al original.
  - **Ejemplo**: una respuesta real que quedó bien. Botón **Quitar datos personales**
    (`/anonimizar`) y revisión obligatoria antes de enviar.
  - **Criterio**: una regla en lenguaje sencillo ("si piden X, se responde Y citando Z").
  - **Corrección**: nace desde el expediente (Fase 2) con el análisis y lo correcto.
- **Mis aportes**: estado de cada uno (Pendiente, Aprobado, Devuelto con comentario).
- **Por revisar** (Administrador): aprobar, devolver con comentario o editar antes de aprobar.
- **Lo que sabe el asistente**: lista de lo aprobado, visible para todos; el Administrador puede
  desactivar un aporte (no se borra).
- **Configuración** (Administrador): modelo, límites diarios, instrucciones base, tamaño del
  manual y costo estimado por análisis, y espacio que ocupa el asistente en Firestore.
- **Tope del manual**: aviso desde unos 150.000 tokens y bloqueo de nuevas aprobaciones desde
  300.000, hasta depurar. Valores a ajustar en el piloto.

### Fase 4: piloto

Diez a veinte peticiones reales con Sonnet 5.5, comparar algunas con Opus 5.5, revisar costo real
en la Consola y calificaciones, y ajustar instrucciones base y manual.

### Fase 5 (después)

Opción B (lectura directa desde OneDrive) si sistemas la aprueba; análisis automático al crear.

## Modelo de datos

**`expedientes/{id}/analisisIA/{analisisId}`**: `resumen`, `tipoPeticion`, `pretensiones[]`,
`terminoSugerido { dias, fundamento }`, `dependenciaSugerida?`, `faltantes[]`, `alertas[]`,
`borrador`, `textoPeticion` (transcripción para las preguntas), `documentoNombre`, `modelo`,
`versionManual`, `uso { entrada, salida, cache }` (tokens), `solicitadoPor { uid, nombreCompleto }`,
`fecha`, `calificacion? { util, comentario?, uid, fecha }`. Solo se agrega; la calificación se
escribe una vez.

**`.../analisisIA/{analisisId}/mensajes/{mensajeId}`**: `autor` (`Funcionario` o `Asistente`),
`texto`, `uid`, `nombreCompleto`, `fecha`, `uso?`. Solo se agregan.

Leen: quien puede leer el expediente. Crean: quien puede gestionarlo (lo hace el Worker con su
token). Nadie edita ni borra, salvo la calificación una sola vez.

**`aportesIA/{id}`**: `tipo` (`Plantilla`, `Ejemplo`, `Criterio`, `Correccion`), `titulo`,
`cuandoSeUsa`, `contenido`, `enlaceOneDrive?`, `expedienteId?`, `analisisId?`, `estado`
(`Pendiente`, `Aprobado`, `Devuelto`, `Desactivado`), `autor { uid, nombreCompleto }`, `fecha`,
`revision? { uid, nombreCompleto, fecha, comentario? }`. Crea cualquier usuario operativo; edita
su autor mientras esté Pendiente o Devuelto; aprueba, devuelve y desactiva el Administrador. Lee
su autor, el Administrador y, si está aprobado, cualquier usuario operativo.

**`configuracion/asistenteIA`**: `modelo`, `esfuerzo`, `limiteAnalisisDiario`,
`limitePreguntasDiario`, `instruccionesBase`, `versionManual`, `partesManual`, `tokensManual`,
`fechaActualizacion`. **`manualIA/{parte}`**: el texto de todos los aportes aprobados, compilado
por partes de menos de 900 KB (límite de 1 MB por documento). Se recompila al aprobar o
desactivar un aporte, en el mismo lote. El Worker lee la configuración y las partes: unas pocas
lecturas por análisis sin importar cuántos aportes haya. Escribe solo el Administrador; leen los
usuarios operativos.

## Publicación

Orden: (1) publicar el Worker y cargar la clave, (2) `firebase deploy --only firestore:rules`,
(3) `push` del sitio con la dirección del Worker en la configuración de Vite. Las colecciones
nuevas no existen antes, así que no hay datos que migrar. Se actualizan `docs/arquitectura.md`,
`docs/modelo-de-datos.md`, `docs/cumplimiento-normativo.md` y la página de Ayuda.

## Pruebas

- `src/lib/`: permisos del asistente y de los aportes, validación de aportes, compilación del
  manual por partes, límites y textos del historial.
- `tests/firestore-rules.test.ts`: lectura y creación de análisis y mensajes según rol y
  participación; aportes por estado y rol; manual solo editable por el Administrador.
- `worker/`: verificación del token (válido, vencido, de otro proyecto), CORS, límite diario,
  esquema del análisis. Sin llamadas reales a la API en las pruebas.
- Prueba manual del piloto con PDF reales (texto y escaneado).

## Decisiones tomadas por Claude (revisar)

- Sonnet 5.5 como modelo inicial y Opus 5.5 como opción tras el piloto.
- El Worker escribe el resultado en Firestore con el token del usuario.
- Analizar y preguntar: quien puede gestionar el expediente; los demás con acceso solo leen.
- Límites diarios por defecto: 20 análisis y 60 preguntas por usuario.
- Word, PDF y texto pegado para plantillas (el formato actual de las plantillas no se confirmó).
- Tope del manual en 150.000 / 300.000 tokens, a ajustar en el piloto.

## Queda a criterio de quien construya

Diseño visual de la tarjeta y de la Zona de entrenamiento (con los componentes existentes),
librería para leer .docx en el navegador, nombres de rutas internas, textos exactos de las
instrucciones base (se redactan y se ajustan en el piloto).
