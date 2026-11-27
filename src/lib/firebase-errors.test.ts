import assert from 'node:assert/strict'
import test from 'node:test'
import { describeError, getErrorCode } from './firebase-errors'

function firebaseError(code: string, message = 'Firebase: raw message'): Error {
  return Object.assign(new Error(message), { code, name: 'FirebaseError' })
}

test('traduce los códigos de Firebase a mensajes en español', () => {
  assert.equal(
    describeError(firebaseError('permission-denied'), 'x'),
    'No tienes permiso para ver o cambiar esta información.',
  )
  assert.equal(
    describeError(firebaseError('unavailable'), 'x'),
    'Sin conexión con el servidor; revisa tu red y vuelve a intentar.',
  )
  assert.equal(
    describeError(firebaseError('deadline-exceeded'), 'x'),
    'Sin conexión con el servidor; revisa tu red y vuelve a intentar.',
  )
  assert.match(describeError(firebaseError('resource-exhausted'), 'x'), /límite diario/)
  assert.match(describeError(firebaseError('failed-precondition'), 'x'), /índice/)
  assert.equal(
    describeError(firebaseError('unauthenticated'), 'x'),
    'La sesión expiró. Vuelve a iniciar sesión.',
  )
})

test('acepta el código con prefijo y objetos que no son Error', () => {
  assert.equal(getErrorCode({ code: 'firestore/unavailable' }), 'unavailable')
  assert.match(describeError({ code: 'permission-denied' }, 'x'), /No tienes permiso/)
})

test('respeta el mensaje de los errores propios y usa el respaldo en lo demás', () => {
  assert.equal(
    describeError(new Error('Selecciona el destinatario.'), 'x'),
    'Selecciona el destinatario.',
  )
  assert.equal(describeError(firebaseError('not-found'), 'Respaldo'), 'Respaldo')
  assert.equal(describeError('texto', 'Respaldo'), 'Respaldo')
  assert.equal(describeError(null, 'Respaldo'), 'Respaldo')
  assert.equal(describeError(new Error(''), 'Respaldo'), 'Respaldo')
})
