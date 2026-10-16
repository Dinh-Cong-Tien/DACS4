import { useRef, type ReactNode } from 'react'
import { useRemoteInput } from '../../hooks/useRemoteInput'
import { useScreenStream } from '../../hooks/useScreenStream'
import { cx } from '../../utils/cx'
import { Button } from '../common/Button'
import { Icon } from '../common/Icon'
import { Spinner } from '../common/Spinner'
import { Badge } from '../common/Badge'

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
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Badge tone={live ? 'ok' : stats.state === 'error' ? 'crit' : 'info'} dot>
            {live ? 'Đang xem trực tiếp' : stats.state === 'connecting' ? 'Đang kết nối' : stats.state === 'ended' ? 'Đã kết thúc' : stats.state === 'error' ? 'Lỗi' : 'Chờ'}
          </Badge>
          <span className="num rounded-md bg-surface2 px-2 py-1 text-muted">FPS {stats.fps}</span>
          <span className="num rounded-md bg-surface2 px-2 py-1 text-muted">Độ trễ {stats.latencyMs == null ? '—' : `${stats.latencyMs} ms`}</span>
          <span className="num rounded-md bg-surface2 px-2 py-1 text-muted">{stats.width ? `${stats.width}×${stats.height}` : '—'}</span>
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
          'relative grid aspect-video w-full place-items-center overflow-hidden rounded-xl border bg-black outline-none',
          controlEnabled && live ? 'border-accent ring-2 ring-accent/30' : 'border-line',
          controlEnabled && live && 'cursor-crosshair',
        )}
      >
        <img ref={imgRef} alt="Màn hình thiết bị" className={cx('h-full w-full select-none object-contain', !live && 'invisible')} draggable={false} />
        {!live && (
          <div className="absolute inset-0 grid place-items-center p-6 text-center">
            {stats.state === 'connecting' || stats.state === 'idle' ? (
              <div className="flex items-center gap-3 text-sm text-muted"><Spinner /> {stats.message || 'Đang kết nối...'}</div>
            ) : (
              <div className="max-w-md space-y-2">
                <Icon name="monitor" size={34} className="mx-auto text-muted" />
                <p className={cx('text-sm', stats.state === 'error' ? 'text-crit' : 'text-muted')}>{stats.message || 'Không có hình ảnh'}</p>
              </div>
            )}
          </div>
        )}
        {controlEnabled && live && cursorHint && <div className="pointer-events-none absolute bottom-2 left-2 rounded bg-black/60 px-2 py-1 text-[11px] text-white/80">{cursorHint}</div>}
      </div>
    </div>
  )
}
