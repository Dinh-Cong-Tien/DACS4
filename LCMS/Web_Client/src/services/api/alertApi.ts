import type { Alert, AlertRule } from '../../types'
import { http } from './http'

export interface RuleInput {
  name?: string
  metric?: string
  operator?: string
  threshold?: number
  severity?: string
  enabled?: boolean
}

export const alertApi = {
  list: (q?: { status?: string; severity?: string; deviceId?: number; limit?: number }) => http.get<Alert[]>('/alerts', q),
  get: (id: number) => http.get<Alert>(`/alerts/${id}`),
  stats: () => http.get<{ bySeverity: Record<string, number>; byStatus: Record<string, number>; total: number }>('/alerts/stats'),
  acknowledge: (id: number) => http.post<Alert>(`/admin/alerts/${id}/acknowledge`),
  resolve: (id: number) => http.post<Alert>(`/admin/alerts/${id}/resolve`),
  rules: () => http.get<AlertRule[]>('/admin/alert-rules'),
  createRule: (b: RuleInput) => http.post<AlertRule>('/admin/alert-rules', b),
  updateRule: (id: number, b: RuleInput) => http.put<AlertRule>(`/admin/alert-rules/${id}`, b),
  deleteRule: (id: number) => http.del<{ ok: boolean }>(`/admin/alert-rules/${id}`),
}
