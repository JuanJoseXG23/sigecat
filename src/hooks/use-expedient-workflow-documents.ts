import { useMutation, useQueryClient } from '@tanstack/react-query'
import { invalidateExpedientQueries } from '@/features/expedients/expedient-queries'
import { addExpedientWorkflowDocument } from '@/services/expedient.service'
import type { WorkflowDocumentPayload } from '@/types/expedient'

export function useAddExpedientWorkflowDocument() {
  const client = useQueryClient()

  return useMutation({
    mutationFn: async ({
      expedientId,
      documentData,
      userId,
      userName,
    }: {
      expedientId: string
      // Workflow document payload without id/fecha; may include radicadoFecha as string
      documentData: WorkflowDocumentPayload
      userId: string
      userName: string
    }) => addExpedientWorkflowDocument(expedientId, documentData, userId, userName),
    onSuccess: () => invalidateExpedientQueries(client),
  })
}
