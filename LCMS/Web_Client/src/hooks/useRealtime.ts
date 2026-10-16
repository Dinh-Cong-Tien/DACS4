import { useEffect, useRef } from 'react'
import { wsClient } from '../services/websocket/websocketClient'
import { useRealtimeContext } from '../contexts/RealtimeContext'

export function useRealtime() {
  return useRealtimeContext().client
}

/** Gọi handler mỗi khi có sự kiện realtime (không đăng ký lại khi handler đổi). */
export function useRealtimeEvent(event: string | string[], handler: (data: any) => void) {
  const ref = useRef(handler)
  ref.current = handler
  const key = Array.isArray(event) ? event.join('|') : event
  useEffect(() => {
    const names = key.split('|')
    const offs = names.map((n) => wsClient.on(n, (d) => ref.current(d)))
    return () => offs.forEach((f) => f())
  }, [key])
}
