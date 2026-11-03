import assert from 'node:assert/strict'
import test from 'node:test'
import { PetitionAnalysisSchema } from '../src/claude'
import {
  buildExpedientContext,
  buildQuestionMessages,
  buildSystem,
  DEFAULT_BASE_INSTRUCTIONS,
} from '../src/prompts'

const analysis = {
  resumen: 'Pide el paz y salvo predial.',
  tipoPeticion: 'Solicitud de documentos',
  pretensiones: ['Expedir paz y salvo'],
  terminoSugerido: { dias: 10, fundamento: 'Ley 1755 de 2015, art. 14 num. 1' },
  faltantes: [],
  alertas: [],
  borrador: 'Señor [NOMBRE]…',
  textoPeticion: 'Solicito el paz y salvo del predio…',
}

test('sin instrucciones propias se usan las de base, y el manual va en caché de una hora', () => {
  const system = buildSystem('', '')
  assert.equal(system[0].text, DEFAULT_BASE_INSTRUCTIONS)
  assert.match(system[1].text, /aún no tiene aportes aprobados/)
  assert.deepEqual(system[1].cache_control, { type: 'ephemeral', ttl: '1h' })
  assert.equal(system[0].cache_control, undefined)
  const own = buildSystem('Instrucciones de la Alcaldía', '### Plantilla: Paz y salvo')
  assert.equal(own[0].text, 'Instrucciones de la Alcaldía')
  assert.match(own[1].text, /^# Manual de la Alcaldía\n\n### Plantilla: Paz y salvo/)
})

test('el contexto del expediente no lleva datos del solicitante', () => {
  const context = buildExpedientContext({
    numeroRadicado: '20261000001',
    tipoTramite: 'Paz y salvo',
    diasTermino: 10,
    dependencia: 'impuestos',
    asunto: 'Paz y salvo predial',
    fechaRadicado: new Date('2026-11-03T15:00:00Z'),
    solicitantes: [{ nombre: 'María Pérez', documento: '43123456' }],
  })
  assert.match(context, /20261000001/)
  assert.match(context, /Impuestos/)
  assert.match(context, /10 días hábiles/)
  assert.match(context, /2026-11-03/)
  assert.doesNotMatch(context, /María|43123456/)
})

test('las preguntas llevan la petición, el análisis y la conversación en orden', () => {
  const messages = buildQuestionMessages(
    analysis,
    [
      { autor: 'Funcionario', texto: '¿Qué norma aplica?' },
      { autor: 'Asistente', texto: 'La Ley 1755 de 2015.' },
    ],
    'Hazlo más corto',
  )
  assert.deepEqual(
    messages.map((message) => message.role),
    ['user', 'assistant', 'user', 'assistant', 'user'],
  )
  assert.match(String(messages[0].content), /Solicito el paz y salvo/)
  assert.match(String(messages[1].content), /Pide el paz y salvo predial/)
  assert.equal(messages[4].content, 'Hazlo más corto')
})

test('el esquema del análisis exige números donde van números', () => {
  assert.equal(PetitionAnalysisSchema.safeParse(analysis).success, true)
  const wrong = { ...analysis, terminoSugerido: { dias: '15', fundamento: 'x' } }
  assert.equal(PetitionAnalysisSchema.safeParse(wrong).success, false)
})
