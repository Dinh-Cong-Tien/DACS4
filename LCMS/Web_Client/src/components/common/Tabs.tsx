import { NavLink } from 'react-router-dom'
import { cx } from '../../utils/cx'
import { Icon, type IconName } from './Icon'

export interface TabItem {
  key: string
  label: string
  icon?: IconName
}

/** Tab điều khiển bằng state. */
export function Tabs({ items, value, onChange }: { items: TabItem[]; value: string; onChange: (k: string) => void }) {
  return (
    <div className="flex gap-1 overflow-x-auto border-b border-line" role="tablist">
      {items.map((t) => (
        <button
          key={t.key}
          role="tab"
          aria-selected={value === t.key}
          onClick={() => onChange(t.key)}
          className={cx(
            'flex items-center gap-2 whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-medium transition',
            value === t.key ? 'border-accent text-accent' : 'border-transparent text-muted hover:text-ink',
          )}
        >
          {t.icon && <Icon name={t.icon} size={15} />}
          {t.label}
        </button>
      ))}
    </div>
  )
}

/** Tab là các route con. */
export function RouteTabs({ items }: { items: { to: string; label: string; icon?: IconName; end?: boolean }[] }) {
  return (
    <nav className="flex gap-1 overflow-x-auto border-b border-line">
      {items.map((t) => (
        <NavLink
          key={t.to}
          to={t.to}
          end={t.end}
          className={({ isActive }) =>
            cx(
              'flex items-center gap-2 whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-medium transition',
              isActive ? 'border-accent text-accent' : 'border-transparent text-muted hover:text-ink',
            )
          }
        >
          {t.icon && <Icon name={t.icon} size={15} />}
          {t.label}
        </NavLink>
      ))}
    </nav>
  )
}
