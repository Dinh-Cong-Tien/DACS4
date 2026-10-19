import type { Device } from '../../types'
import { http } from './http'

export interface DeviceInput {
  deviceCode?: string
  hostname?: string
  roomId?: number | null
  enabled?: boolean
}

export const deviceApi = {
  list: (q?: { q?: string; status?: string; roomId?: number }) => http.get<Device[]>('/devices', q),
  get: (id: number) => http.get<Device>(`/devices/${id}`),
  viewed: (id: number) => http.post<{ ok: boolean }>(`/devices/${id}/viewed`),
  // ADMIN
  create: (b: DeviceInput) => http.post<Device>('/admin/devices', b),
  update: (id: number, b: DeviceInput) => http.put<Device>(`/admin/devices/${id}`, b),
  assignRoom: (id: number, roomId: number | null) => http.put<Device>(`/admin/devices/${id}/room`, { roomId }),
  setEnabled: (id: number, enabled: boolean) => http.put<Device>(`/admin/devices/${id}/enabled`, { enabled }),
  remove: (id: number) => http.del<{ ok: boolean }>(`/admin/devices/${id}`),
  viewHistory: (id: number) => http.get<{ id: number; username: string; mode: string; status: string; startedAt: string; endedAt?: string }[]>(`/admin/devices/${id}/view-history`),
}
