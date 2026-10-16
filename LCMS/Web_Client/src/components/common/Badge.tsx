import type { ReactNode } from 'react'
import type { Tone } from '../../constants'
import { cx } from '../../utils/cx'

const TONE: Record<Tone, string> = {
  ok: 'bg-ok/12 text-ok ring-ok/30',
  warn: 'bg-warn/12 text-warn ring-warn/30',
  crit: 'bg-crit/12 text-crit ring-crit/30',
  info: 'bg-info/12 text-info ring-info/30',
  accent: 'bg-accent/12 text-accent ring-accent/30',
  muted: 'bg-muted/12 text-muted ring-muted/25',
}

export function Badge({ tone = 'muted', children, dot, className }: { tone?: Tone; children: ReactNode; dot?: boolean; className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset', TONE[tone], className)}>
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" />}
      {children}
    </span>
  )
}
