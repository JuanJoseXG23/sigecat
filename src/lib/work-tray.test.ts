import assert from 'node:assert/strict'
import test from 'node:test'
import { isInWorkTray } from './work-tray'

const ana = { uid: 'ana', nombreCompleto: 'Ana' }

test('la bandeja muestra lo asignado y lo registrado sin responsable', () => {
  assert.equal(isInWorkTray({ funcionarioAsignado: ana, creadoPor: 'luis' }, 'ana'), true)
  assert.equal(isInWorkTray({ creadoPor: 'ana' }, 'ana'), true)
})

test('no muestra lo que ya pasó a otra persona aunque lo haya registrado', () => {
  assert.equal(isInWorkTray({ funcionarioAsignado: ana, creadoPor: 'luis' }, 'luis'), false)
  assert.equal(isInWorkTray({ creadoPor: 'luis' }, 'ana'), false)
})
