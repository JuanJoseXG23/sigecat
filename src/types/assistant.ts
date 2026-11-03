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
  /** Partes de `manualIA` por sección: `general` y el id de cada tipo de trámite. */
  partesManual: Record<string, number>
  /** Lo que recibe el análisis más grande: lo general más la sección de tipo más grande. */
  tokensManual: number
  fechaActualizacion: Timestamp | null
}

export const CONTRIBUTION_TYPES = ['Plantilla', 'Ejemplo', 'Criterio', 'Correccion'] as const
export type ContributionType = (typeof CONTRIBUTION_TYPES)[number]

export const CONTRIBUTION_STATUSES = ['Pendiente', 'Aprobado', 'Devuelto', 'Desactivado'] as const
export type ContributionStatus = (typeof CONTRIBUTION_STATUSES)[number]

/** `aportesIA/{id}`: lo que un funcionario le enseña al asistente; nunca se borra. */
export interface Contribution {
  id: string
  tipo: ContributionType
  titulo: string
  cuandoSeUsa: string
  contenido: string
  /** Archivo original en OneDrive; en Firestore solo queda el texto. */
  enlaceOneDrive?: string
  /** Solo en las correcciones: el análisis que estaba mal. */
  expedienteId?: string
  analisisId?: string
  /** Tipos de trámite a los que aplica; sin ninguno, aplica a todos. */
  tiposTramite?: string[]
  estado: ContributionStatus
  autor: { uid: string; nombreCompleto: string }
  fecha: Timestamp | null
  revision?: { uid: string; nombreCompleto: string; fecha: Timestamp | null; comentario?: string }
}

export type ContributionInput = Pick<
  Contribution,
  | 'tipo'
  | 'titulo'
  | 'cuandoSeUsa'
  | 'contenido'
  | 'enlaceOneDrive'
  | 'expedienteId'
  | 'analisisId'
  | 'tiposTramite'
>
