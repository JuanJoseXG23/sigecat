import type { QueryClient } from '@tanstack/react-query'

/** Consultas que cambian cuando se actúa sobre un expediente; se invalidan al guardar. */
export const EXPEDIENT_QUERIES = [
  'expedient',
  'expedient-history',
  'expedients',
  'historical-expedients',
  'filings',
  'documents-library',
  'calendar-deadlines',
]

/** Invalida todo lo que muestra datos de expedientes (listas, detalle, calendario, radicados). */
export function invalidateExpedientQueries(client: QueryClient): Promise<unknown> {
  return Promise.all(EXPEDIENT_QUERIES.map((key) => client.invalidateQueries({ queryKey: [key] })))
}
