import { canManageExpedient } from './permissions'
import type { AnalysisRecord, AssistantConfig, AssistantModel } from '@/types/assistant'
import type { Expedient } from '@/types/expedient'
import type { UserProfile } from '@/types/user'

/**
 * Asistente IA: lee el derecho de petición y sugiere cómo responderlo. Nunca actúa sobre el
 * expediente; cada análisis y cada pregunta quedan en el expediente y en su historial. El
 * Worker (`worker/`) importa estas mismas funciones.
 */
export const ANALYSIS_ACTION = 'Análisis IA'
export const QUESTION_ACTION = 'Pregunta al asistente IA'

export const AI_DISCLAIMER =
  'Sugerencia generada por IA. Revísala antes de usarla; la decisión es tuya.'

export const QUICK_QUESTIONS: readonly string[] = [
  '¿Qué norma aplica?',
  'Hazlo más corto',
  '¿Qué documentos debo pedir?',
]

export const DEFAULT_ASSISTANT_CONFIG: Omit<AssistantConfig, 'fechaActualizacion'> = {
  modelo: 'claude-sonnet-5-5',
  // Bajo por defecto: el razonamiento se cobra como respuesta, y para peticiones alcanza.
  esfuerzo: 'low',
  limiteAnalisisDiario: 20,
  limitePreguntasDiario: 60,
  instruccionesBase: '',
  versionManual: 0,
  partesManual: {},
  tokensManual: 0,
}

export const MODEL_NAMES: Record<AssistantModel, string> = {
  'claude-sonnet-5-5': 'Claude Sonnet 5.5',
  'claude-opus-5-5': 'Claude Opus 5.5',
}

export const MIN_QUESTION_LENGTH = 3
export const MAX_QUESTION_LENGTH = 2000

/** Error de la pregunta, o null si se puede enviar. */
export function getQuestionError(text: string): string | null {
  const value = text.trim()
  if (value.length < MIN_QUESTION_LENGTH)
    return `Escribe la pregunta (al menos ${MIN_QUESTION_LENGTH} caracteres).`
  if (value.length > MAX_QUESTION_LENGTH)
    return `La pregunta admite hasta ${MAX_QUESTION_LENGTH} caracteres.`
  return null
}

type Actor = Pick<UserProfile, 'uid' | 'rol'> | null
type ManagedExpedient = Pick<Expedient, 'funcionarioAsignado' | 'activo'> &
  Partial<Pick<Expedient, 'creadoPor'>>

/** Analiza y pregunta quien gestiona el expediente; quien solo lo consulta, solo lee. */
export function canUseAssistant(profile: Actor, expedient: ManagedExpedient): boolean {
  return canManageExpedient(profile, expedient)
}

export function canRateAnalysis(
  profile: Actor,
  expedient: ManagedExpedient,
  analysis: Pick<AnalysisRecord, 'calificacion'>,
): boolean {
  return !analysis.calificacion && canUseAssistant(profile, expedient)
}

/** El término sugerido frente al del expediente; si difieren, la interfaz lo resalta. */
export function compareSuggestedTerm(
  suggestedDays: number,
  expedientDays?: number,
): 'igual' | 'distinto' | 'sin-termino' {
  if (expedientDays === undefined) return 'sin-termino'
  return suggestedDays === expedientDays ? 'igual' : 'distinto'
}

/** Detalle del historial: "Analizó «peticion.pdf» con Claude Sonnet 5.5". */
export function describeAnalysis(documentName: string, model: AssistantModel): string {
  return `Analizó «${documentName}» con ${MODEL_NAMES[model]}`
}

const MAX_QUESTION_IN_HISTORY = 200

/** Detalle del historial: la pregunta, recortada para no llenar el historial. */
export function describeQuestion(question: string): string {
  const value = question.trim()
  return value.length > MAX_QUESTION_IN_HISTORY
    ? `${value.slice(0, MAX_QUESTION_IN_HISTORY)}…`
    : value
}
