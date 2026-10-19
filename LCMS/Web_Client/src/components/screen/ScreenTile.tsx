import { Link } from 'react-router-dom'
import { useScreenStream } from '../../hooks/useScreenStream'
import type { Device } from '../../types'
import { cx } from '../../utils/cx'
import { DeviceStatusBadge } from '../device/DeviceStatusBadge'
import { Icon } from '../common/Icon'
import { Spinner } from '../common/Spinner'

/** Ô nhỏ trong Grid View: ảnh thu nhỏ, FPS thấp. */
export function ScreenTile({ device, to }: { device: Device; to: string }) {
  const canWatch = device.status === 'ONLINE' && device.enabled && device.canViewScreen !== false
  const { imgRef, stats } = useScreenStream(device.id, 'GRID', canWatch)
  const live = stats.state === 'live'
  const connecting = canWatch && (stats.state === 'connecting' || stats.state === 'idle')
  const reason = device.status !== 'ONLINE' ? 'Thiết bị offline' : device.canViewScreen === false ? 'Chưa được cấp quyền xem' : stats.state === 'error' ? stats.message : 'Đang kết nối...'
  return (
    <Link to={to} className="card card-hover group block overflow-hidden">
      <div className="relative aspect-video bg-[#05080f]">
        <img ref={imgRef} alt={`Màn hình ${device.deviceCode}`} className={cx('h-full w-full object-contain', !live && 'invisible')} draggable={false} />
        {!live && (
          <div className="surface-grid absolute inset-0 grid place-items-center px-3 text-center text-xs text-muted [mask-image:radial-gradient(ellipse_at_center,black,transparent_80%)]">
            <div className="flex flex-col items-center gap-2">
              {connecting ? <Spinner size={20} /> : <Icon name={device.locked ? 'lock' : device.status !== 'ONLINE' ? 'wifiOff' : 'eyeOff'} size={22} />}
              <p>{reason}</p>
            </div>
          </div>
        )}
        {live && (
          <>
            <span className="absolute left-2 top-2 flex items-center gap-1.5 rounded-md bg-black/60 px-1.5 py-0.5 text-2xs font-semibold text-white/90 backdrop-blur">
              <span className="relative flex h-1.5 w-1.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-crit opacity-75" /><span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-crit" /></span>
              LIVE
            </span>
            <span className="num absolute right-2 top-2 rounded-md bg-black/60 px-1.5 py-0.5 text-2xs text-white/80 backdrop-blur">{stats.fps} fps</span>
          </>
        )}
        <div className="pointer-events-none absolute inset-0 grid place-items-center bg-black/0 opacity-0 transition group-hover:bg-black/30 group-hover:opacity-100">
          <span className="flex items-center gap-1.5 rounded-lg bg-white/15 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur"><Icon name="fullscreen" size={14} /> Mở toàn màn hình</span>
        </div>
      </div>
      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
        <div className="min-w-0">
          <div className="num truncate text-sm font-semibold group-hover:text-accent">{device.deviceCode}</div>
          <div className="truncate text-2xs text-muted">{device.hostname || device.ipAddress || '—'}</div>
        </div>
        <DeviceStatusBadge device={device} />
      </div>
    </Link>
  )
}
