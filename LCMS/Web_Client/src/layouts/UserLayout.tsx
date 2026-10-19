import { AppShell } from './AppShell'
import type { NavItem } from './Sidebar'

const ITEMS: NavItem[] = [
  { to: '/dashboard', label: 'Tổng quan', icon: 'dashboard', group: 'Giám sát' },
  { to: '/devices', label: 'Thiết bị', icon: 'monitor', group: 'Giám sát' },
  { to: '/alerts', label: 'Cảnh báo', icon: 'alert', group: 'Giám sát' },
  { to: '/notifications', label: 'Thông báo', icon: 'bell', group: 'Cá nhân' },
  { to: '/activity', label: 'Hoạt động', icon: 'activity', group: 'Cá nhân' },
  { to: '/profile', label: 'Hồ sơ', icon: 'user', group: 'Cá nhân' },
]

export function UserLayout() {
  return <AppShell items={ITEMS} subtitle="Giám sát" base="/" maxWidth={1400} />
}
