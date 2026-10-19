import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Badge } from '../../../components/common/Badge'
import { Button } from '../../../components/common/Button'
import { Callout } from '../../../components/common/Callout'
import { Card } from '../../../components/common/Card'
import { ErrorBanner } from '../../../components/common/EmptyState'
import { Icon } from '../../../components/common/Icon'
import { PageHeader } from '../../../components/common/PageHeader'
import { PageLoader, SkeletonRows } from '../../../components/common/Spinner'
import { Segmented } from '../../../components/common/Tabs'
import { DeviceInfoList } from '../../../components/device/DeviceInfoList'
import { DeviceStatusBadge } from '../../../components/device/DeviceStatusBadge'
import { MetricChart } from '../../../components/device/MetricChart'
import { ResourceTiles } from '../../../components/device/ResourceTiles'
import { ProcessTable, type SortKey } from '../../../components/process/ProcessTable'
import { useApi } from '../../../hooks/useApi'
import { useDevice } from '../../../hooks/useDevices'
import { deviceApi } from '../../../services/api/deviceApi'
import { metricApi } from '../../../services/api/metricApi'
import { processApi } from '../../../services/api/processApi'
import { timeAgo } from '../../../utils/format'

const RANGES = [[15, '15 phút'], [60, '1 giờ'], [180, '3 giờ']] as const

export function UserDeviceDetailPage() {
  const id = Number(useParams().id)
  const nav = useNavigate()
  const { device, loading, error, reload } = useDevice(id)
  const [sort, setSort] = useState<SortKey>('cpu_usage')
  const [desc, setDesc] = useState(true)
  const [minutes, setMinutes] = useState(15)
  const history = useApi(() => metricApi.history(id, minutes, 240), [id, minutes], 10_000)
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
        crumbs={[{ label: 'Thiết bị', to: '/devices' }, ...(device.roomName ? [{ label: device.roomName, to: `/devices?room=${device.roomId ?? ''}` }] : []), { label: device.deviceCode }]}
        title={<span className="num flex flex-wrap items-center gap-3">{device.deviceCode}<DeviceStatusBadge device={device} /></span>}
        subtitle={<>{device.hostname || 'Chưa có hostname'}{device.ipAddress ? <> · <span className="num">{device.ipAddress}</span></> : null}{device.os ? ` · ${device.os}` : ''}</>}
        actions={
          <Button variant="primary" icon="eye" disabled={!canView} onClick={() => nav(`/devices/${id}/view`)}
            title={!online ? 'Thiết bị đang offline' : device.canViewScreen === false ? 'Bạn chưa được cấp quyền xem màn hình' : undefined}>
            Xem màn hình
          </Button>
        }
      />
      <div className="space-y-4">
        {!online && <Callout tone="warn" compact title="Thiết bị đang không hoạt động">Số liệu hiển thị là lần ghi nhận cuối{device.lastSeen ? ` (${timeAgo(device.lastSeen)})` : ''}.</Callout>}
        {online && device.canViewScreen === false && <Callout tone="info" compact icon="eyeOff">Bạn chỉ được xem thông số thiết bị này, chưa có quyền xem màn hình.</Callout>}

        <div className="grid gap-4 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            <Card title="Tài nguyên hiện tại" icon="activity" subtitle={m?.timestamp ? `Cập nhật ${timeAgo(m.timestamp)}` : 'Chưa có số liệu'} actions={<Badge tone={device.connected ? 'ok' : 'muted'} dot pulse={device.connected}>Agent {device.connected ? 'đã kết nối' : 'chưa kết nối'}</Badge>}>
              <ResourceTiles metric={m} offline={!online} />
            </Card>
            <Card title="CPU & RAM" icon="cpu" actions={<Segmented<string> value={String(minutes)} onChange={(v) => setMinutes(Number(v))} size="sm" items={RANGES.map(([v, l]) => ({ key: String(v), label: l }))} />}>
              <MetricChart data={history.data ?? []} series={[{ key: 'cpuUsage', label: 'CPU', color: 'accent' }, { key: 'memoryUsage', label: 'RAM', color: 'info' }]} />
            </Card>
          </div>
          <Card title="Thông tin thiết bị" icon="info"><DeviceInfoList device={device} /></Card>
        </div>

        <Card title="Process đang chạy" icon="list" subtitle={<>12 process hàng đầu · tổng <span className="num font-semibold text-ink">{procs.data?.total ?? 0}</span> · cập nhật {timeAgo(procs.data?.capturedAt)}</>} actions={<Badge tone="muted" size="sm">Chỉ đọc</Badge>} bodyClassName="p-0">
          {procs.loading && !procs.data ? <SkeletonRows rows={5} /> : (
            <ProcessTable rows={procs.data?.items ?? []} sort={sort} desc={desc} onSort={(k) => { if (k === sort) setDesc(!desc); else { setSort(k); setDesc(k !== 'process_name') } }} />
          )}
        </Card>
        <p className="flex items-center gap-1.5 text-xs text-muted"><Icon name="shield" size={13} /> Việc xem thiết bị và màn hình được ghi vào nhật ký hoạt động của bạn.</p>
      </div>
    </>
  )
}
