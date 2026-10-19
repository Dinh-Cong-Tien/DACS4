import type { Metric } from '../../types'
import { cx } from '../../utils/cx'
import { formatBytes, formatPct, formatRate, usageTone } from '../../utils/format'
import { Icon, type IconName } from '../common/Icon'
import { ProgressBar } from '../common/ProgressBar'

const TONE_TEXT = { ok: 'text-ok', warn: 'text-warn', crit: 'text-crit' }

function Tile({ icon, label, value, sub, pct, tone }: { icon: IconName; label: string; value: string; sub?: string; pct?: number | null; tone?: 'ok' | 'warn' | 'crit' | 'info' | 'accent' }) {
  const t = tone ?? usageTone(pct)
  return (
    <div className="rounded-xl border border-line bg-surface2/50 p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="flex shrink-0 items-center gap-2 whitespace-nowrap text-xs font-medium text-muted"><Icon name={icon} size={14} /> {label}</span>
        {sub && <span className="num truncate text-2xs text-muted" title={sub}>{sub}</span>}
      </div>
      <div className={cx('num mt-2 text-2xl font-bold leading-none', t === 'ok' || t === 'info' || t === 'accent' ? 'text-ink' : TONE_TEXT[t])}>{value}</div>
      {pct != null && <ProgressBar value={pct} thin className="mt-3" tone={tone === 'info' ? 'info' : undefined} />}
    </div>
  )
}

/** 4 ô CPU / RAM / Ổ đĩa / Mạng của một thiết bị. */
export function ResourceTiles({ metric: m, offline, wide }: { metric?: Metric | null; offline?: boolean; /** Khi đặt trong vùng rộng toàn trang: 4 cột từ xl */ wide?: boolean }) {
  return (
    <div className={cx('grid gap-3 sm:grid-cols-2', wide ? 'xl:grid-cols-4' : '2xl:grid-cols-4', offline && 'opacity-60')}>
      <Tile icon="cpu" label="CPU" value={formatPct(m?.cpuUsage, 1)} pct={m?.cpuUsage} />
      <Tile icon="ram" label="RAM" value={formatPct(m?.memoryUsage, 1)} pct={m?.memoryUsage} sub={m?.memoryTotal ? `${formatBytes(m.memoryUsed)} / ${formatBytes(m.memoryTotal)}` : undefined} />
      <Tile icon="disk" label="Ổ đĩa" value={formatPct(m?.diskUsage, 1)} pct={m?.diskUsage} sub={m?.diskTotal ? `${formatBytes(m.diskUsed)} / ${formatBytes(m.diskTotal)}` : undefined} />
      <div className="rounded-xl border border-line bg-surface2/50 p-4">
        <span className="flex items-center gap-2 text-xs font-medium text-muted"><Icon name="network" size={14} /> Mạng</span>
        <div className="num mt-2 space-y-1.5 text-sm">
          <div className="flex items-center justify-between gap-2"><span className="flex items-center gap-1.5 whitespace-nowrap text-muted"><Icon name="arrowUp" size={12} /> Tải lên</span><span className="whitespace-nowrap font-semibold">{formatRate(m?.networkUpload)}</span></div>
          <div className="flex items-center justify-between gap-2"><span className="flex items-center gap-1.5 whitespace-nowrap text-muted"><Icon name="arrowDown" size={12} /> Tải xuống</span><span className="whitespace-nowrap font-semibold">{formatRate(m?.networkDownload)}</span></div>
        </div>
      </div>
    </div>
  )
}
