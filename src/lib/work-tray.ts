import type { Expedient } from '@/types/expedient'

/**
 * Bandeja del Funcionario: lo que debe atender, es decir, lo que tiene asignado y lo que
 * registró mientras nadie lo tiene. Los demás roles ven todo lo activo.
 */
export function isInWorkTray(
  item: Pick<Expedient, 'funcionarioAsignado' | 'creadoPor'>,
  uid: string,
): boolean {
  return item.funcionarioAsignado ? item.funcionarioAsignado.uid === uid : item.creadoPor === uid
}
