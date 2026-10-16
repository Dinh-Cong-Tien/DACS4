import { useNavigate } from 'react-router-dom'
import { AlertStatsCard, RecentAlertsCard, RecentAuditCard, RecentCommandsCard } from '../../../components/dashboard/RecentLists'
import { DeviceStatusBar } from '../../../components/dashboard/DeviceStatusBar'
import { ResourceOverview } from '../../../components/dashboard/ResourceOverview'
import { ServerStatusCard } from '../../../components/dashboard/ServerStatusCard'
import { Button } from '../../../components/common/Button'
import { ErrorBanner } from '../../../components/common/EmptyState'
import { PageHeader } from '../../../components/common/PageHeader'
import { PageLoader } from '../../../components/common/Spinner'
import { StatCard } from '../../../components/common/StatCard'
import { LockPanel } from '../../../components/lockdown/LockPanel'
import { Card } from '../../../components/common/Card'
import { useApi } from '../../../hooks/useApi'
import { useDevices } from '../../../hooks/useDevices'
import { useRealtimeEvent } from '../../../hooks/useRealtime'
import { userApi } from '../../../services/api/userApi'

export function AdminDashboardPage() {
  const nav = useNavigate()
  const dash = useApi(() => userApi.adminDashboard(), [], 12_000)
  const { devices } = useDevices({}, 30_000)
  useRealtimeEvent(['ALERT_CREATED', 'ALERT_UPDATED', 'DEVICE_ONLINE', 'DEVICE_OFFLINE', 'DEVICE_UPDATED', 'COMMAND_RESULT', 'BROADCAST_STATE', 'SESSION_UPDATED'], () => void dash.reload())

  if (dash.loading && !dash.data) return <PageLoader />
  if (!dash.data) return <ErrorBanner message={dash.error ?? 'Không tải được dữ liệu'} onRetry={() => void dash.reload()} />
  const d = dash.data
  const c = d.counts

  return (
    <>
      <PageHeader title="Tổng quan hệ thống" subtitle="Giám sát và điều hành toàn bộ phòng máy"
        actions={<><Button icon="grid" onClick={() => nav('/admin/grid')}>Xem lưới</Button><Button variant="primary" icon="monitor" onClick={() => nav('/admin/devices')}>Quản lý thiết bị</Button></>} />
      {dash.error && <div className="mb-4"><ErrorBanner message={dash.error} onRetry={() => void dash.reload()} /></div>}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Tổng thiết bị" value={c.total} icon="monitor" tone="accent" onClick={() => nav('/admin/devices')} />
        <StatCard label="Online" value={c.online} icon="network" tone="ok" onClick={() => nav('/admin/devices?status=ONLINE')} />
        <StatCard label="Offline" value={c.offline} icon="power" tone="muted" onClick={() => nav('/admin/devices?status=OFFLINE')} />
        <StatCard label="Đã khóa" value={c.locked} icon="lock" tone="warn" />
        <StatCard label="Cảnh báo" value={c.warning} icon="alert" tone="warn" onClick={() => nav('/admin/alerts')} />
        <StatCard label="Nghiêm trọng" value={c.critical} icon="alert" tone="crit" onClick={() => nav('/admin/alerts')} />
        <StatCard label="Phiên đang hoạt động" value={c.activeSessions ?? 0} icon="sessions" tone="info" onClick={() => nav('/admin/sessions')} />
        <StatCard label="Broadcast" value={c.activeBroadcast ?? 0} icon="broadcast" tone={c.activeBroadcast ? 'warn' : 'muted'} onClick={() => nav('/admin/broadcast')} />
      </div>

      <div className="mt-6 grid gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2"><DeviceStatusBar counts={c} /></div>
        <AlertStatsCard stats={d.alertStats ?? []} />
      </div>

      <div className="mt-4"><ResourceOverview devices={devices} /></div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <RecentAlertsCard alerts={d.recentAlerts} alertPath={(id) => `/admin/alerts/${id}`} allPath="/admin/alerts" />
          <div className="grid gap-4 lg:grid-cols-2">
            <RecentCommandsCard items={d.recentCommands ?? []} />
            <RecentAuditCard items={d.recentAudit ?? []} />
          </div>
        </div>
        <div className="space-y-4">
          <ServerStatusCard server={d.server} detailed />
          <Card title="Thao tác nhanh — toàn bộ phòng máy">
            <LockPanel spec={{ scope: 'ALL' }} label="tất cả" size="sm" />
          </Card>
        </div>
      </div>
    </>
  )
}
