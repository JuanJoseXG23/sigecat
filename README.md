# SIGECAT

Gestión Documental de la Secretaría de Hacienda y Desarrollo Económico de Girardota: registra,
asigna, controla términos y archiva los expedientes de sus siete áreas (Catastro, Cobro coactivo,
Impuestos, Fiscalización, Contabilidad, Tesorería y Presupuesto), con historial de cada actuación.

- [Arquitectura](docs/arquitectura.md): stack, carpetas, convenciones y publicación.
- [Flujo y permisos](docs/flujo-y-permisos.md): roles, estados, términos y correos.
- [Modelo de datos](docs/modelo-de-datos.md): colecciones de Firestore.
- [Cumplimiento normativo](docs/cumplimiento-normativo.md): datos personales, derecho de petición,
  transparencia, gestión documental y seguridad digital.
- **[EMERGENCIA: recuperar la base de datos](docs/EMERGENCIA-recuperacion.md)**: qué hacer si se
  pierden datos o el proyecto de Firebase.

## Inicio local

```powershell
npm install
npm run dev
```

Para probar sin tocar la base real, la app puede trabajar contra el emulador local (solo en
desarrollo; la versión publicada no lo incluye). En una terminal:

```powershell
firebase emulators:start --only firestore,auth --project demo-sigecat
```

y en otra:

```powershell
$env:VITE_USE_EMULATORS = 'true'; $env:VITE_FIREBASE_PROJECT_ID = 'demo-sigecat'
npm run dev
```

El emulador empieza vacío: para tener datos, cargue una copia y cree cuentas de prueba con el
SDK de administración apuntando al emulador (`FIRESTORE_EMULATOR_HOST=127.0.0.1:8181`,
`FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9199`).

## Inicializar o rotar usuarios

El seed requiere una cuenta de servicio de Firebase Admin que no debe subirse al repositorio.
Para crear cuentas que aún no existen, define la ruta y las contraseñas nuevas sólo en la sesión
actual de PowerShell:

```powershell
$env:FIREBASE_ADMIN_SERVICE_ACCOUNT_PATH = 'C:\ruta\segura\service-account.json'
$env:SIGECAT_SEED_ADMIN_PASSWORD = 'contraseña-nueva-y-segura'
$env:SIGECAT_SEED_COORDINATOR_PASSWORD = 'contraseña-nueva-y-segura'
$env:SIGECAT_SEED_OFFICIAL_1_PASSWORD = 'contraseña-nueva-y-segura'
$env:SIGECAT_SEED_OFFICIAL_2_PASSWORD = 'contraseña-nueva-y-segura'
npm run seed
```

El proceso es idempotente y conserva usuarios existentes. Para rotar explícitamente las
contraseñas de estas cuentas, define además:

```powershell
$env:SIGECAT_RESET_SEED_PASSWORDS = 'true'
npm run seed
```

Después de una rotación, invalida sesiones desde Firebase Authentication. Nunca guardes
contraseñas en archivos versionados, `.env.production` ni historial de terminal.

## Crear usuarios

Requiere la cuenta de servicio en `secrets/firebase-admin.json` (o en la ruta de
`FIREBASE_ADMIN_SERVICE_ACCOUNT_PATH`). Nadie elige ni ve la contraseña: el script imprime un enlace
de un solo uso para que la persona defina la suya.

```powershell
npm run user:create -- --nombre "Ana Pérez" --correo ana.perez@girardota.gov.co --cargo "Técnico Administrativo" --rol Funcionario --dependencia "Catastro"
```

Roles válidos: `Administrador`, `Coordinador`, `Funcionario`, `Directivo`, `Consulta`.

Áreas válidas para `--dependencia`: Catastro, Cobro coactivo, Impuestos, Fiscalización,
Contabilidad, Tesorería y Presupuesto. Es obligatoria para un Funcionario.

Si se necesita una contraseña inicial conocida (por ejemplo, para entregar la cuenta en
persona), agregue `--clave "..."` (mínimo 8 caracteres): no se imprime enlace. Entréguela solo a
la persona y no la guarde en archivos ni en el repositorio.

Si un perfil se modifica desde la consola de Firebase en vez de la página Usuarios, resincroniza
el directorio que usan los demás para elegir responsables:

```powershell
npm run users:sync-directory
```

## Migración a áreas de la Secretaría

Completa en los datos existentes el área (Catastro), los participantes de cada expediente y la
fecha de cierre de los cerrados antiguos ([diseño](docs/diseno-dependencias-y-permisos.md)).
Sin `--apply` solo muestra lo que haría; con `--apply` guarda antes en `backups/` los valores
anteriores y se puede deshacer con `--restore`. Lee todos los expedientes con su historial, lo
que cuenta para la cuota diaria de Firestore.

```powershell
npx tsx scripts/migrate-dependencies.ts            # simulación
npx tsx scripts/migrate-dependencies.ts --apply
npx tsx scripts/migrate-dependencies.ts --restore=backups/archivo.json
```

## Reglas de Firebase

Las reglas tienen pruebas contra el emulador de Firestore (proyecto de prueba `demo-sigecat`,
nunca el real). Requieren Java 21 o superior y Firebase CLI:

```powershell
npm run test:rules
```

`firestore.rules` exige un perfil activo para acceder a datos y aplica los permisos por rol
descritos en [Flujo y permisos](docs/flujo-y-permisos.md). Se despliegan aparte del sitio, después
de cada cambio:

```powershell
firebase deploy --only firestore:rules,firestore:indexes --project sigecat-7c6ec
```

## Asistente IA

El asistente de los expedientes y la Zona de entrenamiento usan un Worker de Cloudflare
(`worker/`) que guarda la clave de Anthropic. Se publica aparte del sitio; los pasos, la carga de la
clave y la medición de CPU están en [worker/README.md](worker/README.md). Orden al publicar un
cambio que toque ambos: Worker, reglas de Firestore y luego el sitio.

Para cargar aportes ya revisados al manual del asistente (por ejemplo, respuestas anteriores sin
datos personales) en `scripts/data/*.json`:

```powershell
npm run training:import -- --dry-run   # valida y muestra el tamaño del manual
npm run training:import                # carga scripts/data/aportes-iniciales.json y recompila
```

## Alertas de vencimiento por correo

Las alertas no usan Cloud Functions ni proveedores de pago. El archivo
`google-apps-script/Code.gs` se instala una sola vez en Google Apps Script y se ejecuta cada día
desde la cuenta de Google dueña del proyecto de Apps Script (hoy la de quien administra
SIGECAT; la Alcaldía usa Outlook, no Google Workspace). Envía únicamente a funcionarios activos que
el administrador haya habilitado en **Configuración → Alertas por correo**.

### Activación inicial

1. Inicie sesión con la cuenta de Google que enviará los correos y cree un proyecto en
   [Google Apps Script](https://script.google.com/home). Pegue el contenido de
   `google-apps-script/Code.gs` en `Code.gs` y de `google-apps-script/appsscript.json` en el
   manifiesto del proyecto (Configuración del proyecto → Mostrar archivo de manifiesto).
2. En **Configuración del proyecto → Propiedades del script**, agregue la propiedad
   `FIREBASE_PROJECT_ID` con el valor `sigecat-7c6ec`.
3. En Google Cloud Console, otorgue a esa misma cuenta el rol **Cloud Datastore User**
   en el proyecto `sigecat-7c6ec`. Así el script puede leer usuarios y expedientes y registrar que
   el aviso fue enviado; no se necesita una cuenta de servicio ni una llave privada.
4. En el editor de Apps Script, seleccione y ejecute `setupDailyDeadlineAlerts` (crea también los
   disparadores de cada 5 minutos para avisos de asignación y preguntas de la dirección). Google pedirá
   autorización para consultar Firestore, crear el disparador y enviar correo. El disparador se
   ejecutará aproximadamente entre las 08:00 y 09:00, hora de Colombia.
5. En SIGECAT, un administrador activa **Alertas por correo** y marca los funcionarios que deben
   recibirlas. El proceso respeta el umbral de días hábiles y evita repetir una alerta para el
   mismo responsable y fecha límite.

Para comprobar la conexión antes de habilitar destinatarios, ejecute manualmente
`sendTestDeadlineAlert` desde Apps Script. El correo de prueba se envía a la cuenta
que ejecuta el script y confirma también que puede consultar Firestore.

Para detener el proceso por completo, ejecute `disableDailyDeadlineAlerts` en Apps Script. Para
pausarlo sin eliminar el disparador, desactive **Alertas por correo** en SIGECAT.

## Copias de seguridad

El plan gratuito de Firebase no hace copias. `google-apps-script/Code.gs` guarda cada noche, entre
las 02:00 y las 03:00, todos los documentos de Firestore (incluido el historial) en un archivo
`.json.gz` dentro de la carpeta **SIGECAT copias de seguridad** del Drive de la cuenta que
ejecuta el script, y manda a la papelera las de más de 30 días. Usa el servicio DriveApp, que no
necesita habilitar APIs en Google Cloud; Google pide el permiso de Drive completo, pero el script
solo crea y manda a la papelera sus propios archivos `sigecat-*.json.gz` de esa carpeta.

### Activación

1. Pegue en Apps Script el `Code.gs` y el `appsscript.json` actuales (este último agrega el
   permiso de Drive).
2. Ejecute `backupFirestore` una vez a mano: Google pedirá autorizar el acceso a Drive y quedará
   la primera copia.
3. Ejecute `setupDailyBackup` para programarla cada noche. `disableDailyBackup` la detiene.

Cada copia lee todos los documentos, lo que cuenta para la cuota diaria de lecturas. Con decenas
de miles de expedientes conviene pasar al plan Blaze y usar las exportaciones administradas.

### Restaurar

Descargue la copia de Drive y simule primero:

```powershell
npx tsx scripts/restore-backup.ts --file=sigecat-2026-10-14_0200.json.gz
```

Muestra qué documentos faltan en la base y cuáles cambiaron después de la copia. `--apply` crea
solo los que faltan; `--overwrite` además devuelve los que cambiaron a como estaban. Nunca borra
documentos. `--collections=expedientes,historial` limita la restauración.

El procedimiento completo, incluida la restauración en un proyecto nuevo
(`--target-project`) y la recreación de cuentas con `scripts/rebuild-auth-users.ts`, está en la
[guía de emergencia](docs/EMERGENCIA-recuperacion.md).

### Copia fuera de la nube y simulacro

`npx tsx scripts/export-backup.ts --out=E:\copias-sigecat` saca en este equipo una copia con el
mismo formato (solo lee). Guárdela en un disco externo cifrado o una carpeta institucional
restringida, nunca en OneDrive personal: tiene datos personales.

Cada tres meses, compruebe que la copia reconstruye la base en el emulador (no toca nada real):

```powershell
$env:BACKUP_FILE = 'C:\recuperacion\sigecat-2026-10-14_0200.json.gz'
npm run drill
```
