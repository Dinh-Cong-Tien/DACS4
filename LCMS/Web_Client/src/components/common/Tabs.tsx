import type { ReactNode } from 'react'
import { NavLink } from 'react-router-dom'
import { cx } from '../../utils/cx'
import { Icon, type IconName } from './Icon'

export interface TabItem {
  key: string
  label: string
  icon?: IconName
  count?: number
}

/** Tab điều khiển bằng state — kiểu gạch chân. */
export function Tabs({ items, value, onChange, className }: { items: TabItem[]; value: string; onChange: (k: string) => void; className?: string }) {
  return (
    <div className={cx('flex gap-1 overflow-x-auto border-b border-line', className)} role="tablist">
      {items.map((t) => {
        const active = value === t.key
        return (
          <button
            key={t.key}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(t.key)}
            className={cx(
              'relative -mb-px flex items-center gap-2 whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-medium transition',
              active ? 'border-accent text-ink' : 'border-transparent text-muted hover:border-line-strong hover:text-ink',
            )}
          >
            {t.icon && <Icon name={t.icon} size={15} className={active ? 'text-accent' : ''} />}
            {t.label}
            {t.count != null && <span className={cx('num rounded-md px-1.5 py-0.5 text-2xs', active ? 'bg-accent/[0.12] text-accent' : 'bg-surface3 text-muted')}>{t.count}</span>}
          </button>
        )
      })}
    </div>
  )
}

/** Tab là các route con. */
export function RouteTabs({ items, className }: { items: { to: string; label: string; icon?: IconName; end?: boolean }[]; className?: string }) {
  return (
    <nav className={cx('flex gap-1 overflow-x-auto border-b border-line', className)}>
      {items.map((t) => (
        <NavLink
          key={t.to}
          to={t.to}
          end={t.end}
          className={({ isActive }) =>
            cx(
              'relative -mb-px flex items-center gap-2 whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-medium transition',
              isActive ? 'border-accent text-ink' : 'border-transparent text-muted hover:border-line-strong hover:text-ink',
            )
          }
        >
          {({ isActive }) => (
            <>
              {t.icon && <Icon name={t.icon} size={15} className={isActive ? 'text-accent' : ''} />}
              {t.label}
            </>
          )}
        </NavLink>
      ))}
    </nav>
  )
}

export interface SegmentItem<K extends string = string> {
  key: K
  label: ReactNode
  icon?: IconName
  count?: number
  tone?: 'accent' | 'ok' | 'warn' | 'crit' | 'info' | 'muted'
}

const SEG_ACTIVE: Record<NonNullable<SegmentItem['tone']>, string> = {
  accent: 'bg-surface text-ink shadow-card',
  ok: 'bg-ok/[0.12] text-ok',
  warn: 'bg-warn/[0.12] text-warn',
  crit: 'bg-crit/[0.12] text-crit',
  info: 'bg-info/[0.12] text-info',
  muted: 'bg-surface text-ink shadow-card',
}

/** Bộ lọc dạng nút viên (segmented control). */
export function Segmented<K extends string>({ items, value, onChange, size = 'md', className }: {
  items: SegmentItem<K>[]
  value: K
  onChange: (k: K) => void
  size?: 'sm' | 'md'
  className?: string
}) {
  return (
    <div className={cx('inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-xl border border-line bg-surface2 p-1', className)} role="tablist">
      {items.map((it) => {
        const active = it.key === value
        return (
          <button
            key={it.key}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(it.key)}
            className={cx(
              'inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg font-semibold transition',
              size === 'sm' ? 'h-7 px-2.5 text-xs' : 'h-8 px-3 text-xs',
              active ? SEG_ACTIVE[it.tone ?? 'accent'] : 'text-muted hover:text-ink',
            )}
          >
            {it.icon && <Icon name={it.icon} size={14} />}
            {it.label}
            {it.count != null && <span className={cx('num rounded-md px-1.5 text-2xs', active ? 'bg-bg/40' : 'bg-surface3')}>{it.count}</span>}
          </button>
        )
      })}
    </div>
  )
}
