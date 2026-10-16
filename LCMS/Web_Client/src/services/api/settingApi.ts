import { http } from './http'

export interface Setting {
  settingKey: string
  settingValue: string
  description?: string | null
  updatedAt?: string
}

export const settingApi = {
  list: () => http.get<Setting[]>('/admin/settings'),
  update: (key: string, value: string) => http.put<{ ok: boolean }>('/admin/settings', { key, value }),
}
