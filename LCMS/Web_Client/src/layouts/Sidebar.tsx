import { NavLink } from 'react-router-dom'
import logo from '../assets/logo/lcms-logo.svg'
import { Avatar } from '../components/common/Avatar'
import { Icon, type IconName } from '../components/common/Icon'
import { ROLE_LABEL } from '../constants'
import { useAuth } from '../hooks/useAuth'
import { cx } from '../utils/cx'

export interface NavItem {
  to: string
  label: string
  icon: IconName
  end?: boolean
  /** Nhóm hiển thị trong sidebar (ví dụ "Giám sát", "Quản lý"). */
  group?: string
  badge?: number
}

export function Sidebar({ items, subtitle, open, onClose, collapsed, onToggleCollapse }: {
  items: NavItem[]
  subtitle: string
  open: boolean
  onClose: () => void
  collapsed: boolean
  onToggleCollapse: () => void
}) {
  const { user } = useAuth()
  // Gom theo nhóm, giữ nguyên thứ tự xuất hiện
  const groups: { name?: string; items: NavItem[] }[] = []
  for (const it of items) {
    const last = groups[groups.length - 1]
    if (last && last.name === it.group) last.items.push(it)
    else groups.push({ name: it.group, items: [it] })
  }

  return (
    <>
      {open && <div className="fixed inset-0 z-30 animate-fadeIn bg-[#030712]/60 backdrop-blur-sm lg:hidden" onClick={onClose} />}
      <aside
        className={cx(
          'fixed inset-y-0 left-0 z-40 flex flex-col border-r border-line bg-surface transition-[transform,width] duration-300 ease-out lg:sticky lg:top-0 lg:h-screen lg:translate-x-0',
          collapsed ? 'w-[76px]' : 'w-[264px]',
          open ? 'translate-x-0 shadow-pop' : '-translate-x-full',
        )}
        data-collapsed={collapsed || undefined}
      >
        {/* Brand */}
        <div className={cx('flex h-16 shrink-0 items-center border-b border-line', collapsed ? 'justify-center px-2' : 'gap-3 px-5')}>
          <img src={logo} alt="" width={36} height={36} className="shrink-0 drop-shadow" />
          {!collapsed && (
            <div className="min-w-0 leading-tight">
              <div className="text-[15px] font-extrabold tracking-tight">LCMS</div>
              <div className="truncate text-2xs font-semibold uppercase tracking-[0.14em] text-muted">{subtitle}</div>
            </div>
          )}
          <button onClick={onClose} className="ml-auto rounded-lg p-1.5 text-muted hover:bg-surface3 hover:text-ink lg:hidden" aria-label="Đóng menu">
            <Icon name="x" size={18} />
          </button>
        </div>

        {/* Navigation */}
        <nav className={cx('flex-1 overflow-y-auto overflow-x-hidden py-4', collapsed ? 'px-3' : 'px-3.5')} aria-label="Điều hướng chính">
          {groups.map((g, gi) => (
            <div key={gi} className={cx(gi > 0 && 'mt-5')}>
              {g.name && !collapsed && <div className="eyebrow mb-2 px-3">{g.name}</div>}
              {g.name && collapsed && gi > 0 && <div className="mx-auto mb-3 h-px w-6 bg-line" />}
              <ul className="space-y-0.5">
                {g.items.map((it) => (
                  <li key={it.to}>
                    <NavLink
                      to={it.to}
                      end={it.end}
                      onClick={onClose}
                      title={collapsed ? it.label : undefined}
                      className={({ isActive }) =>
                        cx(
                          'group relative flex items-center rounded-xl text-sm font-medium transition-colors duration-150',
                          collapsed ? 'h-10 justify-center' : 'h-10 gap-3 px-3',
                          isActive ? 'bg-accent/10 text-accent' : 'text-muted hover:bg-surface3/70 hover:text-ink',
                        )
                      }
                    >
                      {({ isActive }) => (
                        <>
                          {isActive && <span className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-accent" />}
                          <Icon name={it.icon} size={19} className={cx('shrink-0 transition-transform duration-150 group-hover:scale-105', isActive ? 'text-accent' : 'text-muted group-hover:text-ink')} />
                          {!collapsed && <span className="truncate">{it.label}</span>}
                          {!collapsed && it.badge != null && it.badge > 0 && (
                            <span className="num ml-auto rounded-full bg-crit px-1.5 py-0.5 text-2xs font-bold leading-none text-white">{it.badge > 99 ? '99+' : it.badge}</span>
                          )}
                          {collapsed && it.badge != null && it.badge > 0 && <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-crit ring-2 ring-surface" />}
                        </>
                      )}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        {/* User & collapse */}
        <div className={cx('shrink-0 border-t border-line', collapsed ? 'p-3' : 'p-3.5')}>
          <div className={cx('flex items-center rounded-xl bg-surface2/70 p-2', collapsed ? 'justify-center' : 'gap-3')}>
            <Avatar name={user?.fullName} url={user?.avatarUrl} size={34} status="ok" />
            {!collapsed && (
              <div className="min-w-0 flex-1 leading-tight">
                <div className="truncate text-sm font-semibold">{user?.fullName ?? '—'}</div>
                <div className="truncate text-2xs font-medium text-muted">{ROLE_LABEL[user?.role ?? ''] ?? user?.role}</div>
              </div>
            )}
          </div>
          <button
            onClick={onToggleCollapse}
            className={cx('mt-2 hidden h-9 w-full items-center justify-center gap-2 rounded-xl text-xs font-medium text-muted transition hover:bg-surface3/70 hover:text-ink lg:flex')}
            aria-label={collapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'}
            title={collapsed ? 'Mở rộng' : 'Thu gọn'}
          >
            <Icon name={collapsed ? 'chevronRight' : 'chevronLeft'} size={16} />
            {!collapsed && 'Thu gọn'}
          </button>
        </div>
      </aside>
    </>
  )
}
