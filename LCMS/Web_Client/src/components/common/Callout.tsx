import type { ReactNode } from 'react'
import { cx } from '../../utils/cx'
import { Icon, type IconName } from './Icon'

type CalloutTone = 'info' | 'ok' | 'warn' | 'crit' | 'accent'

const TONE: Record<CalloutTone, { box: string; icon: IconName }> = {
  info: { box: 'border-info/30 bg-info/[0.08] text-info', icon: 'info' },
  ok: { box: 'border-ok/30 bg-ok/[0.08] text-ok', icon: 'checkCircle' },
  warn: { box: 'border-warn/30 bg-warn/[0.08] text-warn', icon: 'alertCircle' },
  crit: { box: 'border-crit/30 bg-crit/[0.08] text-crit', icon: 'alert' },
  accent: { box: 'border-accent/30 bg-accent/[0.08] text-accent', icon: 'sparkles' },
}

/** Khối thông báo nội tuyến (inline) có màu theo ngữ cảnh. */
export function Callout({ tone = 'info', title, children, icon, action, onClose, className, compact }: {
  tone?: CalloutTone
  title?: ReactNode
  children?: ReactNode
  icon?: IconName
  action?: ReactNode
  onClose?: () => void
  className?: string
  compact?: boolean
}) {
  const t = TONE[tone]
  return (
    <div role={tone === 'crit' ? 'alert' : 'status'} className={cx('flex items-start gap-3 rounded-xl border', compact ? 'px-3.5 py-2.5' : 'px-4 py-3.5', t.box, className)}>
      <Icon name={icon ?? t.icon} size={compact ? 16 : 18} className="mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1 text-sm">
        {title && <div className="font-semibold">{title}</div>}
        {children && <div className={cx('text-ink/[0.85]', title ? 'mt-0.5' : undefined, compact ? 'text-xs' : 'text-sm')}>{children}</div>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
      {onClose && (
        <button onClick={onClose} className="-mr-1 -mt-0.5 shrink-0 rounded-md p-1 opacity-70 transition hover:bg-black/10 hover:opacity-100" aria-label="Đóng">
          <Icon name="x" size={14} />
        </button>
      )}
    </div>
  )
}
