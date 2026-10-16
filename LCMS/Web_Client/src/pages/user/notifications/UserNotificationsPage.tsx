import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '../../../components/common/Button'
import { Card } from '../../../components/common/Card'
import { EmptyState, ErrorBanner } from '../../../components/common/EmptyState'
import { PageHeader } from '../../../components/common/PageHeader'
import { PageLoader } from '../../../components/common/Spinner'
import { Tabs } from '../../../components/common/Tabs'
import { NotificationItem } from '../../../components/notification/NotificationItem'
import { useApi } from '../../../hooks/useApi'
import { useAuth } from '../../../hooks/useAuth'
import { useRealtimeEvent } from '../../../hooks/useRealtime'
import { notificationApi } from '../../../services/api/notificationApi'
import { liveStore } from '../../../stores/liveStore'
import type { AppNotification } from '../../../types'

/** Thông báo realtime — dùng chung cho USER và ADMIN. */
export function UserNotificationsPage() {
  const nav = useNavigate()
  const { isAdmin } = useAuth()
  const base = isAdmin ? '/admin' : ''
  const [tab, setTab] = useState<'all' | 'unread'>('all')
  const list = useApi(() => notificationApi.list({ unread: tab === 'unread', limit: 100 }), [tab])
  useRealtimeEvent('NOTIFICATION_CREATED', () => void list.reload())

  async function open(n: AppNotification) {
    if (!n.isRead) {
      await notificationApi.read(n.id).catch(() => undefined)
      liveStore.setUnread(Math.max(0, liveStore.get().unread - 1))
      void list.reload()
    }
    if (n.alertId) nav(`${base}/alerts/${n.alertId}`)
    else if (n.deviceId) nav(`${base}/devices/${n.deviceId}`)
  }

  async function readAll() {
    await notificationApi.readAll()
    liveStore.setUnread(0)
    void list.reload()
  }

  const items = list.data?.items ?? []
  return (
    <>
      <PageHeader title="Thông báo" subtitle="Sự kiện thiết bị và cảnh báo theo thời gian thực"
        actions={<Button icon="check" disabled={!list.data?.unread} onClick={() => void readAll()}>Đánh dấu tất cả đã đọc</Button>} />
      <Card bodyClassName="p-0">
        <div className="px-4 pt-2">
          <Tabs value={tab} onChange={(k) => setTab(k as 'all' | 'unread')} items={[{ key: 'all', label: 'Tất cả' }, { key: 'unread', label: `Chưa đọc${list.data?.unread ? ` (${list.data.unread})` : ''}` }]} />
        </div>
        {list.error && <div className="p-4"><ErrorBanner message={list.error} onRetry={() => void list.reload()} /></div>}
        {list.loading && !list.data ? <PageLoader /> : items.length === 0 ? <EmptyState icon="bell" title="Không có thông báo" /> : (
          <div className="divide-y divide-line">{items.map((n) => <NotificationItem key={n.id} n={n} onClick={() => void open(n)} />)}</div>
        )}
      </Card>
    </>
  )
}
