import assert from 'node:assert/strict'
import test from 'node:test'
import { getStaleStateError } from './expected-state'

test('se guarda si el expediente sigue en el paso que se veía', () => {
  assert.equal(getStaleStateError({ estado: 'En respuesta', activo: true }, 'En respuesta'), null)
  assert.equal(getStaleStateError({ estado: 'En respuesta', activo: true }), null)
})

test('se detiene si otra persona lo hizo avanzar o lo cerró', () => {
  assert.match(
    getStaleStateError({ estado: 'Radicado de salida', activo: true }, 'En respuesta')!,
    /ahora está en «Radicado de salida»/,
  )
  assert.equal(
    getStaleStateError({ estado: 'Archivo (Finalizado)', activo: false }, 'Radicado de salida'),
    'El expediente ya está cerrado.',
  )
  assert.equal(getStaleStateError(null, 'En respuesta'), 'Expediente no encontrado.')
})
