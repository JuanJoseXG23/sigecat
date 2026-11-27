import { useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'

/** Parámetro de la URL con la página de la tabla de expedientes. */
export const PAGE_PARAM = 'p'

/**
 * Filtros guardados en la URL: sobreviven a recargar la página, a volver atrás desde un
 * expediente y se pueden compartir. Los cambios reemplazan la entrada del historial para no
 * llenarlo con cada tecla. Un valor vacío o null quita el parámetro.
 */
export function useUrlFilters() {
  const [params, setParams] = useSearchParams()
  const update = useCallback(
    (changes: Record<string, string | null>) =>
      setParams(
        (current) => {
          const next = new URLSearchParams(current)
          for (const [key, value] of Object.entries(changes)) {
            if (value) next.set(key, value)
            else next.delete(key)
          }
          return next
        },
        { replace: true },
      ),
    [setParams],
  )
  /** Cambia filtros y vuelve a la primera página. */
  const setFilters = useCallback(
    (changes: Record<string, string | null>) => update({ ...changes, [PAGE_PARAM]: null }),
    [update],
  )
  const page = Math.max(1, Number.parseInt(params.get(PAGE_PARAM) ?? '1', 10) || 1)
  const setPage = useCallback(
    (value: number) => update({ [PAGE_PARAM]: value > 1 ? String(value) : null }),
    [update],
  )
  return { params, update, setFilters, page, setPage }
}

/** Devuelve `value` si está entre las opciones permitidas; si no, ''. */
export function oneOf<T extends string>(value: string | null, options: readonly T[]): T | '' {
  return value && (options as readonly string[]).includes(value) ? (value as T) : ''
}
