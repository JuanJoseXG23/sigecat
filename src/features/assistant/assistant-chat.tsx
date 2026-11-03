import { Send } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { ErrorAlert, LoadingState } from '@/components/ui/feedback'
import { Textarea } from '@/components/ui/textarea'
import { useAnalysisMessages, useAskAssistant } from '@/hooks/use-assistant'
import { getQuestionError, MAX_QUESTION_LENGTH, QUICK_QUESTIONS } from '@/lib/assistant'
import { formatDateTime } from '@/lib/format'
import { cn } from '@/lib/utils'

interface AssistantChatProps {
  expedientId: string
  analysisId: string
  canAsk: boolean
}

/** Preguntas de seguimiento sobre un análisis; la conversación queda en el expediente. */
export function AssistantChat({ expedientId, analysisId, canAsk }: AssistantChatProps) {
  const [question, setQuestion] = useState('')
  const messages = useAnalysisMessages(expedientId, analysisId)
  const ask = useAskAssistant(expedientId, analysisId)
  const error = getQuestionError(question)

  const send = (text: string) => {
    if (ask.isPending || getQuestionError(text)) return
    ask.mutate(text, { onSuccess: () => setQuestion('') })
  }

  return (
    <section className="space-y-3" aria-label="Conversación con el asistente">
      <h3 className="text-sm font-semibold text-slate-900">Pregúntale al asistente</h3>
      {messages.isLoading && <LoadingState label="Cargando conversación…" />}
      <ErrorAlert error={messages.error} fallback="No fue posible cargar la conversación." />
      {messages.data?.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {canAsk
            ? 'Pide aclaraciones o ajustes del borrador. Todo queda guardado en el expediente.'
            : 'Nadie le ha preguntado nada sobre este análisis.'}
        </p>
      )}
      <ol className="space-y-2">
        {messages.data?.map((message) => (
          <li
            key={message.id}
            className={cn(
              'max-w-[90%] rounded-xl px-4 py-2.5 text-sm leading-6',
              message.autor === 'Funcionario'
                ? 'ml-auto bg-primary/10 text-slate-900'
                : 'bg-muted text-slate-800',
            )}
          >
            <p className="whitespace-pre-wrap">{message.texto}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {message.autor === 'Funcionario' ? message.nombreCompleto : 'Asistente IA'} ·{' '}
              {formatDateTime(message.fecha)}
            </p>
          </li>
        ))}
      </ol>

      {canAsk && (
        <div className="space-y-2">
          <ErrorAlert error={ask.error} fallback="No fue posible enviar la pregunta." />
          <div className="flex flex-wrap gap-2">
            {QUICK_QUESTIONS.map((quick) => (
              <Button
                key={quick}
                size="sm"
                variant="outline"
                disabled={ask.isPending}
                onClick={() => send(quick)}
              >
                {quick}
              </Button>
            ))}
          </div>
          <div className="flex items-end gap-2">
            <Textarea
              rows={2}
              value={question}
              maxLength={MAX_QUESTION_LENGTH}
              disabled={ask.isPending}
              onChange={(event) => setQuestion(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault()
                  send(question)
                }
              }}
              placeholder="Escribe tu pregunta…"
              aria-label="Pregunta para el asistente"
            />
            <Button
              disabled={ask.isPending || Boolean(error)}
              onClick={() => send(question)}
              aria-label="Enviar pregunta"
            >
              <Send size={16} />
              {ask.isPending ? 'Pensando…' : 'Enviar'}
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}
