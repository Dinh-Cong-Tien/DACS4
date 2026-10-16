import { useState } from 'react'
import { Outlet } from 'react-router-dom'
import { Header } from './Header'
import { Sidebar, type NavItem } from './Sidebar'

const ITEMS: NavItem[] = [
  { to: '/dashboard', label: 'Tổng quan', icon: 'dashboard' },
  { to: '/devices', label: 'Thiết bị', icon: 'monitor' },
  { to: '/alerts', label: 'Cảnh báo', icon: 'alert' },
  { to: '/notifications', label: 'Thông báo', icon: 'bell' },
  { to: '/activity', label: 'Hoạt động', icon: 'activity' },
  { to: '/profile', label: 'Hồ sơ', icon: 'user' },
]

export function UserLayout() {
  const [open, setOpen] = useState(false)
  return (
    <div className="flex min-h-full">
      <Sidebar items={ITEMS} subtitle="Giám sát" open={open} onClose={() => setOpen(false)} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Header onMenu={() => setOpen(true)} base="/" />
        <main className="mx-auto w-full max-w-[1400px] flex-1 p-4 lg:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
