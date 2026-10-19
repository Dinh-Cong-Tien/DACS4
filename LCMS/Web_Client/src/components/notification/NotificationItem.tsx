import type { AppNotification } from '../../types'
import { cx } from '../../utils/cx'
import { timeAgo } from '../../utils/format'
import { Icon, type IconName } from '../common/Icon'

const ICON: Record<AppNotification['type'], IconName> = { DEVICE: 'monitor', ALERT: 'alert', SYSTEM: 'info' }
const TONE: Record<AppNotification['type'], string> = { DEVICE: 'text-info bg-info/[0.12]', ALERT: 'text-warn bg-warn/[0.12]', SYSTEM: 'text-accent bg-accent/[0.12]' }

export function NotificationItem({ n, onClick, dense }: { n: AppNotification; onClick?: () => void; dense?: boolean }) {
  return (
    <button onClick={onClick} className={cx('group flex w-full items-start gap-3 text-left transition hover:bg-surface2/70', dense ? 'px-4 py-3' : 'px-5 py-4', !n.isRead && 'bg-accent/[0.04]')}>
      <span className={cx('mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl', TONE[n.type])}><Icon name={ICON[n.type]} size={16} /></span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center justify-between gap-2">
          <span className={cx('truncate text-sm', n.isRead ? 'text-ink/80' : 'font-semibold')}>{n.title}</span>
          <span className="flex shrink-0 items-center gap-2 text-2xs text-muted">
            {timeAgo(n.createdAt)}
            {!n.isRead && <span className="h-2 w-2 rounded-full bg-accent" aria-label="Chưa đọc" />}
          </span>
        </span>
        <span className="mt-0.5 block truncate text-xs text-muted">{n.message}</span>
      </span>
    </button>
  )
}
