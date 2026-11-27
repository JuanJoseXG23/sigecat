import type {
  ActuationFields,
  AssignedOfficial,
  Expedient,
  ExpedientStatus,
  WorkflowDocument,
  WorkflowDocumentType,
} from '@/types/expedient'
import { getCorrespondenceClass, type CorrespondenceClass } from './correspondence'
import { getFilingNumberError } from './filing-number'

/**
 * Reglas del flujo del expediente: qué exige cada paso y qué produce al continuar.
 * Es lógica pura y probada; la interfaz solo la muestra y los servicios la ejecutan.
 * docs/flujo-y-permisos.md describe estas mismas reglas para las personas.
 */

export const STANDARD_FLOW: ExpedientStatus[] = [
  'Recibido',
  'Asignado',
  'En respuesta',
  'Radicado de salida',
  'Archivo (Finalizado)',
]

export const TRANSFER_FLOW: ExpedientStatus[] = [
  'Recibido',
  'Asignado',
  'En respuesta',
  'Traslado por competencia',
  'Generar radicado de traslado',
  'Generar respuesta al ciudadano',
  'Radicar respuesta',
  'Archivo (Finalizado)',
]

/** 'noAction': correspondencia recibida que no requiere actuación; se cierra sin respuesta. */
export type ResponseChoice = 'response' | 'transfer' | 'change' | 'noAction'

/** Estado con el que se cierra la correspondencia que no requiere actuación. */
export const NO_ACTION_STATUS: ExpedientStatus = 'Sin actuación'

export interface StepDefinition {
  title: string
  requiresSignature: boolean
  /** Asignado: elegir responsable, salvo que se cierre sin actuación. */
  requiresAssignee: boolean
  /** En respuesta: responder, trasladar, cambiar de responsable o cerrar sin actuación. */
  offersChoice: boolean
  document?: { type: WorkflowDocumentType; description: string }
  requiresFiling: boolean
  /** Acción que queda en el historial cuando el paso registra un radicado. */
  filingAction?: string
}

const DEFAULT_STEP: StepDefinition = {
  title: 'Completar actuación',
  requiresSignature: false,
  requiresAssignee: false,
  offersChoice: false,
  requiresFiling: false,
}

const STEPS: Partial<Record<ExpedientStatus, Partial<StepDefinition>>> = {
  Recibido: {
    title: 'Confirmación de recepción',
    requiresSignature: true,
    document: {
      type: 'RECIBIDO',
      description: 'Este documento será obligatorio antes de continuar con el trámite.',
    },
  },
  Asignado: { title: 'Asignar expediente', requiresAssignee: true },
  'En respuesta': { title: 'Definir actuación', offersChoice: true },
  'Radicado de salida': {
    document: {
      type: 'RADICADO_SALIDA',
      description: 'Antes de finalizar, asocia el documento de respuesta radicada.',
    },
    requiresFiling: true,
    filingAction: 'Registró radicado de salida',
  },
  'Generar radicado de traslado': {
    document: {
      type: 'TRASLADO',
      description: 'Asocia el documento de traslado en OneDrive antes de continuar.',
    },
    requiresFiling: true,
    filingAction: 'Registró radicado de traslado',
  },
  'Radicar respuesta': {
    document: {
      type: 'RADICADO_SALIDA',
      description: 'Asocia la respuesta radicada antes de finalizar el expediente.',
    },
    requiresFiling: true,
    filingAction: 'Radicó respuesta al ciudadano',
  },
}

export function getFlow(expedient: Pick<Expedient, 'trasladoPorCompetencia'>): ExpedientStatus[] {
  return expedient.trasladoPorCompetencia ? TRANSFER_FLOW : STANDARD_FLOW
}

export function getStepDefinition(status: ExpedientStatus): StepDefinition {
  return { ...DEFAULT_STEP, ...STEPS[status] }
}

/**
 * Pasos donde se puede cerrar como correspondencia sin actuación: al asignar (sin nombrar
 * responsable) y al definir la actuación. Antes, en Recibido, se exige el documento recibido.
 */
export function allowsNoAction(status: ExpedientStatus): boolean {
  return status === 'Asignado' || status === 'En respuesta'
}

const isNoAction = (status: ExpedientStatus, input: ActuationInput) =>
  input.choice === 'noAction' && allowsNoAction(status)

/** Lo que la persona diligencia en el diálogo de actuación. */
export interface ActuationInput {
  signed: boolean
  choice: ResponseChoice
  assignee?: AssignedOfficial
  destination: string
  reason: string
  filingNumber: string
  filingDate: string
  /** Fecha en que se envió el radicado; opcional en el flujo normal. */
  sentDate: string
  /** Pasos con radicado: compañero que proyectó y firmó, si no fue el responsable. */
  respondedBy?: AssignedOfficial
  notes: string
}

export const EMPTY_ACTUATION_INPUT: ActuationInput = {
  signed: false,
  choice: 'response',
  destination: '',
  reason: '',
  filingNumber: '',
  filingDate: '',
  sentDate: '',
  notes: '',
}

/**
 * Fechas contra las que se validan los radicados del paso (yyyy-mm-dd): la radicación de entrada
 * y hoy. Sin ellas no se valida ese límite (pruebas antiguas, datos incompletos).
 */
export interface DateContext {
  entryDate?: string
  today?: string
}

/** Primer dato pendiente de diligenciar en el paso, o null si está completo. */
function getMissingInput(
  status: ExpedientStatus,
  input: ActuationInput,
  correspondenceClass: CorrespondenceClass,
  dates: DateContext = {},
): string | null {
  const step = getStepDefinition(status)
  if (step.requiresSignature && !input.signed) return 'Confirma que el formato físico fue firmado.'
  if (isNoAction(status, input))
    return input.notes.trim().length < 5
      ? 'Explica en observaciones por qué no requiere actuación.'
      : null
  if (step.requiresAssignee && !input.assignee) return 'Selecciona el responsable.'
  if (step.offersChoice && input.choice === 'change' && !input.assignee)
    return 'Selecciona el nuevo responsable.'
  if (
    step.offersChoice &&
    input.choice === 'transfer' &&
    (!input.destination.trim() || !input.reason.trim())
  )
    return 'Indica la dependencia destino y el motivo del traslado.'
  if (step.requiresFiling && (!input.filingNumber.trim() || !input.filingDate))
    return 'Registra el número y la fecha de radicado.'
  if (step.requiresFiling) {
    const error = getFilingNumberError(
      input.filingNumber,
      input.filingDate,
      'salida',
      correspondenceClass,
    )
    if (error) return error
    if (dates.today && input.filingDate > dates.today)
      return 'La fecha del radicado no puede ser futura.'
    if (dates.entryDate && input.filingDate < dates.entryDate)
      return 'La fecha del radicado no puede ser anterior a la radicación del expediente.'
    if (input.sentDate && input.sentDate < input.filingDate)
      return 'La fecha de envío no puede ser anterior a la del radicado.'
    if (dates.today && input.sentDate && input.sentDate > dates.today)
      return 'La fecha de envío no puede ser futura.'
  }
  return null
}

/** Primer requisito pendiente del paso, o null si ya se puede continuar. */
export function getMissingRequirement(
  status: ExpedientStatus,
  input: ActuationInput,
  documents: Pick<WorkflowDocument, 'tipo'>[],
  correspondenceClass: CorrespondenceClass = 'Externa',
  dates: DateContext = {},
): string | null {
  const document = getStepDefinition(status).document
  if (document && !documents.some((item) => item.tipo === document.type))
    return 'Asocia el documento requerido en OneDrive.'
  return getMissingInput(status, input, correspondenceClass, dates)
}

export type Actuation =
  | { kind: 'assign'; assignee: AssignedOfficial; advanceTo?: ExpedientStatus }
  | { kind: 'transfer'; destination: string; reason: string }
  | {
      kind: 'complete'
      action: string
      detail: string
      nextStatus: ExpedientStatus
      fields: ActuationFields
      /** Compañero que respondió; el expediente queda a su nombre. */
      respondedBy?: AssignedOfficial
    }

/** Traduce el paso actual y lo diligenciado en la operación que se debe guardar. */
export function planActuation(
  expedient: Pick<Expedient, 'estado' | 'trasladoPorCompetencia' | 'funcionarioAsignado' | 'clase'>,
  input: ActuationInput,
  dates: DateContext = {},
): Actuation {
  const status = expedient.estado
  const missing = getMissingInput(status, input, getCorrespondenceClass(expedient), dates)
  if (missing) throw new Error(missing)
  const notes = input.notes.trim()

  if (isNoAction(status, input))
    return {
      kind: 'complete',
      action: 'Cerró sin actuación',
      detail: `Correspondencia recibida sin actuación. ${notes}`,
      nextStatus: NO_ACTION_STATUS,
      fields: {},
    }
  if (status === 'Recibido')
    return {
      kind: 'complete',
      action: 'Confirmó firma del formato físico',
      detail: notes || 'Formato físico firmado.',
      nextStatus: 'Asignado',
      fields: { formatoFisicoFirmado: true },
    }
  if (status === 'Asignado')
    return { kind: 'assign', assignee: input.assignee!, advanceTo: 'En respuesta' }
  if (status === 'En respuesta') {
    if (input.choice === 'change') return { kind: 'assign', assignee: input.assignee! }
    if (input.choice === 'transfer')
      return { kind: 'transfer', destination: input.destination, reason: input.reason }
    return {
      kind: 'complete',
      action: 'Seleccionó respuesta a usuario',
      detail: notes || 'Se inició la respuesta al ciudadano.',
      nextStatus: 'Radicado de salida',
      fields: {},
    }
  }

  const flow = getFlow(expedient)
  const nextStatus = flow[flow.indexOf(status) + 1]
  if (!flow.includes(status) || !nextStatus)
    throw new Error('El expediente no tiene una actuación pendiente.')
  const step = getStepDefinition(status)
  if (step.requiresFiling) {
    const number = input.filingNumber.trim()
    const respondedBy =
      input.respondedBy && input.respondedBy.uid !== expedient.funcionarioAsignado?.uid
        ? input.respondedBy
        : undefined
    return {
      kind: 'complete',
      action: step.filingAction!,
      detail: `Radicado ${number}. ${notes}`.trim(),
      nextStatus,
      fields: {
        numeroRadicadoActuacion: number,
        fechaRadicadoActuacion: input.filingDate,
        ...(input.sentDate ? { fechaEnvioActuacion: input.sentDate } : {}),
      },
      ...(respondedBy ? { respondedBy } : {}),
    }
  }
  return {
    kind: 'complete',
    action: 'Generó actuación del trámite',
    detail: notes || 'Actuación completada.',
    nextStatus,
    fields: {},
  }
}
