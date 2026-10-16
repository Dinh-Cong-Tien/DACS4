import { cx } from '../../utils/cx'
import { initials } from '../../utils/format'

export function Avatar({ name, url, size = 36, className }: { name?: string | null; url?: string | null; size?: number; className?: string }) {
  return url ? (
    <img src={url} alt={name ?? 'avatar'} width={size} height={size} className={cx('shrink-0 rounded-full object-cover', className)} style={{ width: size, height: size }} />
  ) : (
    <span
      className={cx('grid shrink-0 place-items-center rounded-full bg-accent/15 font-semibold text-accent', className)}
      style={{ width: size, height: size, fontSize: size * 0.38 }}
      aria-label={name ?? 'avatar'}
    >
      {initials(name)}
    </span>
  )
}
