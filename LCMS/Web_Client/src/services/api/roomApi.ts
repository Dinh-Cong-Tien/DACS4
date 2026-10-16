import type { Room } from '../../types'
import { http } from './http'

export const roomApi = {
  listForMe: () => http.get<Room[]>('/rooms'),
  list: () => http.get<Room[]>('/admin/rooms'),
  get: (id: number) => http.get<Room>(`/admin/rooms/${id}`),
  create: (b: { name: string; description?: string }) => http.post<Room>('/admin/rooms', b),
  update: (id: number, b: { name?: string; description?: string }) => http.put<Room>(`/admin/rooms/${id}`, b),
  remove: (id: number) => http.del<{ ok: boolean }>(`/admin/rooms/${id}`),
}
