import { useEffect, useRef, useState } from 'react'
import { wsClient } from '../services/websocket/websocketClient'
import { WsAction, WsEvent } from '../services/websocket/websocketEvents'

export type StreamState = 'idle' | 'connecting' | 'live' | 'ended' | 'error'

export interface StreamStats {
  state: StreamState
  message: string
  fps: number
  width: number
  height: number
  latencyMs: number | null
}

/**
 * Đăng ký xem màn hình một thiết bị qua WebSocket. Ảnh được vẽ trực tiếp vào <img ref> để không render lại React cho mỗi frame.
 * Quyền xem được Server kiểm tra — nếu không có quyền sẽ nhận WS_ERROR.
 */
export function useScreenStream(deviceId: number | null, mode: 'GRID' | 'FOCUS', enabled = true) {
  const imgRef = useRef<HTMLImageElement | null>(null)
  const [stats, setStats] = useState<StreamStats>({ state: 'idle', message: '', fps: 0, width: 0, height: 0, latencyMs: null })
  const frames = useRef(0)
  const size = useRef({ w: 0, h: 0 })

  useEffect(() => {
    if (!enabled || !deviceId) {
      setStats((s) => ({ ...s, state: 'idle', message: '', fps: 0 }))
      return
    }
    let active = true
    let gotFrame = false
    frames.current = 0
    setStats({ state: 'connecting', message: 'Đang kết nối tới máy...', fps: 0, width: 0, height: 0, latencyMs: null })

    const subscribe = () => wsClient.send(WsAction.SUBSCRIBE_SCREEN, { deviceId, mode })
    if (wsClient.status === 'open') subscribe()
    const offStatus = wsClient.onStatus((s) => {
      if (s === 'open') subscribe()
      else if (active) setStats((p) => ({ ...p, state: 'connecting', message: 'Mất kết nối tới máy chủ, đang kết nối lại...' }))
    })

    const offFrame = wsClient.on(WsEvent.SCREEN_FRAME, (d) => {
      if (!active || d.deviceId !== deviceId) return
      const img = imgRef.current
      if (img) img.src = `data:image/jpeg;base64,${d.data}`
      frames.current++
      size.current = { w: d.width, h: d.height }
      if (!gotFrame) {
        gotFrame = true
        setStats((p) => ({ ...p, state: 'live', message: '', width: d.width, height: d.height }))
      }
    })

    const offSession = wsClient.on(WsEvent.SESSION_UPDATED, (d) => {
      if (!active || d.kind !== 'VIEW' || d.deviceId !== deviceId) return
      if (d.state === 'FAILED' || d.state === 'DEVICE_OFFLINE') setStats((p) => ({ ...p, state: 'error', message: d.message || 'Không xem được màn hình', fps: 0 }))
      else if (d.state === 'ENDED') setStats((p) => ({ ...p, state: 'ended', message: d.message || 'Phiên xem đã kết thúc', fps: 0 }))
    })

    const offErr = wsClient.on(WsEvent.WS_ERROR, (d) => {
      if (!active || gotFrame) return
      setStats((p) => (p.state === 'connecting' ? { ...p, state: 'error', message: d?.message || 'Không xem được màn hình' } : p))
    })

    const timer = window.setInterval(() => {
      const fps = frames.current
      frames.current = 0
      setStats((p) => (p.state === 'live' ? { ...p, fps, width: size.current.w, height: size.current.h, latencyMs: wsClient.latencyMs } : p))
    }, 1000)

    return () => {
      active = false
      window.clearInterval(timer)
      offStatus()
      offFrame()
      offSession()
      offErr()
      wsClient.send(WsAction.UNSUBSCRIBE_SCREEN, { deviceId })
    }
  }, [deviceId, mode, enabled])

  return { imgRef, stats }
}
