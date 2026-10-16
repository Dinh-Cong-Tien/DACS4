import { Link } from 'react-router-dom'
import type { Device } from '../../types'
import { formatPct } from '../../utils/format'
import { ProgressBar } from '../common/ProgressBar'
import { DeviceStatusBadge } from './DeviceStatusBadge'

export function DeviceCard({ device, to }: { device: Device; to: string }) {
  const online = device.status === 'ONLINE' && device.metric
  return (
    <Link to={to} className="card block p-4 transition hover:-translate-y-0.5 hover:border-accent/50">
      <div className="mb-3 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate font-semibold">{device.deviceCode}</div>
          <div className="truncate text-xs text-muted">{device.hostname || '—'} · {device.roomName || 'Chưa gán phòng'}</div>
        </div>
        <DeviceStatusBadge device={device} />
      </div>
      {online ? (
        <div className="space-y-2.5">
          <ProgressBar value={device.metric!.cpuUsage} label="CPU" />
          <ProgressBar value={device.metric!.memoryUsage} label="RAM" />
          <div className="num flex justify-between pt-1 text-[11px] text-muted">
            <span>Disk {formatPct(device.metric!.diskUsage)}</span>
            <span>{device.ipAddress}</span>
          </div>
        </div>
      ) : (
        <div className="py-5 text-center text-xs text-muted">Không có dữ liệu realtime</div>
      )}
    </Link>
  )
}
