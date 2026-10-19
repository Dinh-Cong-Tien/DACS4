import type { ReactNode } from 'react'
import type { Tone } from '../../constants'
import { cx } from '../../utils/cx'

const SOFT: Record<Tone, string> = {
  ok: 'bg-ok/[0.12] text-ok ring-ok/25',
  warn: 'bg-warn/[0.12] text-warn ring-warn/25',
  crit: 'bg-crit/[0.12] text-crit ring-crit/25',
  info: 'bg-info/[0.12] text-info ring-info/25',
  accent: 'bg-accent/[0.12] text-accent ring-accent/25',
  muted: 'bg-muted/10 text-muted ring-muted/20',
}
const SOLID: Record<Tone, string> = {
  ok: 'bg-ok text-[#04150d]',
  warn: 'bg-warn text-[#1a1200]',
  crit: 'bg-crit text-white',
  info: 'bg-info text-[#031320]',
  accent: 'bg-accent text-accent-ink',
  muted: 'bg-muted text-bg',
}

export function Badge({ tone = 'muted', children, dot, pulse, solid, size = 'md', className }: {
  tone?: Tone
  children: ReactNode
  dot?: boolean
  pulse?: boolean
  solid?: boolean
  size?: 'sm' | 'md'
  className?: string
}) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full font-semibold leading-none',
        size === 'sm' ? 'h-5 px-2 text-2xs' : 'h-6 px-2.5 text-xs',
        solid ? SOLID[tone] : cx('ring-1 ring-inset', SOFT[tone]),
        className,
      )}
    >
      {dot && (
        <span className="relative flex h-1.5 w-1.5">
          {pulse && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-current opacity-60" />}
          <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-current" />
        </span>
      )}
      {children}
    </span>
  )
}
