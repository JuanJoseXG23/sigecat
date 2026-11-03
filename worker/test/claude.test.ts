import assert from 'node:assert/strict'
import test from 'node:test'
import type Anthropic from '@anthropic-ai/sdk'
import { analyzePetition, answerQuestion } from '../src/claude'
import { HttpError } from '../src/errors'
import { ANALYSIS_REQUEST } from '../src/prompts'

/** Cliente que responde siempre con el mensaje dado. */
const clientReturning = (message: Record<string, unknown>) =>
  ({
    beta: { messages: { parse: async () => message, create: async () => message } },
  }) as unknown as Anthropic

const truncated = {
  stop_reason: 'max_tokens',
  content: [],
  parsed_output: null,
  usage: { input_tokens: 1, output_tokens: 1 },
}
const options = { model: 'claude-sonnet-5-5' as const, effort: 'medium' as const, system: [] }

test('una petición demasiado extensa no invita a reintentar', async () => {
  await assert.rejects(
    analyzePetition(clientReturning(truncated), { ...options, expedientContext: '', fileId: 'f' }),
    (error) => error instanceof HttpError && /muy extensa/.test(error.message),
  )
  await assert.rejects(
    answerQuestion(clientReturning(truncated), { ...options, messages: [] }),
    (error) => error instanceof HttpError && /más corta/.test(error.message),
  )
})

test('la transcripción se limita al cuerpo de la petición', () => {
  assert.match(ANALYSIS_REQUEST, /anexos/)
  assert.match(ANALYSIS_REQUEST, /3\.000 palabras/)
})
