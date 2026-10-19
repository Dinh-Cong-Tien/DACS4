import { useRef, type ReactNode } from 'react'
import { useRemoteInput } from '../../hooks/useRemoteInput'
import { useScreenStream } from '../../hooks/useScreenStream'
import { cx } from '../../utils/cx'
import { Badge } from '../common/Badge'
import { Button } from '../common/Button'
import { Icon, type IconName } from '../common/Icon'
import { Spinner } from '../common/Spinner'

function Chip({ icon, label, value }: { icon: IconName; label: string; value: string }) {
  return (
    <span className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-surface2 px-2.5 text-xs text-muted">
      <Icon name={icon} size={13} />
      <span className="hidden sm:inline">{label}</span>
      <span className="num font-semibold text-ink">{value}</span>
    </span>
  )
}

/** Màn hình trực tiếp (Focus). Khi controlEnabled, chuột/bàn phím trên khung này được chuyển tới máy từ xa. */
export function ScreenViewer({ deviceId, controlEnabled = false, onStop, toolbarExtra, cursorHint }: {
  deviceId: number
  controlEnabled?: boolean
  onStop?: () => void
  toolbarExtra?: ReactNode
  cursorHint?: string
}) {
  const { imgRef, stats } = useScreenStream(deviceId, 'FOCUS', true)
  const boxRef = useRef<HTMLDivElement>(null)
  const input = useRemoteInput(deviceId, controlEnabled && stats.state === 'live', imgRef)

  const goFullscreen = () => {
    const el = boxRef.current
    if (!el) return
    if (document.fullscreenElement) void document.exitFullscreen()
    else void el.requestFullscreen?.()
  }

  const live = stats.state === 'live'
  const connecting = stats.state === 'connecting' || stats.state === 'idle'
  const statusLabel = live ? 'Đang xem trực tiếp' : stats.state === 'connecting' ? 'Đang kết nối' : stats.state === 'ended' ? 'Đã kết thúc' : stats.state === 'error' ? 'Lỗi' : 'Chờ'
  return (
    <div className="space-y-3">
      <div className="card flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={live ? 'ok' : stats.state === 'error' ? 'crit' : stats.state === 'ended' ? 'muted' : 'info'} dot pulse={live || connecting}>{statusLabel}</Badge>
          {controlEnabled && live && <Badge tone="accent" solid><Icon name="mouse" size={11} /> Đang điều khiển</Badge>}
          <Chip icon="zap" label="FPS" value={String(stats.fps)} />
          <Chip icon="clock" label="Độ trễ" value={stats.latencyMs == null ? '—' : `${stats.latencyMs} ms`} />
          <Chip icon="monitor" label="Độ phân giải" value={stats.width ? `${stats.width}×${stats.height}` : '—'} />
        </div>
        <div className="flex items-center gap-2">
          {toolbarExtra}
          <Button size="sm" icon="fullscreen" onClick={goFullscreen}>Toàn màn hình</Button>
          {onStop && <Button size="sm" variant="danger" icon="stop" onClick={onStop}>Dừng xem</Button>}
        </div>
      </div>

      <div
        ref={boxRef}
        {...input}
        className={cx(
          'relative grid aspect-video w-full place-items-center overflow-hidden rounded-2xl border bg-[#05080f] shadow-raised outline-none transition',
          controlEnabled && live ? 'border-accent ring-4 ring-accent/20' : 'border-line',
          controlEnabled && live && 'cursor-crosshair',
        )}
      >
        <img ref={imgRef} alt="Màn hình thiết bị" className={cx('h-full w-full select-none object-contain', !live && 'invisible')} draggable={false} />
        {!live && (
          <div className="surface-grid absolute inset-0 grid place-items-center p-6 text-center [mask-image:radial-gradient(ellipse_at_center,black,transparent_85%)]">
            {connecting ? (
              <div className="flex flex-col items-center gap-3 text-sm text-muted">
                <span className="grid h-12 w-12 place-items-center rounded-2xl border border-line bg-surface/80 shadow-card"><Spinner size={22} /></span>
                {stats.message || 'Đang kết nối tới máy...'}
              </div>
            ) : (
              <div className="max-w-md space-y-3">
                <span className={cx('mx-auto grid h-14 w-14 place-items-center rounded-2xl border border-line bg-surface/80 shadow-card', stats.state === 'error' ? 'text-crit' : 'text-muted')}>
                  <Icon name={stats.state === 'error' ? 'wifiOff' : 'monitor'} size={26} />
                </span>
                <p className={cx('text-sm font-medium', stats.state === 'error' ? 'text-crit' : 'text-ink')}>{stats.message || 'Không có hình ảnh'}</p>
                {stats.state === 'ended' && onStop && <Button size="sm" onClick={onStop} icon="arrowLeft">Quay lại</Button>}
              </div>
            )}
          </div>
        )}
        {live && (
          <span className="pointer-events-none absolute left-3 top-3 flex items-center gap-1.5 rounded-md bg-black/60 px-2 py-1 text-2xs font-semibold text-white/90 backdrop-blur">
            <span className="relative flex h-1.5 w-1.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-crit opacity-75" /><span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-crit" /></span>
            LIVE
          </span>
        )}
        {controlEnabled && live && cursorHint && (
          <div className="pointer-events-none absolute bottom-3 left-3 flex items-center gap-2 rounded-lg bg-black/60 px-2.5 py-1.5 text-[11px] text-white/85 backdrop-blur">
            <Icon name="keyboard" size={13} /> {cursorHint}
          </div>
        )}
      </div>
    </div>
  )
}
