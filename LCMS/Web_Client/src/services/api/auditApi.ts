import type { AuditLog, Paged } from '../../types'
import { http } from './http'

export const auditApi = {
  search: (q: { userId?: number; action?: string; status?: string; q?: string; from?: string; to?: string; page?: number; size?: number }) =>
    http.get<Paged<AuditLog>>('/admin/audit', q),
  actions: () => http.get<{ action: string }[]>('/admin/audit/actions'),
}
