import assert from 'node:assert/strict'
import test from 'node:test'
import { HttpError } from '../src/errors'
import { FirestoreClient, fromFirestoreFields, toFirestoreFields } from '../src/firestore'

const BASE = 'https://firestore.googleapis.com/v1/projects/p/databases/(default)/documents'

/** fetch simulado que guarda las solicitudes y responde con lo indicado. */
function fakeFetch(status: number, body: unknown = {}) {
  const calls: Array<{ url: string; init?: RequestInit }> = []
  const fetchFn = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init })
    return Response.json(body, { status })
  }) as typeof fetch
  return { calls, fetchFn }
}

test('los datos van y vuelven con todos los tipos de Firestore', () => {
  const data = {
    texto: 'Hola',
    entero: 15,
    decimal: 0.5,
    si: true,
    nada: null,
    lista: ['a', 2],
    mapa: { uid: 'ana', dias: 10 },
    fecha: new Date('2026-11-03T15:00:00.000Z'),
  }
  const fields = toFirestoreFields(data)
  assert.deepEqual(fields.entero, { integerValue: '15' })
  assert.deepEqual(fields.decimal, { doubleValue: 0.5 })
  assert.deepEqual(fields.fecha, { timestampValue: '2026-11-03T15:00:00.000Z' })
  assert.deepEqual(fromFirestoreFields(fields), data)
})

test('un documento inexistente es null; sin permiso es 403', async () => {
  const missing = fakeFetch(404, { error: { status: 'NOT_FOUND' } })
  assert.equal(
    await new FirestoreClient('p', 'tok', missing.fetchFn).getDocument('expedientes/x'),
    null,
  )
  const denied = fakeFetch(403, { error: { status: 'PERMISSION_DENIED' } })
  await assert.rejects(
    new FirestoreClient('p', 'tok', denied.fetchFn).getDocument('expedientes/x'),
    (error) => error instanceof HttpError && error.status === 403,
  )
  const broken = fakeFetch(500)
  await assert.rejects(
    new FirestoreClient('p', 'tok', broken.fetchFn).getDocument('expedientes/x'),
    (error) => error instanceof HttpError && error.status === 502,
  )
})

test('lee un documento con el token del usuario', async () => {
  const { calls, fetchFn } = fakeFetch(200, {
    name: 'projects/p/databases/(default)/documents/usuarios/ana',
    fields: { activo: { booleanValue: true }, rol: { stringValue: 'Funcionario' } },
  })
  const data = await new FirestoreClient('p', 'tok', fetchFn).getDocument('usuarios/ana')
  assert.deepEqual(data, { activo: true, rol: 'Funcionario' })
  assert.equal(calls[0].url, `${BASE}/usuarios/ana`)
  assert.equal(new Headers(calls[0].init?.headers).get('Authorization'), 'Bearer tok')
})

test('lista una colección con su id', async () => {
  const { fetchFn } = fakeFetch(200, {
    documents: [
      {
        name: `projects/p/databases/(default)/documents/manualIA/parte-0`,
        fields: { texto: { stringValue: 'A' } },
      },
    ],
  })
  const docs = await new FirestoreClient('p', 'tok', fetchFn).listDocuments('manualIA')
  assert.deepEqual(docs, [{ id: 'parte-0', data: { texto: 'A' } }])
})

test('el commit crea sin sobrescribir y pone la hora del servidor', async () => {
  const { calls, fetchFn } = fakeFetch(200, {})
  await new FirestoreClient('p', 'tok', fetchFn).commit([
    {
      create: {
        path: 'expedientes/e1/historial/h1',
        data: { usuario: 'ana' },
        serverTimestampFields: ['fecha'],
      },
    },
  ])
  assert.equal(calls[0].url, `${BASE}:commit`)
  assert.equal(new Headers(calls[0].init?.headers).get('Authorization'), 'Bearer tok')
  const body = JSON.parse(String(calls[0].init?.body))
  assert.deepEqual(body.writes[0], {
    update: {
      name: 'projects/p/databases/(default)/documents/expedientes/e1/historial/h1',
      fields: { usuario: { stringValue: 'ana' } },
    },
    currentDocument: { exists: false },
    updateTransforms: [{ fieldPath: 'fecha', setToServerValue: 'REQUEST_TIME' }],
  })
})

test('si las reglas rechazan el guardado, el mensaje lo dice', async () => {
  const denied = fakeFetch(403, { error: { status: 'PERMISSION_DENIED' } })
  await assert.rejects(
    new FirestoreClient('p', 'tok', denied.fetchFn).commit([]),
    (error) => error instanceof HttpError && /No se pudo guardar/.test(error.message),
  )
})

test('el fetch de Workers se llama sin el cliente como `this`', async () => {
  // En Cloudflare, llamar a fetch con otro `this` lanza "Illegal invocation".
  const original = globalThis.fetch
  globalThis.fetch = function (this: unknown) {
    if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation')
    return Promise.resolve(Response.json({ fields: {} }))
  } as typeof fetch
  try {
    assert.deepEqual(await new FirestoreClient('p', 'tok').getDocument('usuarios/ana'), {})
  } finally {
    globalThis.fetch = original
  }
})
