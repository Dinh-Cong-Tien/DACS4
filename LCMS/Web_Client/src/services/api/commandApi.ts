import type { CommandGroup, CommandRow, ScopeSpec } from '../../types'
import { http } from './http'

export const commandApi = {
  lock: (spec: ScopeSpec, message?: string) => http.post<CommandGroup>('/admin/lockdown/lock', { ...spec, message }),
  unlock: (spec: ScopeSpec) => http.post<CommandGroup>('/admin/lockdown/unlock', { ...spec }),
  groups: (limit = 50) => http.get<CommandGroup[]>('/admin/commands/groups', { limit }),
  group: (id: number) => http.get<CommandGroup>(`/admin/commands/groups/${id}`),
  commands: (limit = 100) => http.get<CommandRow[]>('/admin/commands', { limit }),
}
