import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Avatar } from '../components/common/Avatar'
import { Icon } from '../components/common/Icon'
import { LiveDot } from '../components/common/LiveDot'
import { NotificationBell } from '../components/notification/NotificationBell'
import { ROLE_LABEL } from '../constants'
import { useAuth } from '../hooks/useAuth'
import { useTheme } from '../hooks/useTheme'
import { useLive } from '../stores/liveStore'
import { cx } from '../utils/cx'
import type { NavItem } from './Sidebar'

export function Header({ onMenu, base, items = [], subtitle }: { onMenu: () => void; base: string; items?: NavItem[]; subtitle?: string }) {
  const { user, logout } = useAuth()
  const { resolved, toggle } = useTheme()
  const conn = useLive((s) => s.connection)
  const latency = useLive((s) => s.latencyMs)
  const [menu, setMenu] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const nav = useNavigate()
  const loc = useLocation()

  useEffect(() => {
    const onDoc = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setMenu(false)
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])

  const prefix = base === '/' ? '' : base
  // Trang hiện tại theo sidebar (khớp dài nhất) để hiển thị ngữ cảnh
  const current = [...items]
    .filter((it) => (it.end ? loc.pathname === it.to : loc.pathname === it.to || loc.pathname.startsWith(it.to + '/')))
    .sort((a, b) => b.to.length - a.to.length)[0]

  const connTone = conn === 'open' ? 'ok' : conn === 'connecting' ? 'warn' : 'crit'
  const connLabel = conn === 'open' ? 'Realtime' : conn === 'connecting' ? 'Đang kết nối' : 'Mất kết nối'

  const item = 'flex items-center gap-2.5 px-3.5 py-2.5 text-sm transition hover:bg-surface3/70'
  return (
    <header className="glass sticky top-0 z-20 flex h-16 items-center gap-3 border-b px-4 lg:px-8">
      <button className="rounded-xl p-2 text-muted hover:bg-surface3 hover:text-ink lg:hidden" onClick={onMenu} aria-label="Mở menu"><Icon name="menu" /></button>

      <div className="hidden min-w-0 items-center gap-2 text-sm sm:flex">
        {subtitle && <span className="text-muted">{subtitle}</span>}
        {subtitle && current && <Icon name="chevronRight" size={14} className="text-muted/60" />}
        {current && (
          <span className="flex items-center gap-2 font-semibold">
            <Icon name={current.icon} size={16} className="text-accent" />
            {current.label}
          </span>
        )}
      </div>

      <div className="ml-auto flex items-center gap-1.5">
        <div
          className={cx('mr-1 hidden h-8 items-center gap-2 rounded-full border px-3 text-xs font-medium md:flex', connTone === 'ok' ? 'border-ok/25 bg-ok/[0.08] text-ok' : connTone === 'warn' ? 'border-warn/25 bg-warn/[0.08] text-warn' : 'border-crit/25 bg-crit/[0.08] text-crit')}
          title={conn === 'open' ? `Kết nối realtime ổn định${latency != null ? ` · ${latency} ms` : ''}` : connLabel}
        >
          <LiveDot tone={connTone} pulse={conn === 'open'} size={7} />
          {connLabel}
          {conn === 'open' && latency != null && <span className="num text-2xs opacity-70">{latency} ms</span>}
        </div>

        <button onClick={toggle} className="rounded-xl p-2 text-muted transition hover:bg-surface3 hover:text-ink" aria-label="Đổi giao diện sáng/tối" title="Đổi giao diện sáng/tối">
          <Icon name={resolved === 'light' ? 'moon' : 'sun'} size={19} />
        </button>
        <NotificationBell allPath={`${prefix}/notifications`} alertPath={(id) => `${prefix}/alerts/${id}`} />

        <div className="relative ml-1" ref={ref}>
          <button onClick={() => setMenu((m) => !m)} className="flex items-center gap-2.5 rounded-xl p-1 pr-2 transition hover:bg-surface3/70" aria-haspopup="menu" aria-expanded={menu}>
            <Avatar name={user?.fullName} url={user?.avatarUrl} size={32} />
            <span className="hidden text-left leading-tight md:block">
              <span className="block max-w-[160px] truncate text-sm font-semibold">{user?.fullName}</span>
              <span className="block text-2xs font-medium text-muted">{ROLE_LABEL[user?.role ?? ''] ?? user?.role}</span>
            </span>
            <Icon name="chevronDown" size={14} className={cx('text-muted transition-transform', menu && 'rotate-180')} />
          </button>
          {menu && (
            <div className="card absolute right-0 top-12 z-40 w-60 animate-scaleIn overflow-hidden shadow-pop" role="menu">
              <div className="flex items-center gap-3 border-b border-line bg-surface2/60 px-3.5 py-3">
                <Avatar name={user?.fullName} url={user?.avatarUrl} size={36} />
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold">{user?.fullName}</div>
                  <div className="truncate text-xs text-muted">@{user?.username}</div>
                </div>
              </div>
              <div className="py-1">
                <Link to={`${prefix}/profile`} onClick={() => setMenu(false)} className={item} role="menuitem"><Icon name="user" size={16} className="text-muted" />Hồ sơ cá nhân</Link>
                <Link to={`${prefix}/profile/password`} onClick={() => setMenu(false)} className={item} role="menuitem"><Icon name="key" size={16} className="text-muted" />Đổi mật khẩu</Link>
                <Link to={`${prefix}/profile/preferences`} onClick={() => setMenu(false)} className={item} role="menuitem"><Icon name="sliders" size={16} className="text-muted" />Tùy chọn giao diện</Link>
                <Link to={`${prefix}/activity`} onClick={() => setMenu(false)} className={item} role="menuitem"><Icon name="activity" size={16} className="text-muted" />Nhật ký hoạt động</Link>
              </div>
              <button onClick={async () => { await logout(); nav('/login') }} className={cx(item, 'w-full border-t border-line text-left text-crit hover:bg-crit/[0.08]')} role="menuitem"><Icon name="logout" size={16} />Đăng xuất</button>
            </div>
          )}
        </div>
      </div>
    </header>
  )
}
