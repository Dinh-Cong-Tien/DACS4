import type { ReactNode } from 'react'
import type { Tone } from '../../constants'
import { cx } from '../../utils/cx'
import { Icon, type IconName } from './Icon'
import { Sparkline } from './Sparkline'

const TONE: Record<Tone, string> = {
  ok: 'text-ok bg-ok/[0.12]',
  warn: 'text-warn bg-warn/[0.12]',
  crit: 'text-crit bg-crit/[0.12]',
  info: 'text-info bg-info/[0.12]',
  accent: 'text-accent bg-accent/[0.12]',
  muted: 'text-muted bg-muted/[0.12]',
}
const RING: Record<Tone, string> = {
  ok: 'from-ok/40', warn: 'from-warn/40', crit: 'from-crit/40', info: 'from-info/40', accent: 'from-accent/40', muted: 'from-muted/30',
}

export function StatCard({ label, value, icon, tone = 'accent', hint, trend, spark, onClick, className }: {
  label: string
  value: ReactNode
  icon: IconName
  tone?: Tone
  hint?: ReactNode
  /** Thay đổi so với kỳ trước, ví dụ +3 hoặc -12% */
  trend?: { value: number; suffix?: string; label?: string }
  spark?: number[]
  onClick?: () => void
  className?: string
}) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag
      onClick={onClick}
      className={cx(
        'card group relative flex flex-col gap-3 overflow-hidden p-5 text-left',
        onClick && 'card-hover cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent',
        className,
      )}
    >
      <span className={cx('pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r via-transparent to-transparent opacity-80', RING[tone])} />
      <div className="flex items-start justify-between gap-3">
        <span className="eyebrow pt-1">{label}</span>
        <span className={cx('grid h-9 w-9 shrink-0 place-items-center rounded-xl transition group-hover:scale-105', TONE[tone])}>
          <Icon name={icon} size={18} />
        </span>
      </div>
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <div className="num text-[28px] font-bold leading-none tracking-tight">{value}</div>
          {(hint || trend) && (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">
              {trend && (
                <span className={cx('num inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 font-semibold', trend.value > 0 ? 'bg-ok/[0.12] text-ok' : trend.value < 0 ? 'bg-crit/[0.12] text-crit' : 'bg-muted/[0.12] text-muted')}>
                  <Icon name={trend.value > 0 ? 'arrowUp' : trend.value < 0 ? 'arrowDown' : 'minus'} size={11} />
                  {Math.abs(trend.value)}{trend.suffix ?? ''}
                </span>
              )}
              {trend?.label && <span>{trend.label}</span>}
              {hint && <span className="truncate">{hint}</span>}
            </div>
          )}
        </div>
        {spark && spark.length > 1 && <Sparkline values={spark} tone={tone === 'crit' ? 'crit' : tone === 'warn' ? 'warn' : 'accent'} width={88} height={30} />}
      </div>
    </Tag>
  )
}
