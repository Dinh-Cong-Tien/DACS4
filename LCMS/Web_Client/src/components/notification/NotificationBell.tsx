import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { notificationApi } from '../../services/api/notificationApi'
import { liveStore, useLive } from '../../stores/liveStore'
import type { AppNotification } from '../../types'
import { useRealtimeEvent } from '../../hooks/useRealtime'
import { Icon } from '../common/Icon'
import { NotificationItem } from './NotificationItem'

export function NotificationBell({ allPath, alertPath }: { allPath: string; alertPath: (id: number) => string }) {
  const unread = useLive((s) => s.unread)
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<AppNotification[]>([])
  const ref = useRef<HTMLDivElement>(null)
  const nav = useNavigate()

  const load = () => notificationApi.list({ limit: 6 }).then((r) => { setItems(r.items); liveStore.setUnread(r.unread) }).catch(() => undefined)
  useEffect(() => {
    if (open) void load()
  }, [open])
  useRealtimeEvent('NOTIFICATION_CREATED', () => open && void load())
  useEffect(() => {
    const onDoc = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false)
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])

  const click = async (n: AppNotification) => {
    if (!n.isRead) {
      await notificationApi.read(n.id).catch(() => undefined)
      liveStore.setUnread(Math.max(0, liveStore.get().unread - 1))
    }
    setOpen(false)
    nav(n.alertId ? alertPath(n.alertId) : allPath)
  }

  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen((o) => !o)} className="relative rounded-lg p-2 text-muted hover:bg-surface2 hover:text-ink" aria-label={`Thông báo (${unread} chưa đọc)`}>
        <Icon name="bell" size={19} />
        {unread > 0 && <span className="num absolute -right-0.5 -top-0.5 grid min-w-[18px] place-items-center rounded-full bg-crit px-1 text-[10px] font-bold leading-[18px] text-white">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && (
        <div className="card absolute right-0 top-11 z-40 w-[min(92vw,380px)] animate-fadeUp overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
            <span className="text-sm font-semibold">Thông báo</span>
            {unread > 0 && (
              <button className="text-xs text-accent hover:underline" onClick={() => notificationApi.readAll().then(() => { liveStore.setUnread(0); void load() })}>Đánh dấu đã đọc</button>
            )}
          </div>
          <div className="max-h-[360px] divide-y divide-line overflow-y-auto">
            {items.length === 0 ? <p className="px-4 py-8 text-center text-sm text-muted">Chưa có thông báo</p> : items.map((n) => <NotificationItem key={n.id} n={n} dense onClick={() => void click(n)} />)}
          </div>
          <button onClick={() => { setOpen(false); nav(allPath) }} className="w-full border-t border-line px-4 py-2.5 text-center text-xs text-accent hover:bg-surface2">Xem tất cả</button>
        </div>
      )}
    </div>
  )
}
