import type { MetricPoint } from '../../types'
import { http } from './http'

export const metricApi = {
  history: (deviceId: number, minutes = 30, limit = 360) => http.get<MetricPoint[]>(`/devices/${deviceId}/metrics`, { minutes, limit }),
}
