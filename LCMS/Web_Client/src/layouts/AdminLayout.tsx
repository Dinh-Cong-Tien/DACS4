import { Link } from 'react-router-dom'
import { Icon } from '../components/common/Icon'
import { useLive } from '../stores/liveStore'
import { AppShell } from './AppShell'
import type { NavItem } from './Sidebar'

const ITEMS: NavItem[] = [
  { to: '/admin', label: 'Tổng quan', icon: 'dashboard', end: true, group: 'Giám sát' },
  { to: '/admin/devices', label: 'Thiết bị', icon: 'monitor', group: 'Giám sát' },
  { to: '/admin/grid', label: 'Lưới màn hình', icon: 'grid', group: 'Giám sát' },
  { to: '/admin/alerts', label: 'Cảnh báo', icon: 'alert', group: 'Giám sát' },
  { to: '/admin/rooms', label: 'Phòng / Nhóm', icon: 'rooms', group: 'Quản lý' },
  { to: '/admin/users', label: 'Người dùng', icon: 'users', group: 'Quản lý' },
  { to: '/admin/agents', label: 'Agent', icon: 'agent', group: 'Quản lý' },
  { to: '/admin/broadcast', label: 'Broadcast', icon: 'broadcast', group: 'Điều hành' },
  { to: '/admin/sessions', label: 'Phiên làm việc', icon: 'sessions', group: 'Điều hành' },
  { to: '/admin/audit', label: 'Nhật ký (Audit)', icon: 'audit', group: 'Hệ thống' },
  { to: '/admin/settings', label: 'Cài đặt hệ thống', icon: 'settings', group: 'Hệ thống' },
]

export function AdminLayout() {
  const broadcast = useLive((s) => s.broadcast)
  return (
    <AppShell
      items={ITEMS}
      subtitle="Quản trị"
      base="/admin"
      banner={
        broadcast?.active ? (
          <Link to="/admin/broadcast" className="flex items-center justify-center gap-2 border-b border-warn/30 bg-warn/[0.12] px-4 py-2 text-xs font-semibold text-warn transition hover:bg-warn/20">
            <span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-warn opacity-70" /><span className="relative inline-flex h-2 w-2 rounded-full bg-warn" /></span>
            <Icon name="broadcast" size={14} /> Đang broadcast tới {broadcast.scope} · {broadcast.username}
            <Icon name="arrowRight" size={14} />
          </Link>
        ) : null
      }
    />
  )
}
