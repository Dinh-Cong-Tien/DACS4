import { Link } from 'react-router-dom'
import { useScreenStream } from '../../hooks/useScreenStream'
import type { Device } from '../../types'
import { cx } from '../../utils/cx'
import { DeviceStatusBadge } from '../device/DeviceStatusBadge'
import { Icon } from '../common/Icon'

/** Ô nhỏ trong Grid View: ảnh thu nhỏ, FPS thấp. */
export function ScreenTile({ device, to }: { device: Device; to: string }) {
  const canWatch = device.status === 'ONLINE' && device.enabled && device.canViewScreen !== false
  const { imgRef, stats } = useScreenStream(device.id, 'GRID', canWatch)
  const live = stats.state === 'live'
  return (
    <Link to={to} className="card group block overflow-hidden transition hover:border-accent/60">
      <div className="relative aspect-video bg-black">
        <img ref={imgRef} alt={`Màn hình ${device.deviceCode}`} className={cx('h-full w-full object-contain', !live && 'invisible')} draggable={false} />
        {!live && (
          <div className="absolute inset-0 grid place-items-center px-3 text-center text-xs text-muted">
            <div className="space-y-1">
              <Icon name={device.locked ? 'lock' : 'monitor'} size={22} className="mx-auto" />
              <p>
                {device.status !== 'ONLINE' ? 'Thiết bị offline' : device.canViewScreen === false ? 'Chưa được cấp quyền xem' : stats.state === 'error' ? stats.message : 'Đang kết nối...'}
              </p>
            </div>
          </div>
        )}
        {live && <span className="num absolute right-1.5 top-1.5 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-white/80">{stats.fps} fps</span>}
      </div>
      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <span className="truncate text-sm font-medium group-hover:text-accent">{device.deviceCode}</span>
        <DeviceStatusBadge device={device} />
      </div>
    </Link>
  )
}
