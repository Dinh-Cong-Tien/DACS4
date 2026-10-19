import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { cx } from '../../utils/cx'
import { Icon } from './Icon'

export interface Crumb {
  label: ReactNode
  to?: string
}

export function PageHeader({ title, subtitle, eyebrow, actions, crumbs, meta, className }: {
  title: ReactNode
  subtitle?: ReactNode
  eyebrow?: ReactNode
  actions?: ReactNode
  crumbs?: Crumb[]
  meta?: ReactNode
  className?: string
}) {
  return (
    <div className={cx('mb-6', className)}>
      {crumbs && crumbs.length > 0 && (
        <nav className="mb-2 flex flex-wrap items-center gap-1 text-xs text-muted" aria-label="Breadcrumb">
          {crumbs.map((c, i) => (
            <span key={i} className="flex items-center gap-1">
              {i > 0 && <Icon name="chevronRight" size={12} className="text-muted/60" />}
              {c.to ? <Link to={c.to} className="transition hover:text-ink">{c.label}</Link> : <span className="text-ink/80">{c.label}</span>}
            </span>
          ))}
        </nav>
      )}
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          {eyebrow && <div className="eyebrow mb-1">{eyebrow}</div>}
          <h1 className="text-[22px] font-bold leading-tight tracking-tight sm:text-2xl">{title}</h1>
          {subtitle && <p className="mt-1 max-w-3xl text-sm text-muted">{subtitle}</p>}
          {meta && <div className="mt-2 flex flex-wrap items-center gap-2">{meta}</div>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  )
}
