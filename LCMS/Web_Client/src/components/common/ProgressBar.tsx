import { cx } from '../../utils/cx'
import { usageTone } from '../../utils/format'

const FILL = { ok: 'bg-ok', warn: 'bg-warn', crit: 'bg-crit', accent: 'bg-accent', info: 'bg-info' }

export function ProgressBar({ value, label, className, thin, tone, sub }: {
  value?: number | null
  label?: string
  className?: string
  thin?: boolean
  tone?: keyof typeof FILL
  /** Chữ nhỏ bên phải, ví dụ "3.2 / 8 GB" */
  sub?: string
}) {
  const v = value == null ? 0 : Math.max(0, Math.min(100, value))
  const t = tone ?? usageTone(value)
  return (
    <div className={className}>
      {label !== undefined && (
        <div className="mb-1.5 flex items-baseline justify-between gap-2 text-xs">
          <span className="font-medium text-muted">{label}</span>
          <span className="flex items-baseline gap-1.5">
            {sub && <span className="num text-2xs text-muted">{sub}</span>}
            <span className={cx('num font-semibold', t === 'crit' ? 'text-crit' : t === 'warn' ? 'text-warn' : 'text-ink')}>{value == null ? '—' : `${v.toFixed(0)}%`}</span>
          </span>
        </div>
      )}
      <div className={cx('w-full overflow-hidden rounded-full bg-line/60', thin ? 'h-1' : 'h-1.5')} role="progressbar" aria-valuenow={Math.round(v)} aria-valuemin={0} aria-valuemax={100}>
        <div className={cx('h-full rounded-full transition-[width] duration-500 ease-out', FILL[t])} style={{ width: `${v}%` }} />
      </div>
    </div>
  )
}
