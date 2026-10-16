import { useState } from 'react'
import { Outlet } from 'react-router-dom'
import { Header } from './Header'
import { Sidebar, type NavItem } from './Sidebar'
import { useLive } from '../stores/liveStore'
import { Icon } from '../components/common/Icon'
import { Link } from 'react-router-dom'

const ITEMS: NavItem[] = [
  { to: '/admin', label: 'Tổng quan', icon: 'dashboard', end: true },
  { to: '/admin/devices', label: 'Thiết bị', icon: 'monitor' },
  { to: '/admin/grid', label: 'Xem lưới màn hình', icon: 'grid' },
  { to: '/admin/rooms', label: 'Phòng / Nhóm', icon: 'rooms' },
  { to: '/admin/users', label: 'Người dùng', icon: 'users' },
  { to: '/admin/agents', label: 'Agent', icon: 'agent' },
  { to: '/admin/alerts', label: 'Cảnh báo', icon: 'alert' },
  { to: '/admin/broadcast', label: 'Broadcast', icon: 'broadcast' },
  { to: '/admin/sessions', label: 'Phiên làm việc', icon: 'sessions' },
  { to: '/admin/audit', label: 'Nhật ký (Audit)', icon: 'audit' },
  { to: '/admin/settings', label: 'Cài đặt hệ thống', icon: 'settings' },
]

export function AdminLayout() {
  const [open, setOpen] = useState(false)
  const broadcast = useLive((s) => s.broadcast)
  return (
    <div className="flex min-h-full">
      <Sidebar items={ITEMS} subtitle="Quản trị" open={open} onClose={() => setOpen(false)} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Header onMenu={() => setOpen(true)} base="/admin" />
        {broadcast?.active && (
          <Link to="/admin/broadcast" className="flex items-center justify-center gap-2 bg-warn/15 px-4 py-1.5 text-xs font-medium text-warn hover:bg-warn/25">
            <Icon name="broadcast" size={14} /> Đang broadcast tới {broadcast.scope} ({broadcast.username})
          </Link>
        )}
        <main className="mx-auto w-full max-w-[1500px] flex-1 p-4 lg:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
