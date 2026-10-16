import type { Tone } from '../../constants'
import { cx } from '../../utils/cx'

const BG: Record<Tone, string> = { ok: 'bg-ok', warn: 'bg-warn', crit: 'bg-crit', info: 'bg-info', accent: 'bg-accent', muted: 'bg-muted' }

export function LiveDot({ tone = 'ok', pulse }: { tone?: Tone; pulse?: boolean }) {
  return <span className={cx('inline-block h-2 w-2 rounded-full', BG[tone], pulse && 'animate-pulseRing')} />
}
