import { Link } from 'react-router-dom'
import type { Device } from '../../types'
import { cx } from '../../utils/cx'
import { formatPct, timeAgo } from '../../utils/format'
import { Icon } from '../common/Icon'
import { ProgressBar } from '../common/ProgressBar'
import { DeviceStatusBadge } from './DeviceStatusBadge'

export function DeviceCard({ device, to }: { device: Device; to: string }) {
  const online = device.status === 'ONLINE' && device.metric
  return (
    <Link to={to} className="card card-hover group block p-4">
      <div className="mb-4 flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-3">
          <span className={cx('grid h-10 w-10 shrink-0 place-items-center rounded-xl transition', online ? 'bg-accent/10 text-accent' : 'bg-surface3 text-muted', device.locked && 'bg-warn/[0.12] text-warn')}>
            <Icon name={device.locked ? 'lock' : 'monitor'} size={19} />
          </span>
          <div className="min-w-0">
            <div className="num truncate font-semibold group-hover:text-accent">{device.deviceCode}</div>
            <div className="truncate text-xs text-muted">{device.hostname || '—'} · {device.roomName || 'Chưa gán phòng'}</div>
          </div>
        </div>
        <DeviceStatusBadge device={device} />
      </div>
      {online ? (
        <div className="space-y-3">
          <ProgressBar value={device.metric!.cpuUsage} label="CPU" thin />
          <ProgressBar value={device.metric!.memoryUsage} label="RAM" thin tone="info" />
          <div className="num flex items-center justify-between border-t border-line/70 pt-3 text-2xs text-muted">
            <span className="flex items-center gap-1"><Icon name="disk" size={12} /> {formatPct(device.metric!.diskUsage)}</span>
            <span>{device.ipAddress || '—'}</span>
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-line py-5 text-xs text-muted">
          <Icon name="wifiOff" size={14} /> Không có dữ liệu realtime{device.lastSeen ? ` · ${timeAgo(device.lastSeen)}` : ''}
        </div>
      )}
    </Link>
  )
}
