import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Badge } from '../../../components/common/Badge'
import { Button } from '../../../components/common/Button'
import { Card } from '../../../components/common/Card'
import { ErrorBanner } from '../../../components/common/EmptyState'
import { PageHeader } from '../../../components/common/PageHeader'
import { ProgressBar } from '../../../components/common/ProgressBar'
import { PageLoader } from '../../../components/common/Spinner'
import { DeviceInfoList } from '../../../components/device/DeviceInfoList'
import { DeviceStatusBadge } from '../../../components/device/DeviceStatusBadge'
import { MetricChart } from '../../../components/device/MetricChart'
import { ProcessTable, type SortKey } from '../../../components/process/ProcessTable'
import { useApi } from '../../../hooks/useApi'
import { useDevice } from '../../../hooks/useDevices'
import { deviceApi } from '../../../services/api/deviceApi'
import { metricApi } from '../../../services/api/metricApi'
import { processApi } from '../../../services/api/processApi'
import { formatBytes, formatPct, formatRate } from '../../../utils/format'

export function UserDeviceDetailPage() {
  const id = Number(useParams().id)
  const nav = useNavigate()
  const { device, loading, error, reload } = useDevice(id)
  const [sort, setSort] = useState<SortKey>('cpu_usage')
  const [desc, setDesc] = useState(true)
  const history = useApi(() => metricApi.history(id, 15, 180), [id], 10_000)
  const procs = useApi(() => processApi.list(id, { sort, desc, limit: 12 }), [id, sort, desc], 6_000)

  useEffect(() => {
    void deviceApi.viewed(id).catch(() => undefined) // ghi nhận VIEW_DEVICE
  }, [id])

  if (loading && !device) return <PageLoader />
  if (!device) return <ErrorBanner message={error ?? 'Không tìm thấy thiết bị'} onRetry={() => void reload()} />
  const m = device.metric
  const online = device.status === 'ONLINE'
  const canView = online && device.canViewScreen !== false

  return (
    <>
      <PageHeader
        title={<span className="flex items-center gap-3">{device.deviceCode}<DeviceStatusBadge device={device} /></span>}
        subtitle={<><Link to="/devices" className="text-accent hover:underline">Thiết bị</Link> / {device.hostname || device.deviceCode}</>}
        actions={
          <Button variant="primary" icon="eye" disabled={!canView} onClick={() => nav(`/devices/${id}/view`)}
            title={!online ? 'Thiết bị đang offline' : device.canViewScreen === false ? 'Bạn chưa được cấp quyền xem màn hình' : undefined}>
            Xem màn hình
          </Button>
        }
      />
      {!online && <div className="mb-4 rounded-lg border border-warn/40 bg-warn/10 px-4 py-2.5 text-sm text-warn">Thiết bị đang không hoạt động — số liệu hiển thị là lần ghi nhận cuối.</div>}
      {online && device.canViewScreen === false && <div className="mb-4 rounded-lg border border-line bg-surface2 px-4 py-2.5 text-sm text-muted">Bạn chỉ được xem thông số thiết bị này, chưa có quyền xem màn hình.</div>}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Thông tin thiết bị"><DeviceInfoList device={device} /></Card>
        <div className="space-y-4 lg:col-span-2">
          <Card title="Tài nguyên hiện tại">
            <div className="grid gap-5 sm:grid-cols-2">
              <ProgressBar value={m?.cpuUsage} label="CPU" />
              <ProgressBar value={m?.memoryUsage} label={`RAM${m?.memoryTotal ? ` (${formatBytes(m.memoryUsed)} / ${formatBytes(m.memoryTotal)})` : ''}`} />
              <ProgressBar value={m?.diskUsage} label={`Ổ đĩa${m?.diskTotal ? ` (${formatBytes(m.diskUsed)} / ${formatBytes(m.diskTotal)})` : ''}`} />
              <div className="text-sm">
                <div className="mb-1 text-xs text-muted">Mạng</div>
                <div className="num">↑ {formatRate(m?.networkUpload)} &nbsp; ↓ {formatRate(m?.networkDownload)}</div>
              </div>
            </div>
            <div className="mt-5 flex flex-wrap gap-2 text-xs">
              <Badge tone={device.connected ? 'ok' : 'muted'} dot>Kết nối: {device.connected ? 'tốt' : 'không có'}</Badge>
              <Badge tone="info">CPU {formatPct(m?.cpuUsage)}</Badge>
              <Badge tone="info">RAM {formatPct(m?.memoryUsage)}</Badge>
            </div>
          </Card>
          <Card title="CPU & RAM — 15 phút gần nhất">
            <MetricChart data={history.data ?? []} series={[{ key: 'cpuUsage', label: 'CPU', color: '#2dd4bf' }, { key: 'memoryUsage', label: 'RAM', color: '#60a5fa' }]} />
          </Card>
        </div>
      </div>

      <Card title="Process đang chạy" subtitle={`Hiển thị 12 process hàng đầu · tổng ${procs.data?.total ?? 0}`} className="mt-4" bodyClassName="p-0">
        <ProcessTable rows={procs.data?.items ?? []} sort={sort} desc={desc} onSort={(k) => { if (k === sort) setDesc(!desc); else { setSort(k); setDesc(true) } }} />
      </Card>
    </>
  )
}
