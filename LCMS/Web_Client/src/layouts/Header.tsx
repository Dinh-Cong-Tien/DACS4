import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Avatar } from '../components/common/Avatar'
import { Icon } from '../components/common/Icon'
import { LiveDot } from '../components/common/LiveDot'
import { NotificationBell } from '../components/notification/NotificationBell'
import { useAuth } from '../hooks/useAuth'
import { useTheme } from '../hooks/useTheme'
import { useLive } from '../stores/liveStore'

export function Header({ onMenu, base }: { onMenu: () => void; base: string }) {
  const { user, logout } = useAuth()
  const { resolved, toggle } = useTheme()
  const conn = useLive((s) => s.connection)
  const [menu, setMenu] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const nav = useNavigate()

  useEffect(() => {
    const onDoc = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setMenu(false)
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])

  const prefix = base === '/' ? '' : base
  return (
    <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-line bg-surface/85 px-4 backdrop-blur lg:px-8">
      <button className="rounded-lg p-2 text-muted hover:bg-surface2 lg:hidden" onClick={onMenu} aria-label="Mở menu"><Icon name="menu" /></button>
      <div className="hidden items-center gap-2 text-xs text-muted sm:flex" title="Trạng thái kết nối realtime">
        <LiveDot tone={conn === 'open' ? 'ok' : conn === 'connecting' ? 'warn' : 'crit'} pulse={conn === 'open'} />
        {conn === 'open' ? 'Realtime đang hoạt động' : conn === 'connecting' ? 'Đang kết nối realtime...' : 'Mất kết nối realtime'}
      </div>
      <div className="ml-auto flex items-center gap-1">
        <button onClick={toggle} className="rounded-lg p-2 text-muted hover:bg-surface2 hover:text-ink" aria-label="Đổi giao diện sáng/tối"><Icon name={resolved === 'light' ? 'moon' : 'sun'} size={19} /></button>
        <NotificationBell allPath={`${prefix}/notifications`} alertPath={(id) => `${prefix}/alerts/${id}`} />
        <div className="relative ml-1" ref={ref}>
          <button onClick={() => setMenu((m) => !m)} className="flex items-center gap-2 rounded-lg p-1.5 pr-2.5 hover:bg-surface2" aria-haspopup="menu" aria-expanded={menu}>
            <Avatar name={user?.fullName} url={user?.avatarUrl} size={30} />
            <span className="hidden text-left leading-tight sm:block">
              <span className="block text-sm font-medium">{user?.fullName}</span>
              <span className="block text-[11px] uppercase tracking-wide text-muted">{user?.role}</span>
            </span>
            <Icon name="chevronDown" size={14} className="text-muted" />
          </button>
          {menu && (
            <div className="card absolute right-0 top-12 z-40 w-52 animate-fadeUp overflow-hidden py-1" role="menu">
              <Link to={`${prefix}/profile`} onClick={() => setMenu(false)} className="flex items-center gap-2 px-4 py-2.5 text-sm hover:bg-surface2" role="menuitem"><Icon name="user" size={16} />Hồ sơ</Link>
              <Link to={`${prefix}/profile/password`} onClick={() => setMenu(false)} className="flex items-center gap-2 px-4 py-2.5 text-sm hover:bg-surface2" role="menuitem"><Icon name="key" size={16} />Đổi mật khẩu</Link>
              <button onClick={async () => { await logout(); nav('/login') }} className="flex w-full items-center gap-2 border-t border-line px-4 py-2.5 text-left text-sm text-crit hover:bg-surface2" role="menuitem"><Icon name="logout" size={16} />Đăng xuất</button>
            </div>
          )}
        </div>
      </div>
    </header>
  )
}
