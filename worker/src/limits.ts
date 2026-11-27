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

/**
 * Aparta un uso antes de llamar a Claude: si ya no hay cupo lanza 429; si lo hay, suma de una vez,
 * para que varias solicitudes seguidas no pasen todas con la misma lectura. KV no es atómico: dos
 * solicitudes exactamente al mismo tiempo aún pueden leer el mismo valor, pero la ventana queda
 * en milisegundos y no en lo que tarda Claude. Si falla la escritura (el plan gratuito admite
 * 1.000 al día) se registra y devuelve `false`: el uso no quedó contado y no hay nada que devolver.
 */
export async function reserveUse(
  store: CounterStore,
  uid: string,
  kind: UsageKind,
  limit: number,
  now: Date,
): Promise<boolean> {
  const key = keyFor(uid, kind, now)
  const count = await used(store, key)
  if (count >= limit)
    throw new HttpError(
      429,
      `Llegaste al límite de ${limit} ${LABELS[kind]} de hoy. Se reinicia a medianoche.`,
    )
  try {
    await store.put(key, String(count + 1), { expirationTtl: TWO_DAYS })
    return true
  } catch (error) {
    console.error('No se contó el uso', error)
    return false
  }
}

/** Devuelve un uso apartado cuando no hubo resultado. Nunca baja de 0. */
export async function releaseUse(
  store: CounterStore,
  uid: string,
  kind: UsageKind,
  now: Date,
): Promise<void> {
  const key = keyFor(uid, kind, now)
  await store.put(key, String(Math.max(0, (await used(store, key)) - 1)), {
    expirationTtl: TWO_DAYS,
  })
}
