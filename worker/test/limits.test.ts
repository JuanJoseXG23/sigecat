import assert from 'node:assert/strict'
import test from 'node:test'
import { HttpError } from '../src/errors'
import { bogotaDate, releaseUse, reserveUse, type CounterStore } from '../src/limits'

/** KV en memoria que recuerda el último `expirationTtl`. */
function memoryStore(options: { putFails?: boolean } = {}) {
  const values = new Map<string, string>()
  let lastTtl: number | undefined
  const store: CounterStore = {
    get: async (key) => values.get(key) ?? null,
    put: async (key, value, putOptions) => {
      if (options.putFails) throw new Error('KV put() limit exceeded for the day.')
      values.set(key, value)
      lastTtl = putOptions?.expirationTtl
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

test('apartar suma de una vez y al llegar al límite se rechaza con el número', async () => {
  const { store, values } = memoryStore()
  for (let i = 0; i < 20; i++)
    assert.equal(await reserveUse(store, 'ana', 'analisis', 20, NOW), true)
  assert.equal(values.get('analisis:ana:2026-11-03'), '20')
  await assert.rejects(
    reserveUse(store, 'ana', 'analisis', 20, NOW),
    (error) => error instanceof HttpError && error.status === 429 && /20/.test(error.message),
  )
  // El rechazo no suma.
  assert.equal(values.get('analisis:ana:2026-11-03'), '20')
  // Otra persona y otro tipo de uso llevan su propia cuenta.
  await reserveUse(store, 'luis', 'analisis', 20, NOW)
  await reserveUse(store, 'ana', 'pregunta', 20, NOW)
})

test('devolver un uso libera el cupo y nunca baja de 0', async () => {
  const { store, values } = memoryStore()
  await reserveUse(store, 'ana', 'analisis', 1, NOW)
  await releaseUse(store, 'ana', 'analisis', NOW)
  assert.equal(values.get('analisis:ana:2026-11-03'), '0')
  await reserveUse(store, 'ana', 'analisis', 1, NOW)
  await releaseUse(store, 'ana', 'analisis', NOW)
  await releaseUse(store, 'ana', 'analisis', NOW)
  await releaseUse(store, 'luis', 'pregunta', NOW)
  assert.equal(values.get('analisis:ana:2026-11-03'), '0')
  assert.equal(values.get('pregunta:luis:2026-11-03'), '0')
})

test('si KV no deja escribir, apartar no bloquea pero avisa que no contó', async () => {
  const { store } = memoryStore({ putFails: true })
  assert.equal(await reserveUse(store, 'ana', 'analisis', 20, NOW), false)
})

test('la cuenta caduca sola a los dos días', async () => {
  const { store, values, ttl } = memoryStore()
  await reserveUse(store, 'ana', 'pregunta', 20, NOW)
  assert.equal(values.get('pregunta:ana:2026-11-03'), '1')
  assert.equal(ttl(), 172_800)
  await releaseUse(store, 'ana', 'pregunta', NOW)
  assert.equal(ttl(), 172_800)
})
