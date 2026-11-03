import assert from 'node:assert/strict'
import test from 'node:test'
import {
  canRateAnalysis,
  canUseAssistant,
  compareSuggestedTerm,
  DEFAULT_ASSISTANT_CONFIG,
  describeAnalysis,
  describeQuestion,
  getQuestionError,
} from './assistant'

/** Expediente activo de Ana; Luis lo tuvo antes. */
const expedient = {
  activo: true,
  creadoPor: 'ana',
  funcionarioAsignado: { uid: 'ana', nombreCompleto: 'Ana' },
  participantes: ['luis', 'ana'],
}

test('la pregunta tiene entre 3 y 2000 caracteres, sin contar espacios de los extremos', () => {
  assert.equal(getQuestionError('¿Qué norma aplica?'), null)
  assert.match(getQuestionError('ok')!, /al menos 3/)
  assert.match(getQuestionError('   ok   ')!, /al menos 3/)
  assert.equal(getQuestionError('x'.repeat(2000)), null)
  assert.match(getQuestionError('x'.repeat(2001))!, /2000/)
})

test('usa el asistente quien gestiona el expediente; los demás solo leen', () => {
  assert.equal(canUseAssistant({ uid: 'ana', rol: 'Funcionario' }, expedient), true)
  // Luis lo tuvo antes: lo consulta, pero no lo gestiona.
  assert.equal(canUseAssistant({ uid: 'luis', rol: 'Funcionario' }, expedient), false)
  assert.equal(canUseAssistant({ uid: 'c', rol: 'Coordinador' }, expedient), true)
  assert.equal(canUseAssistant({ uid: 'd', rol: 'Directivo' }, expedient), false)
  assert.equal(canUseAssistant({ uid: 'v', rol: 'Consulta' }, expedient), false)
  assert.equal(canUseAssistant(null, expedient), false)
  const closed = { ...expedient, activo: false }
  assert.equal(canUseAssistant({ uid: 'ana', rol: 'Funcionario' }, closed), false)
  assert.equal(canUseAssistant({ uid: 'a', rol: 'Administrador' }, closed), true)
})

test('un análisis se califica una sola vez', () => {
  const ana = { uid: 'ana', rol: 'Funcionario' } as const
  assert.equal(canRateAnalysis(ana, expedient, {}), true)
  const rated = { calificacion: { util: true, uid: 'ana', fecha: null } }
  assert.equal(canRateAnalysis(ana, expedient, rated), false)
  assert.equal(canRateAnalysis({ uid: 'luis', rol: 'Funcionario' }, expedient, {}), false)
})

test('compara el término sugerido con el del expediente', () => {
  assert.equal(compareSuggestedTerm(15, 15), 'igual')
  assert.equal(compareSuggestedTerm(10, 15), 'distinto')
  assert.equal(compareSuggestedTerm(15, undefined), 'sin-termino')
})

test('describe el análisis y la pregunta para el historial', () => {
  assert.equal(
    describeAnalysis('peticion.pdf', 'claude-sonnet-5-5'),
    'Analizó «peticion.pdf» con Claude Sonnet 5.5',
  )
  assert.equal(
    describeAnalysis('peticion.pdf', 'claude-opus-5-5'),
    'Analizó «peticion.pdf» con Claude Opus 5.5',
  )
  const long = describeQuestion('x'.repeat(250))
  assert.equal(long.length, 201)
  assert.ok(long.endsWith('…'))
  assert.equal(describeQuestion('  ¿Qué norma aplica?  '), '¿Qué norma aplica?')
})

test('por defecto el asistente usa Sonnet con esfuerzo bajo, para gastar menos', () => {
  assert.equal(DEFAULT_ASSISTANT_CONFIG.modelo, 'claude-sonnet-5-5')
  assert.equal(DEFAULT_ASSISTANT_CONFIG.esfuerzo, 'low')
  assert.deepEqual(DEFAULT_ASSISTANT_CONFIG.partesManual, {})
})
