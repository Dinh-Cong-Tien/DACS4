import type { Tone } from '../../constants'
import { cx } from '../../utils/cx'

const BG: Record<Tone, string> = { ok: 'bg-ok', warn: 'bg-warn', crit: 'bg-crit', info: 'bg-info', accent: 'bg-accent', muted: 'bg-muted' }

export function LiveDot({ tone = 'ok', pulse, size = 8, className }: { tone?: Tone; pulse?: boolean; size?: number; className?: string }) {
  return (
    <span className={cx('relative inline-flex shrink-0', className)} style={{ width: size, height: size }}>
      {pulse && <span className={cx('absolute inline-flex h-full w-full animate-ping rounded-full opacity-60', BG[tone])} />}
      <span className={cx('relative inline-flex h-full w-full rounded-full', BG[tone])} />
    </span>
  )
}
