import type { ReactNode } from 'react'
import { cx } from '../../utils/cx'
import { Icon, type IconName } from './Icon'

export function Card({ title, subtitle, icon, actions, footer, children, className, bodyClassName, hover }: {
  title?: ReactNode
  subtitle?: ReactNode
  icon?: IconName
  actions?: ReactNode
  footer?: ReactNode
  children: ReactNode
  className?: string
  bodyClassName?: string
  hover?: boolean
}) {
  return (
    <section className={cx('card flex flex-col overflow-hidden', hover && 'card-hover', className)}>
      {(title || actions) && (
        <header className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-3">
            {icon && (
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-accent/10 text-accent">
                <Icon name={icon} size={16} />
              </span>
            )}
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold">{title}</h2>
              {subtitle && <p className="mt-0.5 truncate text-xs text-muted">{subtitle}</p>}
            </div>
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={cx('flex-1 p-5', bodyClassName)}>{children}</div>
      {footer && <footer className="border-t border-line bg-surface2/50 px-5 py-3">{footer}</footer>}
    </section>
  )
}

/** Khối tiêu đề nhỏ dùng bên trong Card để chia nhóm nội dung. */
export function SectionTitle({ children, action, className }: { children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cx('mb-3 flex items-center justify-between gap-3', className)}>
      <h3 className="eyebrow">{children}</h3>
      {action}
    </div>
  )
}
