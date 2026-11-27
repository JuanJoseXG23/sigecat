import type { Expedient, ExpedientStatus } from '@/types/expedient'
// Relativa: las pruebas corren con tsx, que no resuelve el alias @/ en importaciones de valor.
import { isFinalizedExpedient } from '../types/expedient'

/**
 * Una actuación se planea con el expediente que muestra la pantalla. Si mientras tanto otra
 * persona (u otra pestaña) lo hizo avanzar o lo cerró, guardar escribiría sobre un paso que ya
 * no es el suyo: se detiene antes y se pide revisar.
 */
export function getStaleStateError(
  current: Pick<Expedient, 'estado' | 'activo'> | null,
  expectedStatus?: ExpedientStatus,
): string | null {
  if (!current) return 'Expediente no encontrado.'
  if (isFinalizedExpedient(current)) return 'El expediente ya está cerrado.'
  if (expectedStatus && current.estado !== expectedStatus)
    return `El expediente cambió mientras lo tenías abierto (ahora está en «${current.estado}»). Revisa y vuelve a intentar.`
  return null
}
