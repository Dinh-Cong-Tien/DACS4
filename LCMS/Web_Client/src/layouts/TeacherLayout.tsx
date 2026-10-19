import { AppShell } from './AppShell'
import type { NavItem } from './Sidebar'

const TEACHER_ITEMS: NavItem[] = [
  { to: '/teacher', label: 'Bảng điều khiển phòng máy', icon: 'dashboard', end: true, group: 'Lớp học' },
  { to: '/teacher/grid', label: 'Lưới giám sát màn hình', icon: 'grid', group: 'Lớp học' },
  { to: '/teacher/broadcast', label: 'Phát màn hình & chỉ thị', icon: 'broadcast', group: 'Lớp học' },
  { to: '/teacher/activity', label: 'Nhật ký hoạt động', icon: 'activity', group: 'Cá nhân' },
  { to: '/teacher/profile', label: 'Hồ sơ', icon: 'user', group: 'Cá nhân' },
]

export function TeacherLayout() {
  return <AppShell items={TEACHER_ITEMS} subtitle="Giảng viên" base="/teacher" maxWidth={1440} />
}
