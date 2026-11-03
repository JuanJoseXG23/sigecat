import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  createContribution,
  estimateAssistantStorageBytes,
  getAssistantConfig,
  listApprovedContributions,
  listMyContributions,
  listPendingContributions,
  reviewContribution,
  saveAssistantConfig,
  updateOwnContribution,
  type AssistantSettings,
} from '@/services/training.service'
import type { ContributionInput, ContributionStatus } from '@/types/assistant'

type Person = { uid: string; nombreCompleto: string }

export function useMyContributions(uid?: string) {
  return useQuery({
    queryKey: ['training', 'mine', uid],
    queryFn: () => listMyContributions(uid!),
    enabled: Boolean(uid),
  })
}

export function usePendingContributions(enabled: boolean) {
  return useQuery({
    queryKey: ['training', 'pending'],
    queryFn: listPendingContributions,
    enabled,
  })
}

export function useApprovedContributions() {
  return useQuery({ queryKey: ['training', 'approved'], queryFn: listApprovedContributions })
}

export function useAssistantConfig() {
  return useQuery({ queryKey: ['assistant-config'], queryFn: getAssistantConfig })
}

export function useAssistantStorage(
  partesManual: Record<string, number> | undefined,
  enabled: boolean,
) {
  return useQuery({
    queryKey: ['assistant-config', 'storage', partesManual],
    queryFn: () => estimateAssistantStorageBytes({ partesManual: partesManual ?? {} }),
    enabled: enabled && partesManual !== undefined,
  })
}

function useInvalidateTraining() {
  const queryClient = useQueryClient()
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['training'] }),
      queryClient.invalidateQueries({ queryKey: ['assistant-config'] }),
    ])
}

export function useSaveContribution(author?: Person) {
  const invalidate = useInvalidateTraining()
  return useMutation({
    mutationFn: async ({ id, input }: { id?: string; input: ContributionInput }) => {
      if (!author) throw new Error('La sesión expiró. Vuelve a iniciar sesión.')
      if (id) await updateOwnContribution(id, input)
      else await createContribution(input, author)
    },
    onSuccess: invalidate,
  })
}

export function useReviewContribution(reviewer?: Person) {
  const invalidate = useInvalidateTraining()
  return useMutation({
    mutationFn: (input: {
      id: string
      decision: Extract<ContributionStatus, 'Aprobado' | 'Devuelto' | 'Desactivado'>
      comentario?: string
      edited?: ContributionInput
    }) => {
      if (!reviewer) throw new Error('La sesión expiró. Vuelve a iniciar sesión.')
      return reviewContribution(input.id, input.decision, reviewer, input.comentario, input.edited)
    },
    onSuccess: invalidate,
  })
}

export function useSaveAssistantConfig() {
  const invalidate = useInvalidateTraining()
  return useMutation({
    mutationFn: (patch: AssistantSettings) => saveAssistantConfig(patch),
    onSuccess: invalidate,
  })
}
