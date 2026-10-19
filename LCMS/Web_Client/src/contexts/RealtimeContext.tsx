import { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { notificationApi } from '../services/api/notificationApi'
import { sessionApi } from '../services/api/sessionApi'
import { getToken } from '../services/api/http'
import { liveStore } from '../stores/liveStore'
import { wsClient } from '../services/websocket/websocketClient'
import { registerRealtimeHandlers } from '../services/websocket/websocketHandlers'
import { useAuthContext } from './AuthContext'
import { useToastContext } from './ToastContext'
import { userApi } from '../services/api/userApi'
import { applyTheme } from '../hooks/useTheme'

const RealtimeContext = createContext<{ client: typeof wsClient } | null>(null)

/** Mở kết nối WebSocket khi đã đăng nhập và nối sự kiện realtime vào store. */
export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { user } = useAuthContext()
  const toast = useToastContext()
  const soundRef = useRef(false)

  useEffect(() => {
    if (!user) return
    const token = getToken()
    if (!token) return
    const beep = () => {
      if (!soundRef.current) return
      try {
        const ctx = new AudioContext()
        const o = ctx.createOscillator()
        const g = ctx.createGain()
        o.frequency.value = 880
        g.gain.value = 0.04
        o.connect(g)
        g.connect(ctx.destination)
        o.start()
        o.stop(ctx.currentTime + 0.12)
      } catch {
        /* trình duyệt chặn âm thanh */
      }
    }
    const off = registerRealtimeHandlers(wsClient, toast, beep)
    wsClient.connect(token)
    notificationApi.list({ unread: true, limit: 1 }).then((r) => liveStore.setUnread(r.unread)).catch(() => undefined)
    userApi
      .preferences()
      .then((p) => {
        soundRef.current = p.notificationSound
        applyTheme(p.theme)
      })
      .catch(() => undefined)
    if (user.role === 'ADMIN') sessionApi.broadcastState().then((b) => liveStore.setBroadcast(b.active ? b : null)).catch(() => undefined)
    return () => {
      off()
      wsClient.disconnect()
    }
  }, [user, toast])

  const value = useMemo(() => ({ client: wsClient }), [])
  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>
}

export function useRealtimeContext() {
  const ctx = useContext(RealtimeContext)
  if (!ctx) throw new Error('useRealtime phải nằm trong RealtimeProvider')
  return ctx
}
