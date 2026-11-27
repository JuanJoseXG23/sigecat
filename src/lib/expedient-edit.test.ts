import assert from 'node:assert/strict'
import test from 'node:test'
import { getKeptResponseDays, planDeadlineOnEdit } from './expedient-edit'

const current = { entryDate: '2026-10-01', typeId: 't1', responseDays: 15, hasDeadline: true }

test('corregir otros datos no mueve la fecha límite', () => {
  assert.deepEqual(planDeadlineOnEdit(current, { entryDate: '2026-10-01', typeId: 't1' }), {
    recalculate: false,
  })
})

test('cambiar la fecha de radicado recalcula con el término guardado', () => {
  assert.deepEqual(planDeadlineOnEdit(current, { entryDate: '2026-10-02', typeId: 't1' }), {
    recalculate: true,
    typeChanged: false,
  })
  // Aunque el tipo hoy tenga otros días, se respeta el término con que se registró.
  assert.equal(getKeptResponseDays(current, 10), 15)
  // Un expediente antiguo sin término guardado usa el del tipo.
  assert.equal(getKeptResponseDays({}, 10), 10)
})

test('cambiar el tipo de trámite recalcula con el término del tipo nuevo', () => {
  assert.deepEqual(planDeadlineOnEdit(current, { entryDate: '2026-10-01', typeId: 't2' }), {
    recalculate: true,
    typeChanged: true,
  })
  assert.deepEqual(
    planDeadlineOnEdit(
      { ...current, typeId: undefined },
      { entryDate: '2026-10-01', typeId: 't2' },
    ),
    { recalculate: true, typeChanged: true },
  )
})

test('un expediente sin fecha límite la obtiene al editarlo', () => {
  assert.deepEqual(
    planDeadlineOnEdit(
      { ...current, hasDeadline: false },
      { entryDate: '2026-10-01', typeId: 't1' },
    ),
    { recalculate: true, typeChanged: false },
  )
})
