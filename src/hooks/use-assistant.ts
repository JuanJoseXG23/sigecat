import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  askAssistant,
  listAnalyses,
  listMessages,
  rateAnalysis,
  requestAnalysis,
} from '@/services/assistant.service'

export function useAnalyses(expedientId: string) {
  return useQuery({
    queryKey: ['assistant', expedientId, 'analyses'],
    queryFn: () => listAnalyses(expedientId),
  })
}

export function useAnalysisMessages(expedientId: string, analysisId?: string) {
  return useQuery({
    queryKey: ['assistant', expedientId, 'messages', analysisId],
    queryFn: () => listMessages(expedientId, analysisId!),
    enabled: Boolean(analysisId),
  })
}

/** Lo que cambia el asistente: sus análisis y mensajes, y el historial del expediente. */
function useInvalidateAssistant(expedientId: string) {
  const queryClient = useQueryClient()
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['assistant', expedientId] }),
      queryClient.invalidateQueries({ queryKey: ['expedient-history', expedientId] }),
    ])
}

export function useRequestAnalysis(expedientId: string) {
  const invalidate = useInvalidateAssistant(expedientId)
  return useMutation({
    mutationFn: (file: File) => requestAnalysis(expedientId, file),
    onSuccess: invalidate,
  })
}

export function useAskAssistant(expedientId: string, analysisId?: string) {
  const invalidate = useInvalidateAssistant(expedientId)
  return useMutation({
    mutationFn: (question: string) => askAssistant(expedientId, analysisId!, question),
    onSuccess: invalidate,
  })
}

export function useRateAnalysis(expedientId: string) {
  const invalidate = useInvalidateAssistant(expedientId)
  return useMutation({
    mutationFn: (input: { analysisId: string; util: boolean; comentario?: string; uid: string }) =>
      rateAnalysis(
        expedientId,
        input.analysisId,
        { util: input.util, comentario: input.comentario },
        input.uid,
      ),
    onSuccess: invalidate,
  })
}
