import assert from 'node:assert/strict'
import test from 'node:test'
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose'
import { verifyFirebaseToken } from '../src/auth'
import { HttpError } from '../src/errors'

const PROJECT = 'sigecat-7c6ec'
const { privateKey, publicKey } = await generateKeyPair('RS256')
const jwks = createLocalJWKSet({
  keys: [{ ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' }],
})

function sign(claims: { sub?: string; aud?: string; exp?: string }) {
  const token = new SignJWT({})
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setIssuer(`https://securetoken.google.com/${PROJECT}`)
    .setAudience(claims.aud ?? PROJECT)
    .setIssuedAt()
    .setExpirationTime(claims.exp ?? '1h')
  if (claims.sub !== undefined) token.setSubject(claims.sub)
  return token.sign(privateKey)
}

async function rejects401(promise: Promise<unknown>) {
  await assert.rejects(promise, (error) => error instanceof HttpError && error.status === 401)
}

test('un token válido de Firebase identifica al usuario', async () => {
  assert.deepEqual(await verifyFirebaseToken(await sign({ sub: 'ana' }), PROJECT, jwks), {
    uid: 'ana',
  })
})

test('se rechaza el token vencido, de otro proyecto o sin usuario', async () => {
  await rejects401(verifyFirebaseToken(await sign({ sub: 'ana', exp: '-1m' }), PROJECT, jwks))
  await rejects401(verifyFirebaseToken(await sign({ sub: 'ana', aud: 'otro' }), PROJECT, jwks))
  await rejects401(verifyFirebaseToken(await sign({}), PROJECT, jwks))
  await rejects401(verifyFirebaseToken('no-es-un-token', PROJECT, jwks))
})
