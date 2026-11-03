import { HttpError } from './errors'

/** Lo que el cupo usa de KV; un KVNamespace lo cumple. */
export interface CounterStore {
  get(key: string): Promise<string | null>
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>
}

export type UsageKind = 'analisis' | 'pregunta'

const TWO_DAYS = 172_800
const LABELS: Record<UsageKind, string> = { analisis: 'análisis', pregunta: 'preguntas' }

/** `yyyy-mm-dd` en Colombia: el cupo se reinicia a medianoche de Bogotá. */
export function bogotaDate(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(now)
}

const keyFor = (uid: string, kind: UsageKind, now: Date) => `${kind}:${uid}:${bogotaDate(now)}`

async function used(store: CounterStore, key: string): Promise<number> {
  return Number((await store.get(key)) ?? 0)
}

export async function checkLimit(
  store: CounterStore,
  uid: string,
  kind: UsageKind,
  limit: number,
  now: Date,
): Promise<void> {
  if ((await used(store, keyFor(uid, kind, now))) >= limit)
    throw new HttpError(
      429,
      `Llegaste al límite de ${limit} ${LABELS[kind]} de hoy. Se reinicia a medianoche.`,
    )
}

/**
 * Suma un uso. Se llama solo cuando el resultado quedó guardado. KV no es atómico: dos
 * solicitudes al mismo tiempo pueden contar una sola vez, lo que es aceptable para un cupo.
 */
export async function countUse(
  store: CounterStore,
  uid: string,
  kind: UsageKind,
  now: Date,
): Promise<void> {
  const key = keyFor(uid, kind, now)
  await store.put(key, String((await used(store, key)) + 1), { expirationTtl: TWO_DAYS })
}
