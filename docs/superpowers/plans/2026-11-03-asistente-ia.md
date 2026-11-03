# Asistente IA y Zona de entrenamiento: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que el funcionario adjunte el PDF de un derecho de petición en el expediente y reciba un
análisis con borrador, converse sobre él, y que los funcionarios entrenen al asistente con
aportes que aprueba el Administrador.

**Architecture:** Un Worker de Cloudflare (`worker/`) guarda la clave de Anthropic, valida el token
de Firebase, lee y escribe Firestore por REST **con el token del usuario** (las reglas siguen
siendo la única fuente de permisos) y llama a Claude. La SPA llama al Worker y lee los resultados
de Firestore como cualquier otro dato. El manual del asistente es texto compilado en
`manualIA/{parte}` cada vez que el Administrador aprueba o desactiva un aporte.

**Tech Stack:** React 19 + TypeScript + TanStack Query + Firestore (existente); Cloudflare Workers

- `wrangler` + KV; `@anthropic-ai/sdk`, `jose`, `zod` en el Worker; `mammoth` (navegador, carga
  diferida) para leer .docx.

**Spec:** `docs/superpowers/specs/2026-11-03-asistente-ia-design.md`

## Global Constraints

- Rama `asistente-ia` en `C:\Users\juanj\OneDrive\Documentos\sigecat-limpio`. Nunca trabajar en la
  carpeta antigua `Documentos\SIGECAT`. No hacer `push` a `main` sin que Juan José lo pida (publica
  el sitio).
- Identificadores en inglés; campos de Firestore y textos de interfaz en español
  (`docs/arquitectura.md`).
- Capas: páginas → hooks → servicios; solo `src/services/` importa `firebase/firestore`.
- Permisos duplicados: cada regla en `src/lib/` y en `firestore.rules`, con pruebas en ambos.
- Pruebas con `node:test` + `node:assert/strict`, como `src/lib/*.test.ts`. Nuevos archivos de
  prueba de `src/lib/` y `src/features/**/` se agregan al script `test` de `package.json`.
- Nada se borra: análisis, mensajes y aportes solo se agregan o cambian de estado.
- La clave de Anthropic solo existe como secreto de Cloudflare (`ANTHROPIC_API_KEY`). Nunca en el
  repositorio, `.env*`, el chat ni el navegador.
- Modelos: `claude-sonnet-5-5` (por defecto) y `claude-opus-5-5`. Esfuerzo por defecto `medium`.
- Límites por defecto: 20 análisis y 60 preguntas por usuario por día (fecha de
  `America/Bogota`).
- PDF: hasta 32 MB y 100 páginas; solo `application/pdf`.
- Manual: aviso desde 150.000 tokens, bloqueo de aprobaciones desde 300.000; partes de menos de
  900.000 bytes UTF-8.
- Orígenes permitidos (CORS): `https://juanjosexg23.github.io` y `http://localhost:5173`.
- Aviso fijo en cada análisis: "Sugerencia generada por IA. Revísala antes de usarla; la
  decisión es tuya."
- Proyecto Firebase `sigecat-7c6ec`; Worker `sigecat-asistente` en
  `sigecat-girardota.workers.dev` (o el subdominio que tenga la cuenta).

## Review Focus

1. **PDF inválido** (no es PDF, protegido con contraseña, más de 32 MB o 100 páginas): mensaje
   claro y **sin gastar** créditos ni cupo diario cuando se detecta antes de llamar a Claude
   (Task 7).
2. **Sesión vencida o usuario desactivado** entre abrir el expediente y analizar: 401 con "Vuelve a
   iniciar sesión", sin llamar a Claude (Tasks 4 y 7).
3. **Respuesta del modelo inservible** (`refusal`, `max_tokens`, JSON que no valida): no se guarda
   nada, no se descuenta el cupo, mensaje "No se pudo analizar; intenta de nuevo" (Task 7).
4. **Expediente reasignado** a otra persona antes de pulsar Analizar: 403 antes de llamar a Claude
   (Task 7).
5. **Doble clic en Analizar o Enviar pregunta**: una sola solicitud; el botón queda deshabilitado
   mientras está pendiente (Task 9).

---

## Estructura de archivos

```
src/types/assistant.ts                 Tipos de análisis, mensajes, aportes, configuración
src/lib/assistant.ts (+ .test.ts)      Permisos, validación de preguntas, textos de historial, término
src/lib/training.ts (+ .test.ts)       Validación de aportes, compilación del manual, tokens y costo
src/services/assistant.service.ts      Llamadas al Worker y lecturas de análisis/mensajes
src/services/training.service.ts       Aportes, revisión, recompilación del manual, configuración
src/hooks/use-assistant.ts             Hooks de TanStack Query del asistente
src/hooks/use-training.ts              Hooks de la Zona de entrenamiento
src/features/assistant/                Tarjeta del expediente y sus piezas
src/features/training/                 Formularios y listas de la Zona de entrenamiento
src/pages/training-page.tsx            Página "Entrenamiento IA"
worker/                                Paquete independiente del Worker (package.json propio)
  wrangler.toml
  src/index.ts        Enrutador y CORS
  src/auth.ts         Verificación del token de Firebase
  src/firestore.ts    Cliente REST de Firestore con el token del usuario
  src/limits.ts       Cupo diario en KV
  src/claude.ts       Prompts, esquema y llamadas a Claude
  src/routes.ts       /analizar, /preguntar, /transcribir, /anonimizar
  test/*.test.ts
```

---

### Task 1: Dominio del asistente en `src/lib`

**Files:**

- Create: `src/types/assistant.ts`, `src/lib/assistant.ts`, `src/lib/assistant.test.ts`
- Modify: `package.json` (script `test`)

**Interfaces:**

- Produces (`src/types/assistant.ts`):
  - `AssistantModel = 'claude-sonnet-5-5' | 'claude-opus-5-5'`, `AssistantEffort = 'low' | 'medium' | 'high'`
  - `PetitionAnalysis { resumen: string; tipoPeticion: string; pretensiones: string[]; terminoSugerido: { dias: number; fundamento: string }; dependenciaSugerida?: string; faltantes: string[]; alertas: string[]; borrador: string }` (lo que devuelve el modelo)
  - `AnalysisRecord extends PetitionAnalysis { id; textoPeticion; documentoNombre; modelo: AssistantModel; versionManual: number; uso: TokenUsage; solicitadoPor: { uid; nombreCompleto }; fecha: Timestamp | null; calificacion?: AnalysisRating }`
  - `TokenUsage { entrada: number; salida: number; cache: number }`, `AnalysisRating { util: boolean; comentario?: string; uid: string; fecha: Timestamp | null }`
  - `AssistantMessage { id; autor: 'Funcionario' | 'Asistente'; texto; uid; nombreCompleto; fecha: Timestamp | null; uso?: TokenUsage }`
  - `AssistantConfig { modelo; esfuerzo; limiteAnalisisDiario; limitePreguntasDiario; instruccionesBase; versionManual; partesManual; tokensManual; fechaActualizacion: Timestamp | null }`
- Produces (`src/lib/assistant.ts`):
  - `ANALYSIS_ACTION = 'Análisis IA'`, `QUESTION_ACTION = 'Pregunta al asistente IA'`
  - `AI_DISCLAIMER` (texto de Global Constraints), `QUICK_QUESTIONS: readonly string[]` = `['¿Qué norma aplica?', 'Hazlo más corto', '¿Qué documentos debo pedir?']`
  - `DEFAULT_ASSISTANT_CONFIG: Omit<AssistantConfig, 'fechaActualizacion'>` (Sonnet 5.5, `medium`, 20, 60, `instruccionesBase: ''`, versión 0, 0 partes, 0 tokens)
  - `MIN_QUESTION_LENGTH = 3`, `MAX_QUESTION_LENGTH = 2000`, `getQuestionError(text: string): string | null`
  - `canUseAssistant(profile, expedient): boolean` — igual a `canManageExpedient` de `permissions.ts` (lo reutiliza)
  - `canRateAnalysis(profile, expedient, analysis: Pick<AnalysisRecord, 'calificacion'>): boolean` — `canUseAssistant` y sin calificación previa
  - `compareSuggestedTerm(suggestedDays: number, expedientDays?: number): 'igual' | 'distinto' | 'sin-termino'`
  - `describeAnalysis(documentName: string, model: AssistantModel): string` → `"Analizó «peticion.pdf» con Claude Sonnet 5.5"`
  - `describeQuestion(question: string): string` → la pregunta recortada a 200 caracteres con `…`

- [ ] **Step 1: Escribir las pruebas que fallan** en `src/lib/assistant.test.ts`:
  - `getQuestionError`: `'ok'` → error con "al menos 3"; `'¿Qué norma aplica?'` → `null`; `'x'.repeat(2001)` → error con "2000"; espacios en los extremos no cuentan.
  - `canUseAssistant`: con `anaExpedient`-like (`activo: true`, asignado a `ana`): Ana `true`, Luis (participó antes) `false`, Coordinador `true`, Directivo `false`, Consulta `false`, `null` `false`; finalizado (`activo: false`): Ana `false`, Administrador `true`.
  - `canRateAnalysis`: Ana sin calificación `true`; con `calificacion` existente `false`.
  - `compareSuggestedTerm(15, 15)` → `'igual'`; `(10, 15)` → `'distinto'`; `(15, undefined)` → `'sin-termino'`.
  - `describeAnalysis('peticion.pdf', 'claude-sonnet-5-5')` → `'Analizó «peticion.pdf» con Claude Sonnet 5.5'`; con Opus → `'… con Claude Opus 5.5'`.
  - `describeQuestion('x'.repeat(250))` tiene 201 caracteres y termina en `…`.
- [ ] **Step 2:** Agregar `src/lib/assistant.test.ts` al script `test` (ya cubierto por `src/lib/*.test.ts`; verificar). Ejecutar `npm test`. Esperado: FAIL, módulo no existe.
- [ ] **Step 3:** Implementar los tipos y funciones de Interfaces.
- [ ] **Step 4:** `npm test`. Esperado: PASS.
- [ ] **Step 5:** Commit `"Dominio del asistente IA: tipos, permisos y textos"`.

---

### Task 2: Dominio de la Zona de entrenamiento en `src/lib`

**Files:**

- Create: `src/lib/training.ts`, `src/lib/training.test.ts`
- Modify: `src/types/assistant.ts`

**Interfaces:**

- Produces (`src/types/assistant.ts`):
  - `CONTRIBUTION_TYPES = ['Plantilla', 'Ejemplo', 'Criterio', 'Correccion'] as const`, `ContributionType`
  - `CONTRIBUTION_STATUSES = ['Pendiente', 'Aprobado', 'Devuelto', 'Desactivado'] as const`, `ContributionStatus`
  - `Contribution { id; tipo; titulo; cuandoSeUsa; contenido; enlaceOneDrive?; expedienteId?; analisisId?; estado; autor: { uid; nombreCompleto }; fecha: Timestamp | null; revision?: { uid; nombreCompleto; fecha: Timestamp | null; comentario? } }`
  - `ContributionInput = Pick<Contribution, 'tipo' | 'titulo' | 'cuandoSeUsa' | 'contenido' | 'enlaceOneDrive' | 'expedienteId' | 'analisisId'>`
- Produces (`src/lib/training.ts`):
  - Límites: título 5–120, cuándo se usa 5–500, contenido 20–60.000 caracteres (sin extremos)
  - `getContributionError(input: ContributionInput): string | null` — valida límites; `enlaceOneDrive` opcional con `parseDocumentLink` de `src/lib/document-links.ts`; `Correccion` exige `expedienteId` y `analisisId`
  - `canReviewContributions(profile): boolean` — solo Administrador
  - `canEditContribution(profile, c: Pick<Contribution, 'autor' | 'estado'>): boolean` — autor con estado `Pendiente` o `Devuelto`, o Administrador
  - `extractPlaceholders(text: string): string[]` — textos entre corchetes, sin repetir, en orden de aparición
  - `estimateTokens(text: string): number` = `Math.ceil(text.length / 3.5)`
  - `MANUAL_WARNING_TOKENS = 150_000`, `MANUAL_BLOCK_TOKENS = 300_000`, `MAX_MANUAL_PART_BYTES = 900_000`
  - `getManualStatus(tokens: number): 'ok' | 'aviso' | 'bloqueado'`
  - `compileManual(approved: Contribution[]): { parts: string[]; tokens: number }` — orden: tipo (orden de `CONTRIBUTION_TYPES`), luego título; cada aporte como bloque `### {tipo}: {titulo}\nCuándo se usa: {cuandoSeUsa}\n\n{contenido}`; bloques separados por `\n\n---\n\n`; corta en partes por bytes UTF-8 (`new TextEncoder()`) sin partir un bloque salvo que un solo bloque supere el máximo
  - `estimateAnalysisCostUsd(manualTokens: number, model: AssistantModel): number` — supone escritura de caché de 1 h en cada análisis (2× precio de entrada) más 3.000 tokens de petición y 3.000 de salida. Precios por millón: Sonnet 5.5 entrada 2, salida 10; Opus 5.5 entrada 4, salida 20

- [ ] **Step 1: Pruebas que fallan** en `src/lib/training.test.ts`:
  - `getContributionError`: plantilla válida → `null`; título de 3 caracteres → error; contenido de 60.001 → error con "60000"; enlace `http://ejemplo.com` → mensaje de `document-links`; `Correccion` sin `analisisId` → error.
  - `canReviewContributions`: solo `Administrador` es `true`.
  - `canEditContribution`: autor con `Pendiente` y `Devuelto` `true`, con `Aprobado` `false`; Administrador `true` en `Aprobado`; otro Funcionario `false`.
  - `extractPlaceholders('Señor [NOMBRE], predio [NÚMERO PREDIAL]. [NOMBRE]')` → `['NOMBRE', 'NÚMERO PREDIAL']`.
  - `getManualStatus(149_999)` `'ok'`, `(150_000)` `'aviso'`, `(300_000)` `'bloqueado'`.
  - `compileManual`: dos aportes → una parte que contiene ambos títulos, Plantilla antes que Criterio; 3 aportes de 400.000 bytes → 3 partes, ninguna sobre 900.000 bytes; lista vacía → `{ parts: [], tokens: 0 }`; `tokens` igual a `estimateTokens` del texto unido.
  - `estimateAnalysisCostUsd(0, 'claude-sonnet-5-5')` ≈ `0.036` (3.000×2 + 3.000×10 por millón); `(100_000, 'claude-sonnet-5-5')` ≈ `0.436`; Opus el doble.
- [ ] **Step 2:** `npm test`. Esperado: FAIL.
- [ ] **Step 3:** Implementar según Interfaces.
- [ ] **Step 4:** `npm test`. Esperado: PASS.
- [ ] **Step 5:** Commit `"Dominio de la Zona de entrenamiento: aportes y manual"`.

---

### Task 3: Reglas de Firestore

**Files:**

- Modify: `firestore.rules`, `tests/firestore-rules.test.ts`

**Interfaces:**

- Consumes: límites de Tasks 1 y 2 (copiados a las reglas con comentario `// Mirrors … in src/lib/…`).
- Produces (reglas):
  - `expedientes/{id}/analisisIA/{analisisId}`: `get, list` si `canReadExpedient(expediente)`; `create` si `canManageExpedient(expediente)`, `solicitadoPor.uid == request.auth.uid`, `fecha == request.time`, claves `hasOnly` las de `AnalysisRecord` sin `calificacion`; `update` solo si `affectedKeys().hasOnly(['calificacion'])`, no había calificación, `calificacion.uid == request.auth.uid`, `calificacion.fecha == request.time`, `calificacion.util is bool` y `canManageExpedient`; `delete` nunca.
  - `.../analisisIA/{analisisId}/mensajes/{mensajeId}`: leer como el expediente; `create` si `canManageExpedient`, `uid == request.auth.uid`, `autor in ['Funcionario', 'Asistente']`, `texto` de 1 a 20.000, `fecha == request.time`; nunca `update`/`delete`.
  - `aportesIA/{id}`: `create` si `isOperationalUser()`, `autor.uid == request.auth.uid`, `estado == 'Pendiente'`, sin `revision`, `tipo` en la lista, longitudes de Task 2; `update` por el autor si el estado anterior es `Pendiente` o `Devuelto`, el nuevo es `Pendiente`, sin tocar `autor`, `fecha`, `revision`, `tipo`; `update` por el Administrador sin tocar `autor` ni `fecha`; `get, list` si es su autor, Administrador, o `estado == 'Aprobado'` e `isOperationalUser()`; `delete` nunca.
  - `manualIA/{parte}`: `get, list` si `isOperationalUser()`; `create, update` si `isAdministrator()`; `delete` nunca.
  - `configuracion/asistenteIA` queda cubierto por la regla existente de `configuracion`.

- [ ] **Step 1: Pruebas que fallan** en `tests/firestore-rules.test.ts` (reutilizan `users`, `as`, `anaExpedient`):
  - `'el análisis IA lo crea quien gestiona y lo lee quien ve el expediente'`: Ana crea en `e1` (con historial en el mismo lote) → éxito; Luis crea → falla; Directivo lee → éxito; Tesorería lee `e1` → falla.
  - `'el análisis no se edita salvo una calificación propia y única'`: Ana cambia `borrador` → falla; Ana agrega `calificacion` → éxito; segunda calificación → falla; borrar → falla.
  - `'los mensajes del asistente solo se agregan'`: Ana crea → éxito; actualizar o borrar → falla; Luis crea → falla.
  - `'un aporte lo crea cualquier usuario operativo como Pendiente'`: Ana crea `Pendiente` → éxito; crea `Aprobado` → falla; Directivo crea → falla; Ana con `autor.uid: 'luis'` → falla.
  - `'solo el Administrador aprueba; el autor corrige lo devuelto'`: Ana pasa su aporte a `Aprobado` → falla; Administrador lo aprueba → éxito; Ana edita un `Aprobado` → falla; Ana edita un `Devuelto` dejándolo `Pendiente` → éxito.
  - `'lo aprobado lo ven todos los operativos; lo pendiente, su autor y el Administrador'`: Luis lee aporte `Pendiente` de Ana → falla; Luis lee `Aprobado` → éxito; Consulta lee `Aprobado` → falla.
  - `'el manual lo escribe solo el Administrador'`: Ana escribe `manualIA/parte-0` → falla; Administrador → éxito; Ana lee → éxito; Consulta lee → falla.
- [ ] **Step 2:** `npm run test:rules`. Esperado: FAIL en las nuevas pruebas.
- [ ] **Step 3:** Escribir las reglas de Interfaces, con funciones auxiliares `isValidAnalysis()`, `isValidAssistantMessage()`, `isValidContribution(data)` siguiendo el estilo de `isValidNote`.
- [ ] **Step 4:** `npm run test:rules`. Esperado: PASS todas (nuevas y existentes).
- [ ] **Step 5:** Commit `"Reglas de Firestore del asistente IA y los aportes"`.

---

### Task 4: Worker: paquete, CORS, token y cupo diario

**Files:**

- Create: `worker/package.json`, `worker/tsconfig.json`, `worker/wrangler.toml`, `worker/src/index.ts`, `worker/src/auth.ts`, `worker/src/limits.ts`, `worker/test/auth.test.ts`, `worker/test/limits.test.ts`, `worker/test/cors.test.ts`, `worker/README.md`
- Modify: `.gitignore` (`worker/node_modules`, `worker/.wrangler`, `worker/.dev.vars`), `eslint.config.js` y `.prettierignore` si hace falta, `.github/workflows/*.yml` (paso `npm ci && npm test` en `worker/`)

**Interfaces:**

- `worker/package.json`: dependencias exactas `@anthropic-ai/sdk`, `jose`, `zod`; desarrollo `wrangler`, `typescript`, `@cloudflare/workers-types`, `tsx`. Scripts: `test` (`tsx --test test/*.test.ts`), `dev` (`wrangler dev`), `deploy` (`wrangler deploy`), `typecheck` (`tsc --noEmit`).
- `worker/tsconfig.json`: `"paths": { "@/*": ["../src/*"] }` e `include` de `src`, `test` y los archivos de `../src/lib` y `../src/types` que importe el Worker (Task 7), para que los tipos compartidos resuelvan el alias `@/`.
- `wrangler.toml`: `name = "sigecat-asistente"`, `main = "src/index.ts"`, `compatibility_date` actual, `[vars] FIREBASE_PROJECT_ID = "sigecat-7c6ec"`, `ALLOWED_ORIGINS = "https://juanjosexg23.github.io,http://localhost:5173"`, KV `LIMITS`.
- `Env { ANTHROPIC_API_KEY: string; FIREBASE_PROJECT_ID: string; ALLOWED_ORIGINS: string; LIMITS: KVNamespace }`
- `auth.ts`: `verifyFirebaseToken(token: string, projectId: string, jwks?: JWTVerifyGetKey): Promise<{ uid: string }>` con `jose.jwtVerify` (emisor `https://securetoken.google.com/<projectId>`, audiencia `<projectId>`, claves de `https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com` vía `createRemoteJWKSet`). Lanza `HttpError(401, 'Vuelve a iniciar sesión.')`.
- `HttpError extends Error { status: number }` en `index.ts` (o `errors.ts`), respuesta JSON `{ error: string }`.
- `index.ts`: `corsHeaders(origin: string | null, allowed: string[]): HeadersInit` (vacío si el origen no está permitido); responde `OPTIONS`; rechaza con 403 orígenes no permitidos.
- `limits.ts`: `bogotaDate(now: Date): string` (`yyyy-mm-dd` en `America/Bogota`); `checkLimit(kv, uid, kind: 'analisis' | 'pregunta', limit: number, now: Date): Promise<void>` lanza `HttpError(429, 'Llegaste al límite de hoy (N). Se reinicia a medianoche.')`; `countUse(kv, uid, kind, now): Promise<void>` incrementa la clave `${kind}:${uid}:${fecha}` con `expirationTtl` de 2 días. Se cuenta solo después de un resultado guardado (Review Focus 3).

- [ ] **Step 1: Pruebas que fallan:**
  - `auth.test.ts`: con un par de claves generado por `jose.generateKeyPair('RS256')` y `createLocalJWKSet`: token válido → `{ uid }`; vencido → 401; audiencia `otro-proyecto` → 401; sin `sub` → 401.
  - `limits.test.ts` (KV simulado en memoria): `bogotaDate(new Date('2026-11-04T03:00:00Z'))` → `'2026-11-03'`; 20 usos y `checkLimit(…, 20)` → 429 con "20"; 19 → pasa; la clave caduca (se pasa `expirationTtl: 172800`).
  - `cors.test.ts`: origen `https://juanjosexg23.github.io` → `Access-Control-Allow-Origin` igual; `https://otro.com` → sin cabecera y 403 en `POST`.
- [ ] **Step 2:** `cd worker && npm install && npm test`. Esperado: FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** `npm test && npm run typecheck`. Esperado: PASS.
- [ ] **Step 5:** Commit `"Worker del asistente: CORS, verificación de sesión y cupo diario"`.

---

### Task 5: Worker: Firestore por REST con el token del usuario

**Files:**

- Create: `worker/src/firestore.ts`, `worker/test/firestore.test.ts`

**Interfaces:**

- `toFirestoreFields(data: Record<string, unknown>): Record<string, FirestoreValue>` y `fromFirestoreFields(fields): Record<string, unknown>` (string, number entero/decimal, boolean, null, array, map, timestamp).
- `class FirestoreClient { constructor(projectId: string, idToken: string, fetchFn = fetch); getDocument(path: string): Promise<Record<string, unknown> | null>; listDocuments(collectionPath: string, pageSize?: number): Promise<Array<{ id: string; data: Record<string, unknown> }>>; commit(writes: CommitWrite[]): Promise<void> }`
- `CommitWrite = { create: { path: string; data: Record<string, unknown>; serverTimestampFields: string[] } }` → traduce a `update` con `currentDocument: { exists: false }` y `updateTransforms` `setToServerValue: 'REQUEST_TIME'` (permite rutas como `calificacion.fecha`).
- Errores: 401/403 de Firestore → `HttpError(403, 'No tienes acceso a este expediente.')`; 404 → `null` en `getDocument`; otros → `HttpError(502, 'No fue posible comunicarse con la base de datos.')`.
- URL base: `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`. `Authorization: Bearer ${idToken}`.

- [ ] **Step 1: Pruebas que fallan** con `fetchFn` simulado: ida y vuelta de un objeto con todos los tipos; `getDocument` 404 → `null`; 403 → `HttpError` 403; `commit` envía `currentDocument.exists === false`, la transformación `fecha` y la cabecera `Authorization` con el token.
- [ ] **Step 2:** `npm test`. Esperado: FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** `npm test`. Esperado: PASS.
- [ ] **Step 5:** Commit `"Worker: cliente REST de Firestore con la sesión del usuario"`.

---

### Task 6: Worker: prompts, esquema y llamadas a Claude

**Files:**

- Create: `worker/src/claude.ts`, `worker/src/prompts.ts`, `worker/test/prompts.test.ts`

**Interfaces:**

- `prompts.ts`:
  - `DEFAULT_BASE_INSTRUCTIONS`: rol de asistente de la Secretaría de Hacienda de la Alcaldía de Girardota; marco de Ley 1755 de 2015, Ley 1437 de 2011 y Ley 1581 de 2012; nunca inventar normas ni números de acuerdos (si el manual no lo trae, decirlo en `alertas`); el borrador en español formal, con los campos variables entre corchetes; el plazo como días hábiles con fundamento.
  - `buildSystem(baseInstructions: string, manual: string): Anthropic.TextBlockParam[]` — bloque 1 instrucciones (`baseInstructions` o el valor por defecto si está vacío), bloque 2 `"# Manual de la Alcaldía\n\n" + manual` (o `"El manual aún no tiene aportes aprobados."`) con `cache_control: { type: 'ephemeral', ttl: '1h' }`.
  - `buildExpedientContext(expedient: Record<string, unknown>): string` — solo `numeroRadicado`, `tipoTramite`, `diasTermino`, `dependencia` (nombre), `asunto`, `fechaRadicado`, `clase`. No incluye solicitantes.
  - `buildQuestionMessages(analysis, history: Array<{ autor; texto }>, question: string): Anthropic.MessageParam[]` — primer mensaje de usuario con `textoPeticion` y el análisis en JSON; luego el historial alternado; al final la pregunta.
- `claude.ts`:
  - `PetitionAnalysisSchema` (zod) con los campos de `PetitionAnalysis` más `textoPeticion: string`.
  - `analyzePetition(client, opts: { model; effort; system; expedientContext: string; fileId: string }): Promise<{ analysis; usage: TokenUsage }>` — `client.beta.messages.parse` con `output_config: { format: zodOutputFormat(PetitionAnalysisSchema), effort }`, `max_tokens: 16000`, `betas: ['server-side-fallback-2026-07-01']`, `fallbacks: 'default'`; el contenido del usuario es `[{ type: 'document', source: { type: 'file', file_id } }, { type: 'text', text: contexto + instrucción }]`. Si `stop_reason` es `refusal` o `max_tokens`, o `parsed_output` es nulo → `HttpError(502, 'No se pudo analizar; intenta de nuevo.')`. Si el SDK instalado no acepta `fallbacks` en `parse`, usar `client.messages.parse` sin él y dejarlo anotado en `worker/README.md`.
  - `answerQuestion(client, opts: { model; effort; system; messages }): Promise<{ text: string; usage }>` — `max_tokens: 8000`, mismas reglas de `stop_reason`.
  - `transcribePdf(client, opts: { model; fileId }): Promise<string>` — transcripción literal, marcando con corchetes los espacios en blanco o líneas para rellenar.
  - `anonymizeText(client, opts: { model; text }): Promise<string>` — reemplaza nombres, cédulas, NIT, direcciones, teléfonos, correos, matrículas y números prediales por `[NOMBRE]`, `[DOCUMENTO]`, etc.; no cambia nada más.
  - `toUsage(usage): TokenUsage` — `entrada: input_tokens`, `salida: output_tokens`, `cache: cache_read_input_tokens + cache_creation_input_tokens`.

- [ ] **Step 1: Pruebas que fallan** (`prompts.test.ts`, sin red): `buildSystem('', '')` usa las instrucciones por defecto y el texto de manual vacío, con `ttl: '1h'` en el bloque 2; `buildExpedientContext` de un expediente con `solicitantes` no contiene el nombre ni el documento del solicitante; `buildQuestionMessages` con 2 mensajes previos alterna usuario/asistente y termina en la pregunta; `PetitionAnalysisSchema.safeParse` rechaza `terminoSugerido.dias: '15'`.
- [ ] **Step 2:** `npm test`. Esperado: FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** `npm test && npm run typecheck`. Esperado: PASS.
- [ ] **Step 5:** Commit `"Worker: prompts y llamadas a Claude con salida estructurada"`.

---

### Task 7: Worker: rutas y publicación

**Files:**

- Create: `worker/src/routes.ts`, `worker/test/routes.test.ts`
- Modify: `worker/src/index.ts`, `worker/README.md`

**Interfaces:**

- Consumes: Tasks 4–6; `canManageExpedient` importado de `../../src/lib/permissions` (solo importa tipos con `import type`; si el empaquetado falla, copiar la función con comentario `// Mirrors`).
- `handleAnalyze(request, env, deps)`: `POST /analizar?expedienteId=…&nombre=…`, cuerpo binario PDF.
  1. Token → uid (401). 2. `Content-Type` `application/pdf` y `Content-Length` ≤ 32 MB, y los primeros bytes `%PDF-` (400 con mensaje claro). 3. Lee `usuarios/{uid}` (activo, rol) y `expedientes/{id}` con el token; `canManageExpedient` o 403 `'Este expediente ya no está a tu cargo.'`. 4. `checkLimit`. 5. Lee `configuracion/asistenteIA` (o valores por defecto) y `manualIA/parte-0..n-1`. 6. Sube el PDF con `client.files.upload({ file: await toFile(request.body, nombre, { type: 'application/pdf' }) })`. 7. `analyzePetition`. 8. `commit` del análisis (`expedientes/{id}/analisisIA/{nuevoId}`) y del historial (`accion: 'Análisis IA'`, `detalle: describeAnalysis(...)`, `usuario: uid`). 9. `countUse`. 10. `client.files.delete(fileId)` en `finally`. Responde `{ analisisId }`.
  - Un error de la API por PDF de más de 100 páginas o protegido → 400 `'El PDF no se pudo leer: revisa que no tenga contraseña y tenga máximo 100 páginas.'`
- `handleAsk`: `POST /preguntar` JSON `{ expedienteId, analisisId, pregunta }` → valida `getQuestionError`, permisos y cupo `pregunta`; lee el análisis y sus mensajes (orden por `fecha`); `answerQuestion`; `commit` de dos mensajes (Funcionario y Asistente) y el historial `QUESTION_ACTION`; responde `{ ok: true }`.
- `handleTranscribe`: `POST /transcribir` PDF (mismas validaciones 1–2, perfil operativo activo, cupo `analisis`) → `{ texto }`; no escribe en Firestore.
- `handleAnonymize`: `POST /anonimizar` JSON `{ texto }` (≤ 60.000) → `{ texto }`; cupo `pregunta`.
- Las constantes compartidas (`ANALYSIS_ACTION`, `describeAnalysis`, `getQuestionError`) se importan de `../../src/lib/assistant` con la misma regla.

- [ ] **Step 1: Pruebas que fallan** en `routes.test.ts` con dependencias simuladas (`deps` = `{ verify, firestoreFactory, anthropic }`):
  - Sin token → 401 y Claude no se llama.
  - Usuario `activo: false` → 401.
  - Cuerpo que no empieza con `%PDF-` → 400, cupo sin cambios, Claude no se llama.
  - Expediente asignado a otra persona → 403 antes de subir el archivo.
  - Cupo agotado → 429.
  - Respuesta con `stop_reason: 'refusal'` → 502, no hay `commit`, cupo sin cambios, el archivo se borra.
  - Caso feliz → un `commit` con dos escrituras (análisis e historial), cupo +1, archivo borrado, respuesta `{ analisisId }`.
  - `/preguntar` con pregunta de 2 caracteres → 400.
- [ ] **Step 2:** `npm test`. Esperado: FAIL.
- [ ] **Step 3:** Implementar y conectar en `index.ts`.
- [ ] **Step 4:** `npm test && npm run typecheck`. Esperado: PASS.
- [ ] **Step 5:** Publicación (con Juan José en su terminal, en `worker/`): `npx wrangler login`; `npx wrangler kv namespace create LIMITS` y copiar el id a `wrangler.toml`; `npx wrangler secret put ANTHROPIC_API_KEY` (**Juan José pega la clave**, nadie más la ve); `npm run deploy`. Verificar con `curl -i -X OPTIONS -H "Origin: https://juanjosexg23.github.io" <url>/analizar` → 204 con la cabecera CORS, y `POST` sin token → 401.
- [ ] **Step 6: Medición de CPU.** Con `wrangler tail` abierto, analizar un PDF de prueba sin datos reales (desde `wrangler dev --remote` o la app local, Task 9) y anotar en `worker/README.md` el `cpuTime` reportado. Si supera 10 ms de forma repetida, detenerse y consultar a Juan José el plan pago de Workers (5 USD/mes).
- [ ] **Step 7:** Commit `"Worker: rutas del asistente y guía de publicación"`.

---

### Task 8: Servicio y hooks del asistente en la SPA

**Files:**

- Create: `src/services/assistant.service.ts`, `src/hooks/use-assistant.ts`
- Modify: `.env.production`, `.env.example` (`VITE_ASSISTANT_URL=https://sigecat-asistente.<subdominio>.workers.dev`), `src/vite-env.d.ts` si declara variables

**Interfaces:**

- `assistant.service.ts`:
  - `requestAnalysis(expedientId: string, file: File): Promise<string>` — `POST ${VITE_ASSISTANT_URL}/analizar?expedienteId=&nombre=` con `Authorization: Bearer ${await auth.currentUser.getIdToken()}` y el archivo como cuerpo; valida antes en el navegador tipo y tamaño (32 MB); en error lanza `Error(body.error)`.
  - `askAssistant(expedientId: string, analysisId: string, question: string): Promise<void>`
  - `transcribeTemplate(file: File): Promise<string>`, `anonymizeExample(text: string): Promise<string>`
  - `listAnalyses(expedientId: string): Promise<AnalysisRecord[]>` (más reciente primero), `listMessages(expedientId, analysisId): Promise<AssistantMessage[]>` (por `fecha` ascendente)
  - `rateAnalysis(expedientId, analysisId, rating: { util: boolean; comentario?: string }, uid: string): Promise<void>` — `updateDoc` con `calificacion.fecha: serverTimestamp()`
- `use-assistant.ts`: `useAnalyses(expedientId)`, `useAnalysisMessages(expedientId, analysisId)`, `useRequestAnalysis(expedientId)`, `useAskAssistant(expedientId, analysisId)`, `useRateAnalysis(expedientId)` — las mutaciones invalidan `['assistant', expedientId]` y el historial del expediente (misma clave que usa `useExpedientHistory`).

- [ ] **Step 1:** Implementar (sin pruebas unitarias: es la capa de servicios, como las demás; la lógica probada está en Tasks 1–2).
- [ ] **Step 2:** `npm run lint && npx tsc -b`. Esperado: sin errores.
- [ ] **Step 3:** Commit `"Servicio y hooks del asistente IA"`.

---

### Task 9: Tarjeta "Asistente IA" en el expediente

**Files:**

- Create: `src/features/assistant/assistant-card.tsx`, `analyze-dialog.tsx`, `analysis-view.tsx`, `assistant-chat.tsx`, `rating-bar.tsx`
- Modify: `src/pages/expedient-detail-page.tsx` (tarjeta debajo de `ExpedientSummary`)

**Interfaces:**

- Consumes: Task 1 (`canUseAssistant`, `canRateAnalysis`, `compareSuggestedTerm`, `AI_DISCLAIMER`, `QUICK_QUESTIONS`, `getQuestionError`), Task 8 (hooks).
- `AssistantCard({ expedient }: { expedient: Expedient })`.
- Produces para Task 11: `RatingBar` recibe `onTeach?: () => void`, que Task 11 conecta para abrir el aporte de Corrección.

Comportamiento (componentes existentes: `Card`, `Dialog`, `Button`, `Alert`, `EmptyState`, `LoadingState`, `useToast`, `Textarea`, iconos Lucide):

- Sin análisis: texto "Lee la petición y te sugiere cómo responderla." y botón **Analizar petición** (solo con `canUseAssistant`).
- `AnalyzeDialog`: selector de PDF, nombre y tamaño, recordatorio "Es el mismo PDF que subiste a OneDrive", límites (32 MB, 100 páginas). Mientras está pendiente: "Leyendo la petición…", aviso "No cierres esta ventana hasta que termine", botón deshabilitado y el diálogo no se cierra con Escape.
- `AnalysisView`: secciones plegables (resumen; tipo y pretensiones; término sugerido con fundamento, resaltado si `compareSuggestedTerm` es `'distinto'`, mostrando ambos valores; dependencia sugerida; faltantes; alertas; borrador con **Copiar** usando `navigator.clipboard.writeText` y toast). `AI_DISCLAIMER` siempre visible. Pie con modelo, quién lo pidió y fecha.
- Selector de versiones si hay más de un análisis; **Analizar de nuevo** abre el mismo diálogo.
- `AssistantChat`: mensajes en orden, botones de `QUICK_QUESTIONS`, caja de texto con `getQuestionError`; enviar deshabilitado mientras está pendiente.
- `RatingBar`: 👍/👎 y comentario opcional; tras calificar muestra la calificación; con 👎 aparece **Enseñar la forma correcta** (llama a `onTeach`).
- Quien no puede usar el asistente ve análisis y conversación, sin botones de acción.

- [ ] **Step 1:** Implementar los componentes.
- [ ] **Step 2:** `npm run lint && npm run format:check && npm test && npm run build`. Esperado: sin errores.
- [ ] **Step 3: Verificación en la app real** (skill `run`): `npm run dev` contra el Worker publicado, con un expediente de prueba asignado a una cuenta de prueba. Analizar un PDF de texto y uno escaneado sin datos reales; verificar resultado, historial con "Análisis IA", copiar borrador, pregunta rápida, calificación, doble clic en Analizar (una sola solicitud en la pestaña Red), y que Directivo solo lee.
- [ ] **Step 4:** Commit `"Tarjeta del asistente IA en el expediente"`.

---

### Task 10: Servicio de la Zona de entrenamiento y recompilación del manual

**Files:**

- Create: `src/services/training.service.ts`, `src/hooks/use-training.ts`

**Interfaces:**

- Consumes: Task 2 (`compileManual`, `getContributionError`, `getManualStatus`), tipos de Tasks 1–2.
- `createContribution(input: ContributionInput, author: { uid; nombreCompleto }): Promise<string>`
- `updateOwnContribution(id: string, input: ContributionInput): Promise<void>` — deja `estado: 'Pendiente'`
- `listMyContributions(uid)`, `listPendingContributions()`, `listApprovedContributions()`; cada consulta pide exactamente lo que las reglas permiten (`where('autor.uid', '==', uid)`, `where('estado', '==', 'Pendiente')` solo Administrador, `where('estado', '==', 'Aprobado')`).
- `reviewContribution(id: string, decision: 'Aprobado' | 'Devuelto' | 'Desactivado', reviewer: { uid; nombreCompleto }, comentario?: string, edited?: ContributionInput): Promise<void>` — para `Aprobado` y `Desactivado`: lee los aprobados, aplica el cambio en memoria, `compileManual`, y si el resultado es `'bloqueado'` al aprobar lanza `Error('El manual llegó a su tamaño máximo: desactiva aportes antes de aprobar más.')`; en un `writeBatch`: el aporte, `manualIA/parte-i` para cada parte, y `configuracion/asistenteIA` con `versionManual + 1`, `partesManual`, `tokensManual`, `fechaActualizacion`. `Devuelto` solo actualiza el aporte.
- `getAssistantConfig(): Promise<AssistantConfig>` (por defecto `DEFAULT_ASSISTANT_CONFIG`), `saveAssistantConfig(patch: Pick<AssistantConfig, 'modelo' | 'esfuerzo' | 'limiteAnalisisDiario' | 'limitePreguntasDiario' | 'instruccionesBase'>): Promise<void>`
- `estimateAssistantStorageBytes(): Promise<number>` — suma del tamaño de las partes del manual más una estimación de 20 KB por análisis registrado (`getCountFromServer` sobre `collectionGroup('analisisIA')`, solo Administrador; si las reglas no permiten el conteo, mostrar solo el tamaño del manual).
- `use-training.ts`: un hook por función; las mutaciones invalidan `['training']` y `['assistant-config']`.

- [ ] **Step 1:** Implementar.
- [ ] **Step 2:** `npm run lint && npx tsc -b && npm run test:rules`. Esperado: sin errores (si el conteo por `collectionGroup` necesita regla, agregarla y su prueba en `tests/firestore-rules.test.ts`).
- [ ] **Step 3:** Commit `"Servicio de la Zona de entrenamiento y recompilación del manual"`.

---

### Task 11: Página "Entrenamiento IA"

**Files:**

- Create: `src/pages/training-page.tsx`, `src/features/training/contribution-form.tsx`, `contribution-list.tsx`, `review-dialog.tsx`, `assistant-settings.tsx`, `docx-text.ts`
- Modify: `src/routes/navigation.ts` (entrada "Entrenamiento IA", `path: '/entrenamiento'`, icono `GraduationCap`, `roles: operationalRoles`, grupo `'Gestión'`), `src/routes/router.tsx` (carga diferida), `src/features/assistant/assistant-card.tsx` (conectar `onTeach`), `package.json` (`mammoth`, versión exacta)

**Interfaces:**

- `docx-text.ts`: `extractDocxText(file: File): Promise<string>` con `import('mammoth/mammoth.browser')` diferido y `extractRawText({ arrayBuffer })`.
- `ContributionForm({ initial?: Partial<ContributionInput>; onSaved: () => void })` — tipo; para Plantilla, tres pestañas: **Subir Word**, **Subir PDF** (`transcribeTemplate`), **Pegar texto**; el texto resultante siempre editable antes de enviar; muestra los campos de `extractPlaceholders`; para Ejemplo, botón **Quitar datos personales** (`anonymizeExample`) y casilla obligatoria "Revisé que no queden datos personales"; enlace OneDrive opcional.
- Pestañas de la página: **Aportar**, **Mis aportes** (estado y comentario de devolución; editar si `canEditContribution`), **Lo que sabe el asistente** (aprobados; el Administrador puede desactivar con `ConfirmDialog`), **Por revisar** y **Configuración** (solo `canReviewContributions`).
- `ReviewDialog`: ver, editar, aprobar, devolver con comentario obligatorio.
- `AssistantSettings`: modelo, esfuerzo, límites, instrucciones base (`Textarea`), tamaño del manual en tokens con `getManualStatus` (aviso visual), costo estimado por análisis con `estimateAnalysisCostUsd`, espacio aproximado en Firestore.
- Desde la tarjeta del expediente, **Enseñar la forma correcta** navega a `/entrenamiento?tipo=Correccion&expedienteId=…&analisisId=…` y el formulario se abre prellenado.

- [ ] **Step 1:** Implementar.
- [ ] **Step 2:** `npm run lint && npm run format:check && npm test && npm run build`. Esperado: sin errores; `mammoth` en un archivo aparte del paquete principal (revisar la salida de `vite build`).
- [ ] **Step 3: Verificación en la app real:** como Funcionario de prueba, aportar una plantilla desde .docx, otra desde PDF y un ejemplo anonimizado; como Administrador, devolver una con comentario, aprobar las otras, ver que `configuracion/asistenteIA.versionManual` sube y que un nuevo análisis registra esa `versionManual`; flujo de Corrección desde un 👎.
- [ ] **Step 4:** Commit `"Zona de entrenamiento del asistente IA"`.

---

### Task 12: Documentación, ayuda y publicación

**Files:**

- Modify: `docs/arquitectura.md` (diagrama y tabla con el Worker), `docs/modelo-de-datos.md` (colecciones nuevas), `docs/cumplimiento-normativo.md` (uso de IA: qué se envía a Anthropic, que no se usa para entrenar, retención limitada, aviso en la interfaz, validación pendiente por la Alcaldía), `src/pages/help-page.tsx` (sección "Asistente IA" y "Entrenamiento IA"), `README.md` (cómo publicar el Worker)

- [ ] **Step 1:** Escribir la documentación.
- [ ] **Step 2:** `npm run format:check && npm run build`. Esperado: sin errores.
- [ ] **Step 3:** Commit `"Documentación del asistente IA"`.
- [ ] **Step 4: Publicación, con autorización explícita de Juan José en cada paso:** (1) Worker ya publicado (Task 7); (2) `firebase deploy --only firestore:rules --project sigecat-7c6ec`; (3) fusionar `asistente-ia` en `main` y `push` (publica el sitio). Si el modo automático bloquea alguno, entregar el comando exacto.
- [ ] **Step 5: Piloto** (Fase 4 del diseño): dejar en `docs/superpowers/specs/2026-11-03-asistente-ia-design.md` una sección "Resultados del piloto" con costo real por análisis (Consola), calificaciones y ajustes, al terminar las 10–20 peticiones.
