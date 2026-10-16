import { useMemo } from 'react'
import { deviceApi } from '../services/api/deviceApi'
import { useLive } from '../stores/liveStore'
import type { Device } from '../types'
import { useApi } from './useApi'

export interface DeviceFilter {
  q?: string
  status?: string
  roomId?: number
}

/** Danh sách thiết bị (REST) hợp nhất với dữ liệu realtime (WebSocket). */
export function useDevices(filter: DeviceFilter = {}, pollMs = 30_000) {
  const api = useApi(() => deviceApi.list(filter), [filter.q, filter.status, filter.roomId], pollMs)
  const live = useLive((s) => s.devices)
  const metrics = useLive((s) => s.metrics)
  const devices = useMemo<Device[]>(() => {
    return (api.data ?? [])
      .map((d) => {
        const patch = live[d.id]
        const merged: Device = patch ? { ...d, ...patch, canViewScreen: d.canViewScreen, metric: d.metric } : d
        const m = metrics[d.id]
        merged.metric = m ?? patch?.metric ?? d.metric
        return merged
      })
      .filter((d) => !filter.status || d.status === filter.status)
  }, [api.data, live, metrics, filter.status])
  return { ...api, devices }
}

/** Một thiết bị, cập nhật realtime. */
export function useDevice(id: number) {
  const api = useApi(() => deviceApi.get(id), [id], 30_000)
  const live = useLive((s) => s.devices[id])
  const metric = useLive((s) => s.metrics[id])
  const device = useMemo<Device | null>(() => {
    if (!api.data) return null
    const base = live ? { ...api.data, ...live, canViewScreen: api.data.canViewScreen } : api.data
    return { ...base, metric: metric ?? base.metric }
  }, [api.data, live, metric])
  return { ...api, device }
}
