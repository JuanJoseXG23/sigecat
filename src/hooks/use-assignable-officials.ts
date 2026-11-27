import { useUserDirectory } from '@/hooks/use-user-directory'
import { isAssignable, type DirectoryEntry } from '@/services/user-profile.service'

function selectAssignable(entries: DirectoryEntry[]): DirectoryEntry[] {
  return entries.filter(isAssignable)
}

/** Funcionarios y Coordinadores activos, sacados del mismo directorio en caché. */
export function useAssignableOfficials() {
  return useUserDirectory(selectAssignable)
}
