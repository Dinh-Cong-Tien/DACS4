import { useNavigate } from 'react-router-dom'
import { ResourceOverview } from '../../../components/dashboard/ResourceOverview'
import { RecentAlertsCard, RecentNotificationsCard } from '../../../components/dashboard/RecentLists'
import { ServerStatusCard } from '../../../components/dashboard/ServerStatusCard'
import { DeviceCard } from '../../../components/device/DeviceCard'
import { Card } from '../../../components/common/Card'
import { EmptyState, ErrorBanner } from '../../../components/common/EmptyState'
import { PageHeader } from '../../../components/common/PageHeader'
import { PageLoader } from '../../../components/common/Spinner'
import { StatCard } from '../../../components/common/StatCard'
import { useApi } from '../../../hooks/useApi'
import { useDevices } from '../../../hooks/useDevices'
import { useRealtimeEvent } from '../../../hooks/useRealtime'
import { userApi } from '../../../services/api/userApi'

export function UserDashboardPage() {
  const nav = useNavigate()
  const dash = useApi(() => userApi.dashboard(), [], 15_000)
  const { devices } = useDevices({}, 30_000)
  useRealtimeEvent(['ALERT_CREATED', 'ALERT_UPDATED', 'DEVICE_ONLINE', 'DEVICE_OFFLINE', 'NOTIFICATION_CREATED'], () => void dash.reload())

  if (dash.loading && !dash.data) return <PageLoader />
  if (!dash.data) return <ErrorBanner message={dash.error ?? 'Không tải được dữ liệu'} onRetry={() => void dash.reload()} />
  const d = dash.data
  const online = devices.filter((x) => x.status === 'ONLINE').length

  return (
    <>
      <PageHeader title="Tổng quan" subtitle="Tình trạng các thiết bị bạn được phép theo dõi" />
      {dash.error && <div className="mb-4"><ErrorBanner message={dash.error} onRetry={() => void dash.reload()} /></div>}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Tổng thiết bị" value={devices.length || d.counts.total} icon="monitor" tone="accent" onClick={() => nav('/devices')} />
        <StatCard label="Online" value={devices.length ? online : d.counts.online} icon="network" tone="ok" onClick={() => nav('/devices?status=ONLINE')} />
        <StatCard label="Offline" value={devices.length ? devices.length - online : d.counts.offline} icon="power" tone="muted" onClick={() => nav('/devices?status=OFFLINE')} />
        <StatCard label="Cảnh báo" value={d.counts.warning + d.counts.critical} icon="alert" tone={d.counts.critical ? 'crit' : 'warn'} hint={d.counts.critical ? `${d.counts.critical} nghiêm trọng` : undefined} onClick={() => nav('/alerts')} />
      </div>

      <div className="mt-6"><ResourceOverview devices={devices} /></div>

      <div className="mt-6 grid gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2 space-y-4">
          <RecentAlertsCard alerts={d.recentAlerts} alertPath={(id) => `/alerts/${id}`} allPath="/alerts" />
          <RecentNotificationsCard items={d.recentNotifications} allPath="/notifications" alertPath={(id) => `/alerts/${id}`} />
        </div>
        <ServerStatusCard server={d.server} />
      </div>

      <h2 className="mb-3 mt-8 text-sm font-semibold uppercase tracking-wider text-muted">Thiết bị</h2>
      {devices.length === 0 ? (
        <Card><EmptyState icon="monitor" title="Bạn chưa được cấp quyền xem thiết bị nào" hint="Hãy liên hệ quản trị viên để được cấp quyền theo phòng hoặc từng máy." /></Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {devices.slice(0, 8).map((x) => <DeviceCard key={x.id} device={x} to={`/devices/${x.id}`} />)}
        </div>
      )}
    </>
  )
}
