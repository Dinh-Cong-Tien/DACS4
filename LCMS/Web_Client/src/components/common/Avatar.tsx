import type { Tone } from '../../constants'
import { cx } from '../../utils/cx'
import { initials } from '../../utils/format'

const PALETTE = [
  'from-accent/30 to-info/20 text-accent',
  'from-ok/30 to-accent/20 text-ok',
  'from-warn/30 to-crit/20 text-warn',
  'from-info/30 to-accent/20 text-info',
  'from-crit/25 to-warn/20 text-crit',
]
const DOT: Record<Tone, string> = { ok: 'bg-ok', warn: 'bg-warn', crit: 'bg-crit', info: 'bg-info', accent: 'bg-accent', muted: 'bg-muted' }

function hue(name?: string | null) {
  let h = 0
  for (const c of name ?? '') h = (h * 31 + c.charCodeAt(0)) % 9973
  return PALETTE[h % PALETTE.length]
}

export function Avatar({ name, url, size = 36, className, status, ring }: {
  name?: string | null
  url?: string | null
  size?: number
  className?: string
  status?: Tone
  ring?: boolean
}) {
  const style = { width: size, height: size }
  return (
    <span className={cx('relative inline-block shrink-0', className)} style={style}>
      {url ? (
        <img src={url} alt={name ?? 'avatar'} width={size} height={size} className={cx('h-full w-full rounded-full object-cover', ring && 'ring-2 ring-accent/40 ring-offset-2 ring-offset-surface')} />
      ) : (
        <span
          className={cx('grid h-full w-full place-items-center rounded-full bg-gradient-to-br font-bold', hue(name), ring && 'ring-2 ring-accent/40 ring-offset-2 ring-offset-surface')}
          style={{ fontSize: Math.max(10, size * 0.36) }}
          aria-label={name ?? 'avatar'}
        >
          {initials(name)}
        </span>
      )}
      {status && <span className={cx('absolute bottom-0 right-0 block rounded-full ring-2 ring-surface', DOT[status])} style={{ width: Math.max(8, size * 0.28), height: Math.max(8, size * 0.28) }} />}
    </span>
  )
}
