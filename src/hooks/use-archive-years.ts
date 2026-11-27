import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useParticipantScope } from '@/hooks/use-participant-scope'
import { getYearOptions, parseYear } from '@/lib/periods'
import { getFirstYear } from '@/services/expedient.service'
import { getFirstFilingYear } from '@/services/filing.service'

type ArchiveField = 'fechaRadicado' | 'fechaCierre' | 'radicados'

/**
 * Año elegido en una lista de archivo (por defecto el actual) y cómo obtener los años para
 * elegir. Quien ve todo los saca de una lectura del registro más antiguo; el Funcionario, que
 * solo ve lo suyo, de sus propios datos: `yearsFor(años de sus registros)`.
 */
export function useArchiveYear(
  field: ArchiveField,
  /** Valor guardado fuera (p. ej. en la URL); sin él, el año vive en el estado del componente. */
  controlled?: { value: string | null; setValue: (value: string) => void },
) {
  const participant = useParticipantScope()
  const [localValue, setLocalValue] = useState(String(new Date().getFullYear()))
  const value = controlled ? (controlled.value ?? String(new Date().getFullYear())) : localValue
  const setValue = controlled ? controlled.setValue : setLocalValue
  const { data: firstYear } = useQuery({
    queryKey: ['first-year', field],
    queryFn: () => (field === 'radicados' ? getFirstFilingYear() : getFirstYear(field)),
    enabled: !participant,
    staleTime: 60 * 60 * 1000,
  })
  const yearsFor = (ownYears: number[]) =>
    getYearOptions(participant ? (ownYears.length ? Math.min(...ownYears) : undefined) : firstYear)
  return { value, setValue, year: parseYear(value), yearsFor, participant }
}
