import type { ReactNode } from 'react'
import { cx } from '../../utils/cx'
import { Icon, type IconName } from './Icon'

export function EmptyState({ icon = 'info', title, hint, action, className, compact }: { icon?: IconName; title: string; hint?: ReactNode; action?: ReactNode; className?: string; compact?: boolean }) {
  return (
    <div className={cx('flex flex-col items-center justify-center gap-3 px-6 text-center', compact ? 'py-8' : 'py-16', className)}>
      <span className="relative grid h-14 w-14 place-items-center rounded-2xl border border-line bg-surface2 text-muted shadow-card">
        <span className="absolute inset-0 rounded-2xl bg-gradient-to-br from-accent/10 to-transparent" />
        <Icon name={icon} size={24} className="relative" />
      </span>
      <div>
        <p className="text-sm font-semibold">{title}</p>
        {hint && <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-muted">{hint}</p>}
      </div>
      {action && <div className="mt-1">{action}</div>}
    </div>
  )
}

export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-crit/30 bg-crit/[0.08] px-4 py-3 text-sm text-crit" role="alert">
      <span className="flex items-center gap-2.5">
        <Icon name="alertCircle" size={18} className="shrink-0" />
        <span className="text-ink/90">{message}</span>
      </span>
      {onRetry && (
        <button onClick={onRetry} className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-crit/30 px-2.5 py-1.5 text-xs font-semibold transition hover:bg-crit/10">
          <Icon name="refresh" size={13} /> Thử lại
        </button>
      )}
    </div>
  )
}
