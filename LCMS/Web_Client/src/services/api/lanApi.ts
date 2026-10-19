import { http } from './http'

export interface ScannedHost {
  ip: string
  mac: string
  type: 'MANAGED_ONLINE' | 'MANAGED_OFFLINE' | 'ROGUE'
  deviceCode: string
  hostname: string
}

export interface LanScanResponse {
  success: boolean
  total: number
  rogueCount: number
  hosts: ScannedHost[]
}

export interface WakeResponse {
  success: boolean
  message: string
  count?: number
}

export const lanApi = {
  wakeDevice: (deviceId: number) => http.post<WakeResponse>(`/devices/${deviceId}/wake`, {}),
  wakeRoom: (roomId: number) => http.post<WakeResponse>(`/rooms/${roomId}/wake`, {}),
  scanLan: () => http.post<LanScanResponse>('/lan/scan', {}),
  getLanDevices: () => http.get<ScannedHost[]>('/lan/devices'),
  claimDevice: (data: { ip: string; mac: string; deviceCode?: string; roomId?: number }) =>
    http.post<{ success: boolean; deviceId: number; deviceCode: string; message: string }>('/lan/devices/claim', data),
}
