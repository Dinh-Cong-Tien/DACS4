import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '../../../components/common/Button'
import { Card } from '../../../components/common/Card'
import { EmptyState, ErrorBanner } from '../../../components/common/EmptyState'
import { Icon } from '../../../components/common/Icon'
import { PageHeader } from '../../../components/common/PageHeader'
import { SkeletonRows } from '../../../components/common/Spinner'
import { Segmented, Tabs } from '../../../components/common/Tabs'
import { NotificationItem } from '../../../components/notification/NotificationItem'
import { useApi } from '../../../hooks/useApi'
import { useAuth } from '../../../hooks/useAuth'
import { useRealtimeEvent } from '../../../hooks/useRealtime'
import { notificationApi } from '../../../services/api/notificationApi'
import { liveStore } from '../../../stores/liveStore'
import type { AppNotification } from '../../../types'

type Type = 'ALL' | AppNotification['type']

function dayLabel(iso: string) {
  const d = new Date(iso)
  const today = new Date()
  const y = new Date(); y.setDate(today.getDate() - 1)
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString()
  if (same(d, today)) return 'Hôm nay'
  if (same(d, y)) return 'Hôm qua'
  return d.toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit' })
}

/** Thông báo realtime — dùng chung cho mọi vai trò. */
export function UserNotificationsPage() {
  const nav = useNavigate()
  const { user } = useAuth()
  const base = user?.role === 'ADMIN' ? '/admin' : user?.role === 'TEACHER' ? '/teacher' : user?.role === 'STUDENT' ? '/student' : ''
  const [tab, setTab] = useState<'all' | 'unread'>('all')
  const [type, setType] = useState<Type>('ALL')
  const [busy, setBusy] = useState(false)
  const list = useApi(() => notificationApi.list({ unread: tab === 'unread', limit: 100 }), [tab])
  useRealtimeEvent('NOTIFICATION_CREATED', () => void list.reload())

  async function open(n: AppNotification) {
    if (!n.isRead) {
      await notificationApi.read(n.id).catch(() => undefined)
      liveStore.setUnread(Math.max(0, liveStore.get().unread - 1))
      void list.reload()
    }
    if (n.alertId) nav(`${base}/alerts/${n.alertId}`)
    else if (n.deviceId && user?.role !== 'STUDENT') nav(`${base === '/teacher' ? '' : base}/devices/${n.deviceId}`)
  }

  async function readAll() {
    setBusy(true)
    try {
      await notificationApi.readAll()
      liveStore.setUnread(0)
      void list.reload()
    } finally {
      setBusy(false)
    }
  }

  const items = useMemo(() => (list.data?.items ?? []).filter((n) => type === 'ALL' || n.type === type), [list.data, type])
  const groups = useMemo(() => {
    const out: { label: string; items: AppNotification[] }[] = []
    for (const n of items) {
      const label = dayLabel(n.createdAt)
      const g = out[out.length - 1]
      if (g && g.label === label) g.items.push(n)
      else out.push({ label, items: [n] })
    }
    return out
  }, [items])
  const unread = list.data?.unread ?? 0

  return (
    <>
      <PageHeader eyebrow="Tài khoản" title="Thông báo" subtitle="Sự kiện thiết bị, cảnh báo và thông báo hệ thống theo thời gian thực"
        actions={<Button icon="check" disabled={!unread} loading={busy} onClick={() => void readAll()}>Đánh dấu tất cả đã đọc</Button>} />
      <Card bodyClassName="p-0">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-2">
          <Tabs value={tab} onChange={(k) => setTab(k as 'all' | 'unread')} className="border-b-0" items={[{ key: 'all', label: 'Tất cả', icon: 'bell' }, { key: 'unread', label: 'Chưa đọc', icon: 'mail', count: unread }]} />
          <Segmented<Type> value={type} onChange={setType} size="sm" items={[{ key: 'ALL', label: 'Mọi loại' }, { key: 'DEVICE', label: 'Thiết bị', icon: 'monitor', tone: 'info' }, { key: 'ALERT', label: 'Cảnh báo', icon: 'alert', tone: 'warn' }, { key: 'SYSTEM', label: 'Hệ thống', icon: 'info' }]} />
        </div>
        <div className="border-t border-line" />
        {list.error && <div className="p-4"><ErrorBanner message={list.error} onRetry={() => void list.reload()} /></div>}
        {list.loading && !list.data ? <SkeletonRows rows={6} /> : items.length === 0 ? (
          <EmptyState icon={tab === 'unread' ? 'checkCircle' : 'bell'} title={tab === 'unread' ? 'Bạn đã đọc hết thông báo' : 'Không có thông báo'} hint={tab === 'unread' ? undefined : 'Thông báo mới sẽ xuất hiện ngay khi có sự kiện.'} />
        ) : (
          groups.map((g) => (
            <section key={g.label}>
              <h3 className="sticky top-0 z-10 flex items-center gap-2 border-b border-line bg-surface2/80 px-5 py-1.5 text-2xs font-semibold uppercase tracking-wider text-muted backdrop-blur"><Icon name="calendar" size={11} /> {g.label}</h3>
              <div className="divide-y divide-line">{g.items.map((n) => <NotificationItem key={n.id} n={n} onClick={() => void open(n)} />)}</div>
            </section>
          ))
        )}
      </Card>
    </>
  )
}
