import { useState } from 'react'
import { Card } from '../../../../components/common/Card'
import { ErrorBanner } from '../../../../components/common/EmptyState'
import { Select } from '../../../../components/common/Field'
import { MetricChart } from '../../../../components/device/MetricChart'
import { useApi } from '../../../../hooks/useApi'
import { metricApi } from '../../../../services/api/metricApi'
import { formatBytes, formatPct, formatRate } from '../../../../utils/format'
import { useDeviceCtx } from './DeviceDetailLayout'

export function MonitoringPage() {
  const { device } = useDeviceCtx()
  const [minutes, setMinutes] = useState(30)
  const { data, error, reload } = useApi(() => metricApi.history(device.id, minutes, 600), [device.id, minutes], 5_000)
  const m = device.metric
  const pts = data ?? []
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="num flex flex-wrap gap-x-6 gap-y-1 text-sm text-muted">
          <span>CPU <b className="text-ink">{formatPct(m?.cpuUsage, 1)}</b></span>
          <span>RAM <b className="text-ink">{formatPct(m?.memoryUsage, 1)}</b>{m?.memoryTotal ? ` (${formatBytes(m.memoryUsed)}/${formatBytes(m.memoryTotal)})` : ''}</span>
          <span>Disk <b className="text-ink">{formatPct(m?.diskUsage, 1)}</b></span>
          <span>↑ <b className="text-ink">{formatRate(m?.networkUpload)}</b> ↓ <b className="text-ink">{formatRate(m?.networkDownload)}</b></span>
        </div>
        <Select className="w-44" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} aria-label="Khoảng thời gian">
          {[[5, '5 phút'], [15, '15 phút'], [30, '30 phút'], [60, '1 giờ'], [180, '3 giờ'], [720, '12 giờ'], [1440, '24 giờ']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </Select>
      </div>
      {error && <ErrorBanner message={error} onRetry={() => void reload()} />}
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="CPU (%)"><MetricChart data={pts} series={[{ key: 'cpuUsage', label: 'CPU', color: '#2dd4bf' }]} /></Card>
        <Card title="RAM (%)"><MetricChart data={pts} series={[{ key: 'memoryUsage', label: 'RAM', color: '#60a5fa' }]} /></Card>
        <Card title="Ổ đĩa (%)"><MetricChart data={pts} series={[{ key: 'diskUsage', label: 'Disk', color: '#fbbf24' }]} /></Card>
        <Card title="Mạng (bytes/giây)"><MetricChart unit="rate" data={pts} series={[{ key: 'networkDownload', label: 'Tải xuống', color: '#34d399' }, { key: 'networkUpload', label: 'Tải lên', color: '#a78bfa' }]} /></Card>
      </div>
    </div>
  )
}
