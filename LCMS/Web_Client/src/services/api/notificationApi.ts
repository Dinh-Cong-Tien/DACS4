import type { AppNotification } from '../../types'
import { http } from './http'

export const notificationApi = {
  list: (q?: { unread?: boolean; limit?: number }) => http.get<{ items: AppNotification[]; unread: number }>('/notifications', q),
  read: (id: number) => http.post<{ ok: boolean }>(`/notifications/${id}/read`),
  readAll: () => http.post<{ ok: boolean }>('/notifications/read-all'),
}
