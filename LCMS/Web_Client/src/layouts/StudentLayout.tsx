import { AppShell } from './AppShell'
import type { NavItem } from './Sidebar'

const STUDENT_ITEMS: NavItem[] = [
  { to: '/student', label: 'Máy trạm của tôi', icon: 'monitor', end: true, group: 'Thực hành' },
  { to: '/student/lessons', label: 'Tài liệu & nhiệm vụ', icon: 'bookOpen', group: 'Thực hành' },
  { to: '/student/notifications', label: 'Thông báo & chỉ thị', icon: 'bell', group: 'Thực hành' },
  { to: '/student/profile', label: 'Hồ sơ', icon: 'user', group: 'Cá nhân' },
]

export function StudentLayout() {
  return <AppShell items={STUDENT_ITEMS} subtitle="Sinh viên" base="/student" maxWidth={1300} />
}
