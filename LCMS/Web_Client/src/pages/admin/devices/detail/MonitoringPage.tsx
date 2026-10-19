import { useState } from 'react'
import { Badge } from '../../../../components/common/Badge'
import { Callout } from '../../../../components/common/Callout'
import { Card } from '../../../../components/common/Card'
import { ErrorBanner } from '../../../../components/common/EmptyState'
import { Icon } from '../../../../components/common/Icon'
import { Segmented } from '../../../../components/common/Tabs'
import { MetricChart } from '../../../../components/device/MetricChart'
import { ResourceTiles } from '../../../../components/device/ResourceTiles'
import { useApi } from '../../../../hooks/useApi'
import { metricApi } from '../../../../services/api/metricApi'
import { timeAgo } from '../../../../utils/format'
import { useDeviceCtx } from './DeviceDetailLayout'

const RANGES = [[5, '5 phút'], [15, '15 phút'], [30, '30 phút'], [60, '1 giờ'], [180, '3 giờ'], [720, '12 giờ'], [1440, '24 giờ']] as const

export function MonitoringPage() {
  const { device } = useDeviceCtx()
  const [minutes, setMinutes] = useState(30)
  const { data, error, reload } = useApi(() => metricApi.history(device.id, minutes, 600), [device.id, minutes], 5_000)
  const m = device.metric
  const pts = data ?? []
  const online = device.status === 'ONLINE'
  const peak = (k: 'cpuUsage' | 'memoryUsage') => (pts.length ? Math.max(...pts.map((p) => p[k])) : null)
  return (
    <div className="space-y-4">
      {!online && <Callout tone="info" compact>Thiết bị đang offline — biểu đồ hiển thị dữ liệu đã lưu, số liệu hiện tại là lần ghi nhận cuối.</Callout>}
      <ResourceTiles metric={m} offline={!online} wide />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <Badge tone={online ? 'ok' : 'muted'} dot pulse={online}>{online ? 'Đang nhận metric' : 'Không nhận metric'}</Badge>
          <span className="flex items-center gap-1"><Icon name="clock" size={12} /> Cập nhật {m?.timestamp ? timeAgo(m.timestamp) : '—'}</span>
          <span className="hidden sm:inline">·</span>
          <span className="num hidden sm:inline">{pts.length} mẫu trong {RANGES.find((r) => r[0] === minutes)?.[1]}</span>
        </div>
        <Segmented<string> value={String(minutes)} onChange={(v) => setMinutes(Number(v))} size="sm" items={RANGES.map(([v, l]) => ({ key: String(v), label: l }))} />
      </div>
      {error && <ErrorBanner message={error} onRetry={() => void reload()} />}
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="CPU" icon="cpu" subtitle={peak('cpuUsage') != null ? `Đỉnh ${peak('cpuUsage')!.toFixed(1)}%` : undefined}><MetricChart data={pts} series={[{ key: 'cpuUsage', label: 'CPU', color: 'accent' }]} /></Card>
        <Card title="RAM" icon="ram" subtitle={peak('memoryUsage') != null ? `Đỉnh ${peak('memoryUsage')!.toFixed(1)}%` : undefined}><MetricChart data={pts} series={[{ key: 'memoryUsage', label: 'RAM', color: 'info' }]} /></Card>
        <Card title="Ổ đĩa" icon="disk"><MetricChart data={pts} series={[{ key: 'diskUsage', label: 'Ổ đĩa', color: 'warn' }]} /></Card>
        <Card title="Mạng" icon="network" subtitle="Bytes mỗi giây"><MetricChart unit="rate" data={pts} series={[{ key: 'networkDownload', label: 'Tải xuống', color: 'ok' }, { key: 'networkUpload', label: 'Tải lên', color: 'accent' }]} /></Card>
      </div>
    </div>
  )
}
