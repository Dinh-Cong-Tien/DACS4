import { useCallback, useRef, type RefObject } from 'react'
import { wsClient } from '../services/websocket/websocketClient'
import { WsAction } from '../services/websocket/websocketEvents'

/**
 * Chuyển chuột/bàn phím của trình duyệt thành sự kiện điều khiển từ xa (chỉ gửi khi enabled).
 * Tọa độ được chuẩn hóa 0–1 theo vùng ảnh thực tế (đã trừ viền đen do object-contain).
 */
export function useRemoteInput(deviceId: number, enabled: boolean, imgRef: RefObject<HTMLImageElement>) {
  const lastMove = useRef(0)

  const toNorm = useCallback(
    (e: { clientX: number; clientY: number }) => {
      const img = imgRef.current
      if (!img || !img.naturalWidth) return null
      const r = img.getBoundingClientRect()
      const scale = Math.min(r.width / img.naturalWidth, r.height / img.naturalHeight)
      const w = img.naturalWidth * scale
      const h = img.naturalHeight * scale
      const offX = (r.width - w) / 2
      const offY = (r.height - h) / 2
      const x = (e.clientX - r.left - offX) / w
      const y = (e.clientY - r.top - offY) / h
      return { x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) }
    },
    [imgRef],
  )

  const sendMouse = useCallback(
    (action: string, e: { clientX: number; clientY: number }, extra: Record<string, unknown> = {}) => {
      const p = toNorm(e)
      if (!p) return
      wsClient.send(WsAction.MOUSE, { deviceId, op: action, x: p.x, y: p.y, ...extra })
    },
    [deviceId, toNorm],
  )

  if (!enabled) return {}

  return {
    tabIndex: 0,
    onMouseMove: (e: React.MouseEvent) => {
      const now = performance.now()
      if (now - lastMove.current < 33) return
      lastMove.current = now
      sendMouse('move', e)
    },
    onMouseDown: (e: React.MouseEvent) => {
      ;(e.currentTarget as HTMLElement).focus()
      e.preventDefault()
      sendMouse('down', e, { button: e.button })
    },
    onMouseUp: (e: React.MouseEvent) => {
      e.preventDefault()
      sendMouse('up', e, { button: e.button })
    },
    onWheel: (e: React.WheelEvent) => sendMouse('wheel', e, { delta: e.deltaY }),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    onKeyDown: (e: React.KeyboardEvent) => {
      e.preventDefault()
      wsClient.send(WsAction.KEY, { deviceId, op: 'down', keyCode: e.keyCode })
    },
    onKeyUp: (e: React.KeyboardEvent) => {
      e.preventDefault()
      wsClient.send(WsAction.KEY, { deviceId, op: 'up', keyCode: e.keyCode })
    },
  }
}
