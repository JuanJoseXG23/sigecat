import type { Timestamp } from 'firebase/firestore'

export const ASSISTANT_MODELS = ['claude-sonnet-5-5', 'claude-opus-5-5'] as const
export type AssistantModel = (typeof ASSISTANT_MODELS)[number]

export const ASSISTANT_EFFORTS = ['low', 'medium', 'high'] as const
export type AssistantEffort = (typeof ASSISTANT_EFFORTS)[number]

/** Lo que devuelve el modelo al analizar un derecho de petición. */
export interface PetitionAnalysis {
  resumen: string
  tipoPeticion: string
  pretensiones: string[]
  /** Días hábiles con su fundamento normativo. */
  terminoSugerido: { dias: number; fundamento: string }
  dependenciaSugerida?: string
  faltantes: string[]
  alertas: string[]
  borrador: string
}

/** Tokens de una consulta; `cache` suma lectura y escritura de caché. */
export interface TokenUsage {
  entrada: number
  salida: number
  cache: number
}

export interface AnalysisRating {
  util: boolean
  comentario?: string
  uid: string
  fecha: Timestamp | null
}

/** `expedientes/{id}/analisisIA/{analisisId}`: solo se agrega; la calificación, una vez. */
export interface AnalysisRecord extends PetitionAnalysis {
  id: string
  /** Transcripción de la petición, para las preguntas de seguimiento sin reenviar el PDF. */
  textoPeticion: string
  documentoNombre: string
  modelo: AssistantModel
  versionManual: number
  uso: TokenUsage
  solicitadoPor: { uid: string; nombreCompleto: string }
  fecha: Timestamp | null
  calificacion?: AnalysisRating
}

/** `.../analisisIA/{analisisId}/mensajes/{mensajeId}`; el del Asistente lleva el uid de quien preguntó. */
export interface AssistantMessage {
  id: string
  autor: 'Funcionario' | 'Asistente'
  texto: string
  uid: string
  nombreCompleto: string
  fecha: Timestamp | null
  uso?: TokenUsage
}

/** `configuracion/asistenteIA`: solo el Administrador la cambia. */
export interface AssistantConfig {
  modelo: AssistantModel
  esfuerzo: AssistantEffort
  limiteAnalisisDiario: number
  limitePreguntasDiario: number
  instruccionesBase: string
  versionManual: number
  partesManual: number
  tokensManual: number
  fechaActualizacion: Timestamp | null
}
