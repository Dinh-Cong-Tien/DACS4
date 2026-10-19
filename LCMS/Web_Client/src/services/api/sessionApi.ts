import type { BroadcastState, CommandGroup, ScopeSpec } from '../../types'
import { http } from './http'

export interface SessionOverview {
  view: { id: number; username: string; deviceCode: string; mode: string; status: string; startedAt: string; endedAt?: string | null }[]
  control: { id: number; username: string; deviceCode: string; status: string; result?: string | null; startedAt: string; endedAt?: string | null }[]
  broadcast: { id: number; username: string; targetScope: string; targetCount: number; status: string; startedAt: string; endedAt?: string | null }[]
  login: { id: number; username: string; role: string; ipAddress?: string | null; userAgent?: string | null; createdAt: string; expiresAt: string }[]
}

export const sessionApi = {
  overview: (status?: string, limit = 50) => http.get<SessionOverview>('/admin/sessions', { status, limit }),
  end: (kind: 'view' | 'control' | 'broadcast' | 'login', id: number) => http.post<{ ok: boolean }>(`/admin/sessions/${kind}/${id}/end`),
  broadcastState: () => http.get<BroadcastState>('/admin/broadcast'),
  startBroadcast: (spec: ScopeSpec, title?: string) => http.post<BroadcastState & { command?: CommandGroup }>('/admin/broadcast/start', { ...spec, title }),
  stopBroadcast: () => http.post<{ active: boolean; framesSent: number }>('/admin/broadcast/stop'),
}
