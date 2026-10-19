import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { notificationApi } from '../../services/api/notificationApi'
import { liveStore, useLive } from '../../stores/liveStore'
import type { AppNotification } from '../../types'
import { useRealtimeEvent } from '../../hooks/useRealtime'
import { cx } from '../../utils/cx'
import { EmptyState } from '../common/EmptyState'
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
      <button onClick={() => setOpen((o) => !o)} className={cx('relative rounded-xl p-2 text-muted transition hover:bg-surface3 hover:text-ink', open && 'bg-surface3 text-ink')} aria-label={`Thông báo (${unread} chưa đọc)`}>
        <Icon name="bell" size={19} />
        {unread > 0 && <span className="num absolute -right-0.5 -top-0.5 grid min-w-[18px] place-items-center rounded-full bg-crit px-1 text-[10px] font-bold leading-[18px] text-white ring-2 ring-surface">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && (
        <div className="card absolute right-0 top-12 z-40 w-[min(92vw,400px)] animate-scaleIn overflow-hidden shadow-pop">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <span className="flex items-center gap-2 text-sm font-semibold">Thông báo {unread > 0 && <span className="num rounded-full bg-crit/[0.12] px-2 py-0.5 text-2xs text-crit">{unread} mới</span>}</span>
            {unread > 0 && (
              <button className="flex items-center gap-1 text-xs font-medium text-accent hover:underline" onClick={() => notificationApi.readAll().then(() => { liveStore.setUnread(0); void load() })}>
                <Icon name="check" size={13} /> Đánh dấu đã đọc
              </button>
            )}
          </div>
          <div className="max-h-[380px] divide-y divide-line overflow-y-auto">
            {items.length === 0 ? <EmptyState icon="bell" title="Chưa có thông báo" compact /> : items.map((n) => <NotificationItem key={n.id} n={n} dense onClick={() => void click(n)} />)}
          </div>
          <button onClick={() => { setOpen(false); nav(allPath) }} className="flex w-full items-center justify-center gap-1 border-t border-line bg-surface2/50 px-4 py-2.5 text-center text-xs font-medium text-accent transition hover:bg-surface2">
            Xem tất cả <Icon name="arrowRight" size={13} />
          </button>
        </div>
      )}
    </div>
  )
}
