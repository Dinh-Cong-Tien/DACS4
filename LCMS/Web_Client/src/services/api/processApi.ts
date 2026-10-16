import type { ProcessRow } from '../../types'
import { http } from './http'

export const processApi = {
  list: (deviceId: number, q?: { sort?: string; desc?: boolean; q?: string; limit?: number }) =>
    http.get<{ items: ProcessRow[]; total: number; capturedAt?: string | null }>(`/devices/${deviceId}/processes`, q),
}
