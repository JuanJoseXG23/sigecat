/**
 * Qué pasa con el término al editar un expediente. La fecha límite solo se recalcula si cambia
 * lo que la define (fecha de radicado o tipo de trámite); corregir un teléfono o el asunto no la
 * mueve, aunque el tipo de trámite haya cambiado sus días o se haya desactivado después.
 */

export interface DeadlineSource {
  /** yyyy-mm-dd */
  entryDate: string
  typeId?: string
}

export interface CurrentDeadline extends DeadlineSource {
  /** Término guardado al registrar (días hábiles); los expedientes antiguos pueden no tenerlo. */
  responseDays?: number
  hasDeadline: boolean
}

export type DeadlineOnEdit =
  | { recalculate: false }
  /** typeChanged: el término sale del tipo nuevo; si no, del término guardado. */
  | { recalculate: true; typeChanged: boolean }

export function planDeadlineOnEdit(current: CurrentDeadline, next: DeadlineSource): DeadlineOnEdit {
  const typeChanged = (current.typeId ?? '') !== (next.typeId ?? '')
  if (typeChanged) return { recalculate: true, typeChanged: true }
  if (current.entryDate !== next.entryDate || !current.hasDeadline)
    return { recalculate: true, typeChanged: false }
  return { recalculate: false }
}

/** Días del término cuando no cambia el tipo: los guardados o, si no hay, los del tipo. */
export function getKeptResponseDays(
  current: Pick<CurrentDeadline, 'responseDays'>,
  typeResponseDays?: number,
): number | undefined {
  return current.responseDays ?? typeResponseDays
}
