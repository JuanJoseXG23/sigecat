import { Select } from '@/components/ui/select'
import { EXPEDIENT_STATUSES } from '@/types/expedient'

/** Estados de un expediente activo (los anteriores al archivo). */
export const ACTIVE_STATUSES = EXPEDIENT_STATUSES.slice(
  0,
  EXPEDIENT_STATUSES.indexOf('Archivo (Finalizado)'),
)

/** Filtro por estado de los expedientes activos; el valor vacío muestra todos. */
export function StatusFilter({
  value,
  onChange,
  className,
}: {
  value: string
  onChange: (value: string) => void
  className?: string
}) {
  return (
    <Select
      className={className}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      aria-label="Estado"
    >
      <option value="">Todos los estados</option>
      {ACTIVE_STATUSES.map((item) => (
        <option key={item}>{item}</option>
      ))}
    </Select>
  )
}
