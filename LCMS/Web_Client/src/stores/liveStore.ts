import { useSyncExternalStore } from 'react'
import type { BroadcastState, Device, Metric } from '../types'
import type { ConnectionStatus } from '../services/websocket/websocketEvents'

export interface LiveState {
  connection: ConnectionStatus
  latencyMs: number | null
  devices: Record<number, Device>
  metrics: Record<number, Metric>
  unread: number
  broadcast: BroadcastState | null
}

let state: LiveState = { connection: 'closed', latencyMs: null, devices: {}, metrics: {}, unread: 0, broadcast: null }
const listeners = new Set<() => void>()

function set(patch: Partial<LiveState>) {
  state = { ...state, ...patch }
  listeners.forEach((l) => l())
}

export const liveStore = {
  get: () => state,
  subscribe(fn: () => void) {
    listeners.add(fn)
    return () => listeners.delete(fn)
  },
  setConnection: (connection: ConnectionStatus) => set({ connection }),
  setLatency: (latencyMs: number | null) => set({ latencyMs }),
  patchDevice(d: Device) {
    const next = { ...state.devices, [d.id]: d }
    const patch: Partial<LiveState> = { devices: next }
    if (d.metric) patch.metrics = { ...state.metrics, [d.id]: d.metric }
    set(patch)
  },
  setMetric(m: Metric) {
    if (m.deviceId == null) return
    set({ metrics: { ...state.metrics, [m.deviceId]: m } })
  },
  setUnread: (unread: number) => set({ unread }),
  bumpUnread: () => set({ unread: state.unread + 1 }),
  setBroadcast: (broadcast: BroadcastState | null) => set({ broadcast }),
  reset() {
    state = { connection: 'closed', latencyMs: null, devices: {}, metrics: {}, unread: 0, broadcast: null }
    listeners.forEach((l) => l())
  },
}

export function useLive<T>(selector: (s: LiveState) => T): T {
  return useSyncExternalStore(liveStore.subscribe, () => selector(liveStore.get()))
}
