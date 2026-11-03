import assert from 'node:assert/strict'
import test from 'node:test'
import {
  canEditContribution,
  canReviewContributions,
  compileManual,
  compileManualSections,
  estimateAnalysisCostUsd,
  estimateTokens,
  extractPlaceholders,
  getContributionError,
  getManualStatus,
  manualPartIds,
  MAX_MANUAL_PART_BYTES,
} from './training'
import type { Contribution, ContributionInput } from '@/types/assistant'

const template: ContributionInput = {
  tipo: 'Plantilla',
  titulo: 'Paz y salvo predial',
  cuandoSeUsa: 'Cuando piden el paz y salvo del impuesto predial.',
  contenido: 'Señor [NOMBRE], en atención a su solicitud le informamos que…',
}

const approved = (overrides: Partial<Contribution>): Contribution => ({
  ...template,
  id: overrides.titulo ?? 'x',
  estado: 'Aprobado',
  autor: { uid: 'ana', nombreCompleto: 'Ana' },
  fecha: null,
  ...overrides,
})

test('un aporte exige título, cuándo se usa y contenido dentro de los límites', () => {
  assert.equal(getContributionError(template), null)
  assert.match(getContributionError({ ...template, titulo: 'Paz' })!, /título/)
  assert.match(getContributionError({ ...template, cuandoSeUsa: '' })!, /cuándo se usa/)
  assert.match(getContributionError({ ...template, contenido: 'x'.repeat(60001) })!, /60000/)
  assert.match(
    getContributionError({ ...template, enlaceOneDrive: 'http://ejemplo.com' })!,
    /OneDrive/,
  )
  assert.equal(
    getContributionError({
      ...template,
      enlaceOneDrive: 'https://girardotaa-my.sharepoint.com/x.docx',
    }),
    null,
  )
})

test('una corrección queda enlazada a su expediente y análisis', () => {
  const correction = { ...template, tipo: 'Correccion' as const, expedienteId: 'e1' }
  assert.match(getContributionError(correction)!, /análisis/)
  assert.equal(getContributionError({ ...correction, analisisId: 'a1' }), null)
})

test('solo el Administrador revisa aportes', () => {
  assert.equal(canReviewContributions({ uid: 'a', rol: 'Administrador' }), true)
  assert.equal(canReviewContributions({ uid: 'c', rol: 'Coordinador' }), false)
  assert.equal(canReviewContributions({ uid: 'ana', rol: 'Funcionario' }), false)
  assert.equal(canReviewContributions(null), false)
})

test('el autor edita lo pendiente o devuelto; el Administrador, cualquier aporte', () => {
  const ana = { uid: 'ana', rol: 'Funcionario' } as const
  const mine = (estado: Contribution['estado']) => ({
    autor: { uid: 'ana', nombreCompleto: 'Ana' },
    estado,
  })
  assert.equal(canEditContribution(ana, mine('Pendiente')), true)
  assert.equal(canEditContribution(ana, mine('Devuelto')), true)
  assert.equal(canEditContribution(ana, mine('Aprobado')), false)
  assert.equal(canEditContribution({ uid: 'a', rol: 'Administrador' }, mine('Aprobado')), true)
  assert.equal(canEditContribution({ uid: 'luis', rol: 'Funcionario' }, mine('Pendiente')), false)
})

test('encuentra los campos variables entre corchetes, sin repetir', () => {
  assert.deepEqual(extractPlaceholders('Señor [NOMBRE], predio [NÚMERO PREDIAL]. [NOMBRE]'), [
    'NOMBRE',
    'NÚMERO PREDIAL',
  ])
  assert.deepEqual(extractPlaceholders('Sin campos'), [])
})

test('el estado del manual depende de su tamaño en tokens', () => {
  assert.equal(getManualStatus(149_999), 'ok')
  assert.equal(getManualStatus(150_000), 'aviso')
  assert.equal(getManualStatus(300_000), 'bloqueado')
})

test('el manual agrupa por tipo y título', () => {
  const { parts, tokens } = compileManual([
    approved({ tipo: 'Criterio', titulo: 'Exoneraciones' }),
    approved({ tipo: 'Plantilla', titulo: 'Paz y salvo predial' }),
  ])
  assert.equal(parts.length, 1)
  assert.ok(
    parts[0].indexOf('Plantilla: Paz y salvo') < parts[0].indexOf('Criterio: Exoneraciones'),
  )
  assert.ok(parts[0].includes('Cuándo se usa: Cuando piden el paz y salvo'))
  assert.equal(tokens, estimateTokens(parts.join('')))
  assert.deepEqual(compileManual([]), { parts: [], tokens: 0 })
})

test('el manual se parte sin pasar el máximo por documento', () => {
  const big = 'x'.repeat(500_000)
  const { parts } = compileManual(
    ['Uno', 'Dos', 'Tres'].map((titulo) => approved({ titulo, contenido: big })),
  )
  assert.equal(parts.length, 3)
  const encoder = new TextEncoder()
  for (const part of parts) assert.ok(encoder.encode(part).length <= MAX_MANUAL_PART_BYTES)
})

test('estima el costo de un análisis según el manual y el modelo', () => {
  const near = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-9)
  near(estimateAnalysisCostUsd(0, 'claude-sonnet-5-5'), 0.036)
  near(estimateAnalysisCostUsd(100_000, 'claude-sonnet-5-5'), 0.436)
  near(estimateAnalysisCostUsd(100_000, 'claude-opus-5-5'), 0.872)
})

test('el manual se separa en lo general y lo de cada tipo de trámite', () => {
  const manual = compileManualSections([
    approved({ titulo: 'General', contenido: 'Aplica a todo.'.repeat(5) }),
    approved({ titulo: 'Paz y salvo', tiposTramite: ['t1'], contenido: 'Solo t1.'.repeat(5) }),
    approved({ titulo: 'Compartido', tiposTramite: ['t1', 't2'], contenido: 't1 y t2.'.repeat(5) }),
  ])
  assert.deepEqual(Object.keys(manual.sections).sort(), ['general', 't1', 't2'])
  assert.ok(manual.sections.general[0].includes('General'))
  assert.ok(!manual.sections.general[0].includes('Paz y salvo'))
  assert.ok(
    manual.sections.t1[0].includes('Paz y salvo') && manual.sections.t1[0].includes('Compartido'),
  )
  assert.ok(!manual.sections.t2[0].includes('Paz y salvo'))
  // Lo que recibe el análisis más grande: lo general más la sección de tipo más grande.
  assert.equal(manual.maxTokens, manual.tokens.general + manual.tokens.t1)
  assert.deepEqual(compileManualSections([]), { sections: {}, tokens: {}, maxTokens: 0 })
})

test('las partes del manual se guardan como sección-número', () => {
  assert.deepEqual(manualPartIds({ general: 2, t1: 1 }), ['general-0', 'general-1', 't1-0'])
  assert.deepEqual(manualPartIds({}), [])
})
