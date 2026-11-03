import assert from 'node:assert/strict'
import test from 'node:test'
import { HttpError } from '../src/errors'
import { bogotaDate, checkLimit, countUse, type CounterStore } from '../src/limits'

/** KV en memoria que recuerda el último `expirationTtl`. */
function memoryStore() {
  const values = new Map<string, string>()
  let lastTtl: number | undefined
  const store: CounterStore = {
    get: async (key) => values.get(key) ?? null,
    put: async (key, value, options) => {
      values.set(key, value)
      lastTtl = options?.expirationTtl
    },
  }
  return { store, values, ttl: () => lastTtl }
}

const NOW = new Date('2026-11-04T03:00:00Z')

test('el día se cuenta con la hora de Colombia', () => {
  // 3 a. m. UTC del 4 son las 10 p. m. del 3 en Bogotá.
  assert.equal(bogotaDate(NOW), '2026-11-03')
  assert.equal(bogotaDate(new Date('2026-11-04T05:00:00Z')), '2026-11-04')
})

test('al llegar al límite del día se rechaza con el número', async () => {
  const { store } = memoryStore()
  for (let i = 0; i < 19; i++) await countUse(store, 'ana', 'analisis', NOW)
  await checkLimit(store, 'ana', 'analisis', 20, NOW)
  await countUse(store, 'ana', 'analisis', NOW)
  await assert.rejects(
    checkLimit(store, 'ana', 'analisis', 20, NOW),
    (error) => error instanceof HttpError && error.status === 429 && /20/.test(error.message),
  )
  // Otra persona y otro tipo de uso llevan su propia cuenta.
  await checkLimit(store, 'luis', 'analisis', 20, NOW)
  await checkLimit(store, 'ana', 'pregunta', 20, NOW)
})

test('la cuenta caduca sola a los dos días', async () => {
  const { store, values, ttl } = memoryStore()
  await countUse(store, 'ana', 'pregunta', NOW)
  assert.equal(values.get('pregunta:ana:2026-11-03'), '1')
  assert.equal(ttl(), 172_800)
})
