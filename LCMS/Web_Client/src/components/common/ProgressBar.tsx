import { cx } from '../../utils/cx'
import { usageTone } from '../../utils/format'

const FILL = { ok: 'bg-ok', warn: 'bg-warn', crit: 'bg-crit' }

export function ProgressBar({ value, label, className, thin }: { value?: number | null; label?: string; className?: string; thin?: boolean }) {
  const v = value == null ? 0 : Math.max(0, Math.min(100, value))
  return (
    <div className={className}>
      {label !== undefined && (
        <div className="mb-1 flex justify-between text-xs">
          <span className="text-muted">{label}</span>
          <span className="num">{value == null ? '—' : `${v.toFixed(0)}%`}</span>
        </div>
      )}
      <div className={cx('w-full overflow-hidden rounded-full bg-line/70', thin ? 'h-1' : 'h-1.5')} role="progressbar" aria-valuenow={Math.round(v)} aria-valuemin={0} aria-valuemax={100}>
        <div className={cx('h-full rounded-full transition-all duration-500', FILL[usageTone(value)])} style={{ width: `${v}%` }} />
      </div>
    </div>
  )
}
