import { useQuery } from '@tanstack/react-query'
import { useCallback } from 'react'
import { isInWorkTray } from '@/lib/work-tray'
import { listExpedients } from '@/services/expedient.service'
import type { Expedient } from '@/types/expedient'
import type { UserRole } from '@/types/user'

/**
 * Comparte la consulta de Expedientes (misma clave): pasar de la Bandeja a Expedientes, o
 * invalidar tras una actuación, no vuelve a leer la colección dos veces.
 */
export function useWorkTray(role?: UserRole, uid?: string) {
  const participant = role === 'Funcionario' ? uid : undefined
  const select = useCallback(
    (items: Expedient[]) =>
      participant ? items.filter((item) => isInWorkTray(item, participant)) : items,
    [participant],
  )
  return useQuery({
    queryKey: ['expedients', participant ?? 'todos'],
    queryFn: () => listExpedients(participant),
    select,
    enabled: Boolean(role && uid),
  })
}
