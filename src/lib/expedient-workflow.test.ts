import assert from 'node:assert/strict'
import test from 'node:test'
import {
  EMPTY_ACTUATION_INPUT,
  getFlow,
  getMissingRequirement,
  planActuation,
  STANDARD_FLOW,
  TRANSFER_FLOW,
  type ActuationInput,
} from './expedient-workflow'
import type { ExpedientStatus } from '@/types/expedient'

const official = { uid: 'f1', nombreCompleto: 'Ana Pérez' }
const filing = { filingNumber: ' 20262000100 ', filingDate: '2026-10-02' }
const input = (values: Partial<ActuationInput> = {}): ActuationInput => ({
  ...EMPTY_ACTUATION_INPUT,
  ...values,
})
const standard = (estado: ExpedientStatus) => ({ estado, trasladoPorCompetencia: false })
const transfer = (estado: ExpedientStatus) => ({ estado, trasladoPorCompetencia: true })

test('el traslado por competencia cambia al flujo de traslado', () => {
  assert.equal(getFlow({ trasladoPorCompetencia: false }), STANDARD_FLOW)
  assert.equal(getFlow({ trasladoPorCompetencia: true }), TRANSFER_FLOW)
  assert.equal(getFlow({}), STANDARD_FLOW)
})

test('Recibido exige firma y documento recibido, y pasa a Asignado', () => {
  assert.equal(
    getMissingRequirement('Recibido', input({ signed: true }), []),
    'Asocia el documento requerido en OneDrive.',
  )
  assert.equal(
    getMissingRequirement('Recibido', input(), [{ tipo: 'RECIBIDO' }]),
    'Confirma que el formato físico fue firmado.',
  )
  assert.equal(
    getMissingRequirement('Recibido', input({ signed: true }), [{ tipo: 'RECIBIDO' }]),
    null,
  )
  assert.deepEqual(planActuation(standard('Recibido'), input({ signed: true })), {
    kind: 'complete',
    action: 'Confirmó firma del formato físico',
    detail: 'Formato físico firmado.',
    nextStatus: 'Asignado',
    fields: { formatoFisicoFirmado: true },
  })
})

test('Asignado asigna responsable y avanza a En respuesta', () => {
  assert.equal(getMissingRequirement('Asignado', input(), []), 'Selecciona el responsable.')
  assert.deepEqual(planActuation(standard('Asignado'), input({ assignee: official })), {
    kind: 'assign',
    assignee: official,
    advanceTo: 'En respuesta',
  })
})

test('En respuesta ofrece responder, trasladar o reasignar', () => {
  assert.equal(planActuation(standard('En respuesta'), input()).kind, 'complete')
  assert.equal(
    (planActuation(standard('En respuesta'), input()) as { nextStatus: string }).nextStatus,
    'Radicado de salida',
  )
  assert.equal(
    getMissingRequirement(
      'En respuesta',
      input({ choice: 'transfer', destination: 'Planeación' }),
      [],
    ),
    'Indica la dependencia destino y el motivo del traslado.',
  )
  assert.deepEqual(
    planActuation(
      standard('En respuesta'),
      input({ choice: 'transfer', destination: 'Planeación', reason: 'Competencia' }),
    ),
    { kind: 'transfer', destination: 'Planeación', reason: 'Competencia' },
  )
  assert.deepEqual(
    planActuation(standard('En respuesta'), input({ choice: 'change', assignee: official })),
    { kind: 'assign', assignee: official },
  )
  assert.throws(() => planActuation(standard('En respuesta'), input({ choice: 'change' })))
})

test('la correspondencia sin actuación se cierra en Asignado o En respuesta con motivo', () => {
  const noAction = input({ choice: 'noAction', notes: ' Copia para conocimiento ' })
  for (const status of ['Asignado', 'En respuesta'] as const) {
    assert.equal(
      getMissingRequirement(status, input({ choice: 'noAction' }), []),
      'Explica en observaciones por qué no requiere actuación.',
    )
    // En Asignado no exige responsable.
    assert.equal(getMissingRequirement(status, noAction, []), null)
    assert.deepEqual(planActuation(standard(status), noAction), {
      kind: 'complete',
      action: 'Cerró sin actuación',
      detail: 'Correspondencia recibida sin actuación. Copia para conocimiento',
      nextStatus: 'Sin actuación',
      fields: {},
    })
  }
  // En otros pasos la opción no aplica y sigue el flujo normal.
  assert.equal(
    (planActuation(standard('Recibido'), { ...noAction, signed: true }) as { nextStatus: string })
      .nextStatus,
    'Asignado',
  )
  assert.throws(() => planActuation(standard('Sin actuación'), noAction))
})

test('Radicado de salida exige radicado y finaliza sin tocar el radicado de entrada', () => {
  assert.equal(
    getMissingRequirement('Radicado de salida', input(), [{ tipo: 'RADICADO_SALIDA' }]),
    'Registra el número y la fecha de radicado.',
  )
  assert.deepEqual(planActuation(standard('Radicado de salida'), input(filing)), {
    kind: 'complete',
    action: 'Registró radicado de salida',
    detail: 'Radicado 20262000100.',
    nextStatus: 'Archivo (Finalizado)',
    fields: { numeroRadicadoActuacion: '20262000100', fechaRadicadoActuacion: '2026-10-02' },
  })
})

test('el radicado guarda la fecha de envío y quién respondió si fue otro compañero', () => {
  const colleague = { uid: 'f2', nombreCompleto: 'Luis Gómez' }
  const salida = { ...standard('Radicado de salida'), funcionarioAsignado: official }
  assert.equal(
    getMissingRequirement('Radicado de salida', input({ ...filing, sentDate: '2026-10-01' }), [
      { tipo: 'RADICADO_SALIDA' },
    ]),
    'La fecha de envío no puede ser anterior a la del radicado.',
  )
  const plan = planActuation(
    salida,
    input({ ...filing, sentDate: '2026-10-03', respondedBy: colleague }),
  ) as { fields: object; respondedBy?: object }
  assert.deepEqual(plan.fields, {
    numeroRadicadoActuacion: '20262000100',
    fechaRadicadoActuacion: '2026-10-02',
    fechaEnvioActuacion: '2026-10-03',
  })
  assert.deepEqual(plan.respondedBy, colleague)
  // Si quien respondió es el mismo responsable, no hay cambio.
  assert.equal(
    'respondedBy' in planActuation(salida, input({ ...filing, respondedBy: official })),
    false,
  )
})

test('la fecha del radicado no es futura ni anterior a la radicación', () => {
  const dates = { entryDate: '2026-10-01', today: '2026-10-05' }
  const missing = (values: Partial<ActuationInput>) =>
    getMissingRequirement(
      'Radicado de salida',
      input({ ...filing, ...values }),
      [{ tipo: 'RADICADO_SALIDA' }],
      'Externa',
      dates,
    )
  assert.equal(missing({}), null)
  assert.equal(
    missing({ filingNumber: '20262000100', filingDate: '2026-10-06' }),
    'La fecha del radicado no puede ser futura.',
  )
  assert.equal(
    missing({ filingNumber: '20262000100', filingDate: '2026-09-30' }),
    'La fecha del radicado no puede ser anterior a la radicación del expediente.',
  )
  assert.equal(missing({ sentDate: '2026-10-06' }), 'La fecha de envío no puede ser futura.')
  assert.throws(
    () =>
      planActuation(
        standard('Radicado de salida'),
        input({ ...filing, filingDate: '2026-10-06' }),
        dates,
      ),
    /futura/,
  )
})

test('el flujo de traslado recorre todos sus pasos', () => {
  const step = (status: ExpedientStatus, values: Partial<ActuationInput> = {}) =>
    planActuation(transfer(status), input(values)) as { action: string; nextStatus: string }

  assert.equal(step('Traslado por competencia').nextStatus, 'Generar radicado de traslado')
  assert.equal(step('Generar radicado de traslado', filing).action, 'Registró radicado de traslado')
  assert.equal(
    step('Generar radicado de traslado', filing).nextStatus,
    'Generar respuesta al ciudadano',
  )
  assert.equal(step('Generar respuesta al ciudadano').nextStatus, 'Radicar respuesta')
  assert.equal(step('Radicar respuesta', filing).action, 'Radicó respuesta al ciudadano')
  assert.equal(step('Radicar respuesta', filing).nextStatus, 'Archivo (Finalizado)')
})

test('un expediente finalizado o archivado no tiene actuación pendiente', () => {
  assert.throws(() => planActuation(standard('Archivo (Finalizado)'), input()))
  assert.throws(() => planActuation(standard('Archivado'), input()))
})

test('en un expediente interno la respuesta acepta el radicado interno', () => {
  const internal = { filingNumber: '2026-000456', filingDate: '2026-10-02' }
  const plan = planActuation(
    { ...standard('Radicado de salida'), clase: 'Interna' },
    input(internal),
  )
  assert.equal(plan.kind === 'complete' && plan.fields.numeroRadicadoActuacion, '2026-000456')
  assert.equal(
    getMissingRequirement(
      'Radicado de salida',
      input(internal),
      [{ tipo: 'RADICADO_SALIDA' }],
      'Interna',
    ),
    null,
  )
  assert.throws(
    () => planActuation(standard('Radicado de salida'), input(internal)),
    /externa: lo que se envía usa la serie 200/,
  )
})
