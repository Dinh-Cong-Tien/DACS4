import { NavLink } from 'react-router-dom'
import logo from '../assets/logo/lcms-logo.svg'
import { Icon, type IconName } from '../components/common/Icon'
import { cx } from '../utils/cx'

export interface NavItem {
  to: string
  label: string
  icon: IconName
  end?: boolean
}

export function Sidebar({ items, subtitle, open, onClose }: { items: NavItem[]; subtitle: string; open: boolean; onClose: () => void }) {
  return (
    <>
      {open && <div className="fixed inset-0 z-30 bg-black/50 lg:hidden" onClick={onClose} />}
      <aside
        className={cx(
          'fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-line bg-surface transition-transform lg:static lg:translate-x-0',
          open ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="flex h-16 items-center gap-3 border-b border-line px-5">
          <img src={logo} alt="" width={34} height={34} />
          <div className="leading-tight">
            <div className="text-base font-bold tracking-wide">LCMS</div>
            <div className="text-[11px] uppercase tracking-widest text-muted">{subtitle}</div>
          </div>
        </div>
        <nav className="flex-1 space-y-0.5 overflow-y-auto p-3" aria-label="Điều hướng chính">
          {items.map((it) => (
            <NavLink
              key={it.to}
              to={it.to}
              end={it.end}
              onClick={onClose}
              className={({ isActive }) =>
                cx(
                  'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition',
                  isActive ? 'bg-accent/12 text-accent' : 'text-muted hover:bg-surface2 hover:text-ink',
                )
              }
            >
              <Icon name={it.icon} size={18} />
              {it.label}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-line p-4 text-[11px] text-muted">Lab Computer Management System · v1.0</div>
      </aside>
    </>
  )
}
