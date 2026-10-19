import { liveStore } from '../../stores/liveStore'
import type { Alert, AppNotification, BroadcastState, Device, Metric } from '../../types'
import { COMMAND_TYPE_LABEL, ERROR_CODE_LABEL } from '../../constants'
import { WebSocketClient } from './websocketClient'
import { WsEvent } from './websocketEvents'

export interface Notify {
  success: (m: string) => void
  error: (m: string) => void
  info: (m: string) => void
  warn: (m: string) => void
}

/** Nối các sự kiện realtime vào store và hiển thị toast. Trả về hàm gỡ đăng ký. */
export function registerRealtimeHandlers(client: WebSocketClient, notify: Notify, playSound: () => void): () => void {
  const offs: Array<() => void> = []
  offs.push(client.onStatus((s) => liveStore.setConnection(s)))
  offs.push(client.on(WsEvent.PONG, () => liveStore.setLatency(client.latencyMs)))
  for (const ev of [WsEvent.DEVICE_ONLINE, WsEvent.DEVICE_OFFLINE, WsEvent.DEVICE_UPDATED]) {
    offs.push(client.on(ev, (d: Device) => liveStore.patchDevice(d)))
  }
  offs.push(client.on(WsEvent.METRIC_UPDATED, (m: Metric) => liveStore.setMetric(m)))
  offs.push(
    client.on(WsEvent.ALERT_CREATED, (a: Alert) => {
      if (a.severity === 'HIGH' || a.severity === 'CRITICAL') notify.error(`Cảnh báo ${a.severity}: ${a.message}`)
      else notify.warn(`Cảnh báo: ${a.message}`)
    }),
  )
  offs.push(
    client.on(WsEvent.NOTIFICATION_CREATED, (n: AppNotification) => {
      liveStore.bumpUnread()
      playSound()
      if (n.type === 'DEVICE') notify.info(`${n.title}: ${n.message}`)
    }),
  )
  offs.push(client.on(WsEvent.BROADCAST_STATE, (b: BroadcastState) => liveStore.setBroadcast(b.active ? b : null)))
  offs.push(
    client.on(WsEvent.COMMAND_RESULT, (r: any) => {
      // Chỉ báo kết quả tổng của nhóm lệnh (một thông báo cho cả nhóm), bỏ qua lệnh xem màn hình nền
      if (!r.group) return
      const label = COMMAND_TYPE_LABEL[r.commandType] ?? r.commandType
      if (r.commandType === 'VIEW_SCREEN' || r.commandType === 'STOP_VIEW') return
      if (r.status === 'SUCCESS') notify.success(`${label} (${r.scope}): thành công ${r.success}/${r.total}`)
      else if (r.status === 'PARTIAL_SUCCESS') notify.warn(`${label} (${r.scope}): thành công ${r.success}/${r.total}, lỗi ${r.failed + r.timeout}`)
      else notify.error(`${label} (${r.scope}) thất bại${r.errorCode ? ': ' + (ERROR_CODE_LABEL[r.errorCode] ?? r.errorCode) : ''}`)
    }),
  )
  offs.push(client.on(WsEvent.WS_ERROR, (e: { message?: string }) => e?.message && notify.error(e.message)))
  return () => offs.forEach((f) => f())
}
