import type { BadgeVariant } from '@/components/ui/badge'
import type { ContributionStatus, ContributionType } from '@/types/assistant'

export const TYPE_LABELS: Record<ContributionType, string> = {
  Plantilla: 'Plantilla',
  Ejemplo: 'Ejemplo',
  Criterio: 'Criterio',
  Correccion: 'Corrección',
}

export const TYPE_HELP: Record<ContributionType, string> = {
  Plantilla: 'Un modelo de respuesta que ya usan, con los datos variables entre corchetes.',
  Ejemplo: 'Una respuesta real que quedó bien, sin datos personales.',
  Criterio: 'Una regla en palabras sencillas: "si piden X, se responde Y citando Z".',
  Correccion: 'Lo que el asistente debió responder en un análisis que salió mal.',
}

export const STATUS_VARIANTS: Record<ContributionStatus, BadgeVariant> = {
  Pendiente: 'warning',
  Aprobado: 'success',
  Devuelto: 'destructive',
  Desactivado: 'default',
}
