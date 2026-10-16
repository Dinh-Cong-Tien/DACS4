import type { Device } from '../../types'
import { formatPct, formatRate } from '../../utils/format'
import { Card } from '../common/Card'
import { EmptyState } from '../common/EmptyState'
import { ProgressBar } from '../common/ProgressBar'

function Top({ devices, pick, title }: { devices: Device[]; pick: (d: Device) => number; title: string }) {
  const rows = devices.filter((d) => d.status === 'ONLINE' && d.metric).sort((a, b) => pick(b) - pick(a)).slice(0, 8)
  return (
    <Card title={title}>
      {rows.length === 0 ? <EmptyState icon="monitor" title="Chưa có thiết bị online" /> : (
        <ul className="space-y-3">
          {rows.map((d) => (
            <li key={d.id}>
              <div className="mb-1 flex justify-between text-xs"><span className="font-medium">{d.deviceCode}</span><span className="num text-muted">{formatPct(pick(d))}</span></div>
              <ProgressBar value={pick(d)} thin />
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

/** Tổng quan CPU / RAM / Network của các thiết bị đang online. */
export function ResourceOverview({ devices }: { devices: Device[] }) {
  const net = devices.filter((d) => d.status === 'ONLINE' && d.metric).sort((a, b) => (b.metric!.networkDownload + b.metric!.networkUpload) - (a.metric!.networkDownload + a.metric!.networkUpload)).slice(0, 8)
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Top devices={devices} pick={(d) => d.metric!.cpuUsage} title="CPU" />
      <Top devices={devices} pick={(d) => d.metric!.memoryUsage} title="RAM" />
      <Card title="Mạng">
        {net.length === 0 ? <EmptyState icon="network" title="Chưa có dữ liệu mạng" /> : (
          <ul className="divide-y divide-line/60">
            {net.map((d) => (
              <li key={d.id} className="flex items-center justify-between py-2 text-xs">
                <span className="font-medium">{d.deviceCode}</span>
                <span className="num text-muted">↑ {formatRate(d.metric!.networkUpload)} · ↓ {formatRate(d.metric!.networkDownload)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}
