import type { ReactNode } from 'react'
import type { Tone } from '../../constants'
import { cx } from '../../utils/cx'
import { Icon, type IconName } from './Icon'

const TONE: Record<Tone, string> = {
  ok: 'text-ok bg-ok/12',
  warn: 'text-warn bg-warn/12',
  crit: 'text-crit bg-crit/12',
  info: 'text-info bg-info/12',
  accent: 'text-accent bg-accent/12',
  muted: 'text-muted bg-muted/12',
}

export function StatCard({ label, value, icon, tone = 'accent', hint, onClick }: {
  label: string
  value: ReactNode
  icon: IconName
  tone?: Tone
  hint?: ReactNode
  onClick?: () => void
}) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag onClick={onClick} className={cx('card flex items-center gap-4 p-4 text-left', onClick && 'transition hover:border-accent/50')}>
      <span className={cx('grid h-11 w-11 shrink-0 place-items-center rounded-lg', TONE[tone])}>
        <Icon name={icon} size={20} />
      </span>
      <span className="min-w-0">
        <span className="block text-xs uppercase tracking-wider text-muted">{label}</span>
        <span className="num block text-2xl font-semibold leading-tight">{value}</span>
        {hint && <span className="block truncate text-xs text-muted">{hint}</span>}
      </span>
    </Tag>
  )
}
