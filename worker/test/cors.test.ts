import assert from 'node:assert/strict'
import test from 'node:test'
import { handle, type Env } from '../src/index'

const env = {
  ALLOWED_ORIGINS: 'https://sigecat.pages.dev,https://juanjosexg23.github.io,http://localhost:5173',
  FIREBASE_PROJECT_ID: 'sigecat-7c6ec',
} as Env

const request = (method: string, origin: string, path = '/analizar') =>
  new Request(`https://sigecat-asistente.example.workers.dev${path}`, {
    method,
    headers: { Origin: origin },
  })

const ok = async () => Response.json({ ok: true })

test('el preflight del sitio de SIGECAT recibe las cabeceras CORS', async () => {
  const response = await handle(request('OPTIONS', 'https://juanjosexg23.github.io'), env, {})
  assert.equal(response.status, 204)
  assert.equal(
    response.headers.get('Access-Control-Allow-Origin'),
    'https://juanjosexg23.github.io',
  )
  assert.match(response.headers.get('Access-Control-Allow-Headers') ?? '', /Authorization/)
})

test('el sitio en Cloudflare Pages también recibe CORS', async () => {
  const response = await handle(request('OPTIONS', 'https://sigecat.pages.dev'), env, {})
  assert.equal(response.status, 204)
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), 'https://sigecat.pages.dev')
})

test('otro origen no recibe cabeceras y se rechaza', async () => {
  const response = await handle(request('POST', 'https://otro.com'), env, { '/analizar': ok })
  assert.equal(response.status, 403)
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), null)
})

test('las rutas responden con CORS; lo desconocido es 404', async () => {
  const routed = await handle(request('POST', 'http://localhost:5173'), env, { '/analizar': ok })
  assert.equal(routed.status, 200)
  assert.equal(routed.headers.get('Access-Control-Allow-Origin'), 'http://localhost:5173')
  const missing = await handle(request('POST', 'http://localhost:5173', '/nada'), env, {})
  assert.equal(missing.status, 404)
})
