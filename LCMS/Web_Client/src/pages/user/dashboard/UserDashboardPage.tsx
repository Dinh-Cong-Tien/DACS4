import { Link, useNavigate } from 'react-router-dom'
import { ResourceOverview } from '../../../components/dashboard/ResourceOverview'
import { RecentAlertsCard, RecentNotificationsCard } from '../../../components/dashboard/RecentLists'
import { ServerStatusCard } from '../../../components/dashboard/ServerStatusCard'
import { DeviceCard } from '../../../components/device/DeviceCard'
import { Badge } from '../../../components/common/Badge'
import { Button } from '../../../components/common/Button'
import { Card, SectionTitle } from '../../../components/common/Card'
import { EmptyState, ErrorBanner } from '../../../components/common/EmptyState'
import { Icon } from '../../../components/common/Icon'
import { PageHeader } from '../../../components/common/PageHeader'
import { PageLoader } from '../../../components/common/Spinner'
import { StatCard } from '../../../components/common/StatCard'
import { useApi } from '../../../hooks/useApi'
import { useAuth } from '../../../hooks/useAuth'
import { useDevices } from '../../../hooks/useDevices'
import { useRealtimeEvent } from '../../../hooks/useRealtime'
import { userApi } from '../../../services/api/userApi'
import { useLive } from '../../../stores/liveStore'

export function UserDashboardPage() {
  const nav = useNavigate()
  const { user } = useAuth()
  const conn = useLive((s) => s.connection)
  const dash = useApi(() => userApi.dashboard(), [], 15_000)
  const { devices } = useDevices({}, 30_000)
  useRealtimeEvent(['ALERT_CREATED', 'ALERT_UPDATED', 'DEVICE_ONLINE', 'DEVICE_OFFLINE', 'NOTIFICATION_CREATED'], () => void dash.reload())

  if (dash.loading && !dash.data) return <PageLoader />
  if (!dash.data) return <ErrorBanner message={dash.error ?? 'Không tải được dữ liệu'} onRetry={() => void dash.reload()} />
  const d = dash.data
  const online = devices.filter((x) => x.status === 'ONLINE').length
  const total = devices.length || d.counts.total
  const onlineN = devices.length ? online : d.counts.online
  const locked = devices.filter((x) => x.locked).length
  const canScreen = devices.filter((x) => x.canViewScreen !== false).length

  return (
    <>
      <PageHeader
        eyebrow={`Xin chào, ${user?.fullName ?? 'bạn'}`}
        title="Tổng quan"
        subtitle="Tình trạng các thiết bị bạn được cấp quyền theo dõi trong phòng máy"
        meta={<><Badge tone={conn === 'open' ? 'ok' : 'warn'} dot pulse={conn === 'open'}>{conn === 'open' ? 'Realtime đã kết nối' : 'Đang kết nối lại'}</Badge><Badge tone="muted"><Icon name="eye" size={11} /> {canScreen}/{devices.length} máy được xem màn hình</Badge></>}
        actions={<Button variant="primary" icon="monitor" onClick={() => nav('/devices')}>Danh sách thiết bị</Button>}
      />
      {dash.error && <div className="mb-4"><ErrorBanner message={dash.error} onRetry={() => void dash.reload()} /></div>}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Thiết bị được cấp" value={total} icon="monitor" tone="accent" hint={total ? `${Math.round((onlineN / total) * 100)}% online` : undefined} onClick={() => nav('/devices')} />
        <StatCard label="Online" value={onlineN} icon="wifi" tone="ok" onClick={() => nav('/devices?status=ONLINE')} />
        <StatCard label="Offline" value={devices.length ? devices.length - online : d.counts.offline} icon="wifiOff" tone="muted" hint={locked ? `${locked} đang khóa` : undefined} onClick={() => nav('/devices?status=OFFLINE')} />
        <StatCard label="Cảnh báo" value={d.counts.warning + d.counts.critical} icon="alert" tone={d.counts.critical ? 'crit' : d.counts.warning ? 'warn' : 'muted'} hint={d.counts.critical ? `${d.counts.critical} nghiêm trọng` : 'đang mở'} onClick={() => nav('/alerts')} />
      </div>

      <SectionTitle className="mt-8" action={<Link to="/devices" className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline">Tất cả thiết bị <Icon name="arrowRight" size={13} /></Link>}>Thiết bị của bạn</SectionTitle>
      {devices.length === 0 ? (
        <Card><EmptyState icon="shield" title="Bạn chưa được cấp quyền xem thiết bị nào" hint="Liên hệ quản trị viên để được cấp quyền theo phòng hoặc từng máy." /></Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {devices.slice(0, 8).map((x) => <DeviceCard key={x.id} device={x} to={`/devices/${x.id}`} />)}
        </div>
      )}

      {devices.some((x) => x.status === 'ONLINE' && x.metric) && (
        <>
          <SectionTitle className="mt-8">Tài nguyên máy trạm</SectionTitle>
          <ResourceOverview devices={devices} linkTo={(x) => `/devices/${x.id}`} />
        </>
      )}

      <SectionTitle className="mt-8">Hoạt động gần đây</SectionTitle>
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <RecentAlertsCard alerts={d.recentAlerts} alertPath={(id) => `/alerts/${id}`} allPath="/alerts" />
          <RecentNotificationsCard items={d.recentNotifications} allPath="/notifications" alertPath={(id) => `/alerts/${id}`} />
        </div>
        <ServerStatusCard server={d.server} />
      </div>
    </>
  )
}
