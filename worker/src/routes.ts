import {
  ANALYSIS_ACTION,
  DEFAULT_ASSISTANT_CONFIG,
  describeAnalysis,
  describeQuestion,
  getQuestionError,
  QUESTION_ACTION,
} from '../../src/lib/assistant'
import { canManageExpedient } from '../../src/lib/permissions'
import { GENERAL_SECTION } from '../../src/lib/training'
import type { AssistantConfig, AssistantModel, TokenUsage } from '../../src/types/assistant'
import type { Expedient } from '../../src/types/expedient'
import type { UserProfile } from '../../src/types/user'
import { bearerToken } from './auth'
import type { AnalysisOutput } from './claude'
import { HttpError } from './errors'
import type { FirestoreClient } from './firestore'
import type { Env, Route } from './index'
import { releaseUse, reserveUse, type CounterStore, type UsageKind } from './limits'
import { buildExpedientContext, buildQuestionMessages, buildSystem } from './prompts'
import type Anthropic from '@anthropic-ai/sdk'

/** Lo que las rutas necesitan de Claude; en producción lo implementa `ai.ts`. */
export interface AssistantAI {
  uploadPdf(body: ReadableStream<Uint8Array>, name: string): Promise<string>
  deleteFile(fileId: string): Promise<void>
  analyze(options: {
    model: AssistantModel
    effort: AssistantConfig['esfuerzo']
    system: Anthropic.Beta.BetaTextBlockParam[]
    expedientContext: string
    fileId: string
  }): Promise<{ analysis: AnalysisOutput; usage: TokenUsage }>
  answer(options: {
    model: AssistantModel
    effort: AssistantConfig['esfuerzo']
    system: Anthropic.Beta.BetaTextBlockParam[]
    messages: Anthropic.Beta.BetaMessageParam[]
  }): Promise<{ text: string; usage: TokenUsage }>
  transcribe(options: { model: AssistantModel; fileId: string }): Promise<string>
  anonymize(options: { model: AssistantModel; text: string }): Promise<string>
}

export interface Deps {
  verify(token: string, projectId: string): Promise<{ uid: string }>
  firestore(
    projectId: string,
    idToken: string,
  ): Pick<FirestoreClient, 'getDocument' | 'listDocuments' | 'commit'>
  ai(env: Env): AssistantAI
  limits(env: Env): CounterStore
  now(): Date
  newId(): string
}

const MAX_PDF_BYTES = 32 * 1024 * 1024
// El texto anonimizado sale completo: más de unos 40.000 caracteres no cabe en la respuesta.
const MAX_TEXT_LENGTH = 40_000
const OPERATIONAL_ROLES = ['Administrador', 'Coordinador', 'Funcionario']
const MANUAL_SEPARATOR = '\n\n---\n\n'
const SIGN_IN_AGAIN = 'Vuelve a iniciar sesión.'

type Profile = Pick<UserProfile, 'uid' | 'rol' | 'nombreCompleto'>

/** Sesión válida y perfil activo de un usuario operativo; si no, 401. */
async function authenticate(request: Request, env: Env, deps: Deps) {
  const token = bearerToken(request)
  const { uid } = await deps.verify(token, env.FIREBASE_PROJECT_ID)
  const db = deps.firestore(env.FIREBASE_PROJECT_ID, token)
  // Las reglas no dejan leer su perfil a una cuenta desactivada: eso también es "sin sesión".
  const data = await db.getDocument(`usuarios/${uid}`).catch((error: unknown) => {
    if (error instanceof HttpError && error.status === 403) throw new HttpError(401, SIGN_IN_AGAIN)
    throw error
  })
  if (!data || data.activo !== true) throw new HttpError(401, SIGN_IN_AGAIN)
  if (!OPERATIONAL_ROLES.includes(String(data.rol)))
    throw new HttpError(403, 'Tu rol no puede usar el asistente.')
  const profile: Profile = {
    uid,
    rol: data.rol as Profile['rol'],
    nombreCompleto: String(data.nombreCompleto ?? ''),
  }
  return { uid, db, profile }
}

/** El expediente, solo si quien llama lo gestiona; se revisa antes de gastar en Claude. */
async function managedExpedient(db: ReturnType<Deps['firestore']>, profile: Profile, id: string) {
  if (!id || id.includes('/')) throw new HttpError(400, 'Falta el expediente.')
  const expedient = await db.getDocument(`expedientes/${id}`)
  if (!expedient) throw new HttpError(404, 'El expediente no existe.')
  if (!canManageExpedient(profile, expedient as unknown as Expedient))
    throw new HttpError(403, 'Este expediente ya no está a tu cargo.')
  return expedient
}

async function loadConfig(db: ReturnType<Deps['firestore']>) {
  const stored = (await db.getDocument('configuracion/asistenteIA')) ?? {}
  return { ...DEFAULT_ASSISTANT_CONFIG, ...stored } as Omit<AssistantConfig, 'fechaActualizacion'>
}

/**
 * Lo general del manual más la sección del tipo de trámite del expediente. Una configuración
 * de antes de las secciones (`partesManual` numérico) se lee como `parte-0…n`.
 */
async function loadManual(
  db: ReturnType<Deps['firestore']>,
  parts: AssistantConfig['partesManual'] | number,
  procedureTypeId?: string,
): Promise<string> {
  const ids =
    typeof parts === 'number'
      ? Array.from({ length: parts }, (_, index) => `parte-${index}`)
      : [GENERAL_SECTION, procedureTypeId]
          .filter((key): key is string => Boolean(key) && Boolean(parts[key!]))
          .flatMap((key) => Array.from({ length: parts[key] }, (_, index) => `${key}-${index}`))
  const texts = await Promise.all(ids.map((id) => db.getDocument(`manualIA/${id}`)))
  return texts.map((part) => String(part?.texto ?? '')).join(MANUAL_SEPARATOR)
}

/**
 * Comprueba tipo, tamaño y la firma `%PDF-` mirando solo el primer fragmento, sin decodificar
 * el archivo. Ojo: el SDK (`toFile` en ai.ts) sí junta el PDF en memoria antes de subirlo; el
 * costo de CPU de eso se mide al publicar (worker/README.md).
 */
async function pdfBody(request: Request): Promise<ReadableStream<Uint8Array>> {
  const type = request.headers.get('Content-Type') ?? ''
  const size = Number(request.headers.get('Content-Length') ?? 0)
  if (!type.startsWith('application/pdf') || !request.body)
    throw new HttpError(400, 'Adjunta un archivo PDF.')
  if (!size || size > MAX_PDF_BYTES) throw new HttpError(400, 'El PDF debe pesar máximo 32 MB.')
  const reader = request.body.getReader()
  const first = await reader.read()
  const head = new TextDecoder().decode(first.value?.slice(0, 5))
  if (head !== '%PDF-') {
    await reader.cancel()
    throw new HttpError(400, 'El archivo no es un PDF válido.')
  }
  return new ReadableStream<Uint8Array>({
    start(controller) {
      if (first.value) controller.enqueue(first.value)
      if (first.done) controller.close()
    },
    async pull(controller) {
      const next = await reader.read()
      if (next.done) controller.close()
      else controller.enqueue(next.value)
    },
    cancel: (reason) => reader.cancel(reason),
  })
}

async function jsonBody(request: Request): Promise<Record<string, unknown>> {
  try {
    return (await request.json()) as Record<string, unknown>
  } catch {
    throw new HttpError(400, 'Solicitud inválida.')
  }
}

/** Sube el PDF, ejecuta `work` y borra el archivo de Anthropic pase lo que pase. */
async function withUploadedPdf<T>(
  ai: AssistantAI,
  body: ReadableStream<Uint8Array>,
  name: string,
  work: (fileId: string) => Promise<T>,
): Promise<T> {
  const fileId = await ai.uploadPdf(body, name)
  try {
    return await work(fileId)
  } finally {
    await ai.deleteFile(fileId).catch((error) => console.error('No se borró', fileId, error))
  }
}

export function createRoutes(deps: Deps): Record<string, Route> {
  /**
   * Aparta un uso del cupo antes de gastar en Claude (sin cupo, 429) y ejecuta `work`. Si Claude
   * o el guardado fallan, el uso se devuelve: solo cuenta lo que quedó entregado. Si KV falla al
   * devolverlo se registra y se relanza el error original.
   */
  async function withQuota<T>(
    env: Env,
    uid: string,
    kind: UsageKind,
    limit: number,
    work: () => Promise<T>,
  ): Promise<T> {
    const store = deps.limits(env)
    // La misma fecha al apartar y al devolver, aunque la solicitud cruce la medianoche.
    const now = deps.now()
    const reserved = await reserveUse(store, uid, kind, limit, now)
    try {
      return await work()
    } catch (error) {
      if (reserved)
        await releaseUse(store, uid, kind, now).catch((releaseError: unknown) =>
          console.error('No se devolvió el uso', releaseError),
        )
      throw error
    }
  }

  const analyze: Route = async (request, env) => {
    const { uid, db, profile } = await authenticate(request, env, deps)
    const url = new URL(request.url)
    const expedientId = url.searchParams.get('expedienteId') ?? ''
    const name = (url.searchParams.get('nombre') ?? '').trim().slice(0, 200) || 'peticion.pdf'
    const body = await pdfBody(request)
    const expedient = await managedExpedient(db, profile, expedientId)
    const config = await loadConfig(db)
    return withQuota(env, uid, 'analisis', config.limiteAnalisisDiario, async () => {
      const manual = await loadManual(
        db,
        config.partesManual,
        expedient.tipoTramiteId as string | undefined,
      )
      const system = buildSystem(config.instruccionesBase, manual)
      const ai = deps.ai(env)
      const { analysis, usage } = await withUploadedPdf(ai, body, name, (fileId) =>
        ai.analyze({
          model: config.modelo,
          effort: config.esfuerzo,
          system,
          expedientContext: buildExpedientContext(expedient),
          fileId,
        }),
      )
      const analysisId = deps.newId()
      await db.commit([
        {
          create: {
            path: `expedientes/${expedientId}/analisisIA/${analysisId}`,
            data: {
              ...analysis,
              documentoNombre: name,
              modelo: config.modelo,
              versionManual: config.versionManual,
              uso: usage,
              solicitadoPor: { uid, nombreCompleto: profile.nombreCompleto },
            },
            serverTimestampFields: ['fecha'],
          },
        },
        {
          create: {
            path: `expedientes/${expedientId}/historial/${deps.newId()}-ia`,
            data: {
              usuario: uid,
              accion: ANALYSIS_ACTION,
              detalle: describeAnalysis(name, config.modelo),
            },
            serverTimestampFields: ['fecha'],
          },
        },
      ])
      return Response.json({ analisisId: analysisId })
    })
  }

  const ask: Route = async (request, env) => {
    const { uid, db, profile } = await authenticate(request, env, deps)
    const body = await jsonBody(request)
    const question = String(body.pregunta ?? '')
    const questionError = getQuestionError(question)
    if (questionError) throw new HttpError(400, questionError)
    const expedientId = String(body.expedienteId ?? '')
    const analysisId = String(body.analisisId ?? '')
    const expedient = await managedExpedient(db, profile, expedientId)
    const config = await loadConfig(db)
    return withQuota(env, uid, 'pregunta', config.limitePreguntasDiario, async () => {
      if (!analysisId || analysisId.includes('/')) throw new HttpError(400, 'Falta el análisis.')
      const base = `expedientes/${expedientId}/analisisIA/${analysisId}`
      const analysis = await db.getDocument(base)
      if (!analysis) throw new HttpError(404, 'El análisis no existe.')
      const history = (await db.listDocuments(`${base}/mensajes`))
        .map(({ data }) => data)
        .sort(
          (a, b) =>
            Number(a.fecha ?? 0) - Number(b.fecha ?? 0) ||
            // Pregunta y respuesta se guardan juntas, con la misma hora: primero la pregunta.
            (a.autor === 'Funcionario' ? -1 : 1) - (b.autor === 'Funcionario' ? -1 : 1),
        )
        .map((data) => ({ autor: String(data.autor), texto: String(data.texto) }))
      const manual = await loadManual(
        db,
        config.partesManual,
        expedient.tipoTramiteId as string | undefined,
      )
      const system = buildSystem(config.instruccionesBase, manual)
      const { text, usage } = await deps.ai(env).answer({
        model: config.modelo,
        effort: config.esfuerzo,
        system,
        messages: buildQuestionMessages(analysis, history, question),
      })
      const author = { uid, nombreCompleto: profile.nombreCompleto }
      await db.commit([
        {
          create: {
            path: `${base}/mensajes/${deps.newId()}-p`,
            data: { autor: 'Funcionario', texto: question.trim(), ...author },
            serverTimestampFields: ['fecha'],
          },
        },
        {
          create: {
            path: `${base}/mensajes/${deps.newId()}-r`,
            data: { autor: 'Asistente', texto: text, ...author, uso: usage },
            serverTimestampFields: ['fecha'],
          },
        },
        {
          create: {
            path: `expedientes/${expedientId}/historial/${deps.newId()}-ia`,
            data: { usuario: uid, accion: QUESTION_ACTION, detalle: describeQuestion(question) },
            serverTimestampFields: ['fecha'],
          },
        },
      ])
      return Response.json({ ok: true })
    })
  }

  const transcribe: Route = async (request, env) => {
    const { uid, db } = await authenticate(request, env, deps)
    const name =
      (new URL(request.url).searchParams.get('nombre') ?? '').trim().slice(0, 200) ||
      'plantilla.pdf'
    const body = await pdfBody(request)
    const config = await loadConfig(db)
    return withQuota(env, uid, 'analisis', config.limiteAnalisisDiario, async () => {
      const ai = deps.ai(env)
      const text = await withUploadedPdf(ai, body, name, (fileId) =>
        ai.transcribe({ model: config.modelo, fileId }),
      )
      return Response.json({ texto: text })
    })
  }

  const anonymize: Route = async (request, env) => {
    const { uid, db } = await authenticate(request, env, deps)
    const text = String((await jsonBody(request)).texto ?? '')
    if (!text.trim() || text.length > MAX_TEXT_LENGTH)
      throw new HttpError(400, `Escribe el texto (máximo ${MAX_TEXT_LENGTH} caracteres).`)
    const config = await loadConfig(db)
    return withQuota(env, uid, 'pregunta', config.limitePreguntasDiario, async () => {
      const result = await deps.ai(env).anonymize({ model: config.modelo, text })
      return Response.json({ texto: result })
    })
  }

  return {
    '/analizar': analyze,
    '/preguntar': ask,
    '/transcribir': transcribe,
    '/anonimizar': anonymize,
  }
}
