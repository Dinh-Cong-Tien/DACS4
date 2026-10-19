import { useNavigate } from 'react-router-dom'
import { AlertStatsCard, RecentAlertsCard, RecentAuditCard, RecentCommandsCard } from '../../../components/dashboard/RecentLists'
import { DeviceStatusBar } from '../../../components/dashboard/DeviceStatusBar'
import { ResourceOverview } from '../../../components/dashboard/ResourceOverview'
import { ServerStatusCard } from '../../../components/dashboard/ServerStatusCard'
import { Badge } from '../../../components/common/Badge'
import { Button } from '../../../components/common/Button'
import { Card, SectionTitle } from '../../../components/common/Card'
import { ErrorBanner } from '../../../components/common/EmptyState'
import { PageHeader } from '../../../components/common/PageHeader'
import { PageLoader } from '../../../components/common/Spinner'
import { StatCard } from '../../../components/common/StatCard'
import { LockPanel } from '../../../components/lockdown/LockPanel'
import { useApi } from '../../../hooks/useApi'
import { useAuth } from '../../../hooks/useAuth'
import { useDevices } from '../../../hooks/useDevices'
import { useRealtimeEvent } from '../../../hooks/useRealtime'
import { userApi } from '../../../services/api/userApi'
import { useLive } from '../../../stores/liveStore'
import { formatPct } from '../../../utils/format'

function greeting() {
  const h = new Date().getHours()
  return h < 11 ? 'Chào buổi sáng' : h < 14 ? 'Chào buổi trưa' : h < 18 ? 'Chào buổi chiều' : 'Chào buổi tối'
}

export function AdminDashboardPage() {
  const nav = useNavigate()
  const { user } = useAuth()
  const conn = useLive((s) => s.connection)
  const dash = useApi(() => userApi.adminDashboard(), [], 12_000)
  const { devices } = useDevices({}, 30_000)
  useRealtimeEvent(['ALERT_CREATED', 'ALERT_UPDATED', 'DEVICE_ONLINE', 'DEVICE_OFFLINE', 'DEVICE_UPDATED', 'COMMAND_RESULT', 'BROADCAST_STATE', 'SESSION_UPDATED'], () => void dash.reload())

  if (dash.loading && !dash.data) return <PageLoader />
  if (!dash.data) return <ErrorBanner message={dash.error ?? 'Không tải được dữ liệu'} onRetry={() => void dash.reload()} />
  const d = dash.data
  const c = d.counts
  const onlineWithMetric = devices.filter((x) => x.status === 'ONLINE' && x.metric)
  const avgCpu = onlineWithMetric.length ? onlineWithMetric.reduce((n, x) => n + x.metric!.cpuUsage, 0) / onlineWithMetric.length : null
  const avgRam = onlineWithMetric.length ? onlineWithMetric.reduce((n, x) => n + x.metric!.memoryUsage, 0) / onlineWithMetric.length : null
  const onlinePct = c.total ? Math.round((c.online / c.total) * 100) : 0

  return (
    <>
      <PageHeader
        eyebrow={`${greeting()}, ${user?.fullName ?? 'Admin'}`}
        title="Tổng quan hệ thống"
        subtitle="Giám sát và điều hành toàn bộ phòng máy theo mô hình Client–Server qua mạng LAN"
        meta={
          <>
            <Badge tone={conn === 'open' ? 'ok' : 'warn'} dot pulse={conn === 'open'}>{conn === 'open' ? 'Realtime đã kết nối' : 'Realtime đang kết nối lại'}</Badge>
            <Badge tone={d.server.status === 'UP' ? 'ok' : 'crit'} dot>Máy chủ {d.server.status === 'UP' ? 'hoạt động' : 'lỗi'}</Badge>
            <Badge tone="muted"><span className="num">{d.server.connectedAgents}</span>&nbsp;Agent qua TCP</Badge>
          </>
        }
        actions={<><Button icon="grid" onClick={() => nav('/admin/grid')}>Lưới màn hình</Button><Button variant="primary" icon="monitor" onClick={() => nav('/admin/devices')}>Quản lý thiết bị</Button></>}
      />
      {dash.error && <div className="mb-4"><ErrorBanner message={dash.error} onRetry={() => void dash.reload()} /></div>}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Tổng thiết bị" value={c.total} icon="monitor" tone="accent" hint={`${onlinePct}% đang online`} onClick={() => nav('/admin/devices')} />
        <StatCard label="Online" value={c.online} icon="wifi" tone="ok" hint={avgCpu != null ? `CPU TB ${formatPct(avgCpu)} · RAM TB ${formatPct(avgRam)}` : undefined} onClick={() => nav('/admin/devices?status=ONLINE')} />
        <StatCard label="Offline" value={c.offline} icon="wifiOff" tone="muted" onClick={() => nav('/admin/devices?status=OFFLINE')} />
        <StatCard label="Đã khóa" value={c.locked} icon="lock" tone={c.locked ? 'warn' : 'muted'} hint={c.locked ? 'máy đang bị khóa' : 'không máy nào bị khóa'} />
        <StatCard label="Cảnh báo đang mở" value={c.warning} icon="alert" tone={c.warning ? 'warn' : 'muted'} onClick={() => nav('/admin/alerts')} />
        <StatCard label="Nghiêm trọng" value={c.critical} icon="zap" tone={c.critical ? 'crit' : 'muted'} onClick={() => nav('/admin/alerts')} />
        <StatCard label="Phiên đang hoạt động" value={c.activeSessions ?? 0} icon="sessions" tone="info" hint="xem / điều khiển" onClick={() => nav('/admin/sessions')} />
        <StatCard label="Broadcast" value={c.activeBroadcast ?? 0} icon="broadcast" tone={c.activeBroadcast ? 'warn' : 'muted'} hint={c.activeBroadcast ? 'đang phát' : 'không phát'} onClick={() => nav('/admin/broadcast')} />
      </div>

      <SectionTitle className="mt-8">Trạng thái phòng máy</SectionTitle>
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2"><DeviceStatusBar counts={c} /></div>
        <AlertStatsCard stats={d.alertStats ?? []} />
      </div>

      <SectionTitle className="mt-8">Tài nguyên máy trạm</SectionTitle>
      <ResourceOverview devices={devices} linkTo={(x) => `/admin/devices/${x.id}`} />

      <SectionTitle className="mt-8">Hoạt động gần đây</SectionTitle>
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <RecentAlertsCard alerts={d.recentAlerts} alertPath={(id) => `/admin/alerts/${id}`} allPath="/admin/alerts" />
          <div className="grid gap-4 2xl:grid-cols-2">
            <RecentCommandsCard items={d.recentCommands ?? []} />
            <RecentAuditCard items={d.recentAudit ?? []} />
          </div>
        </div>
        <div className="space-y-4">
          <ServerStatusCard server={d.server} detailed />
          <Card title="Thao tác nhanh" icon="zap" subtitle="Áp dụng cho toàn bộ phòng máy">
            <LockPanel spec={{ scope: 'ALL' }} label="tất cả" size="sm" compact />
          </Card>
        </div>
      </div>
    </>
  )
}
