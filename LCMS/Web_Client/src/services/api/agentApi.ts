import type { Agent } from '../../types'
import { http } from './http'

export const agentApi = {
  list: () => http.get<Agent[]>('/admin/agents'),
  resetCredential: (deviceId: number) =>
    http.post<{ deviceId: number; deviceCode: string; agentId: string; agentSecret: string }>(`/admin/agents/${deviceId}/reset-credential`),
}
