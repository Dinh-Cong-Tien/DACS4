import { useState } from 'react'
import { Outlet } from 'react-router-dom'
import { Header } from './Header'
import { Sidebar, type NavItem } from './Sidebar'

const TEACHER_ITEMS: NavItem[] = [
  { to: '/teacher', label: 'Phòng học của tôi', icon: 'dashboard', end: true },
  { to: '/teacher/grid', label: 'Lưới màn hình SV', icon: 'grid' },
  { to: '/teacher/broadcast', label: 'Thông báo & Dặn dò', icon: 'broadcast' },
  { to: '/teacher/activity', label: 'Nhật ký ca dạy', icon: 'activity' },
  { to: '/teacher/profile', label: 'Hồ sơ giảng viên', icon: 'user' },
]

export function TeacherLayout() {
  const [open, setOpen] = useState(false)
  return (
    <div className="flex min-h-full">
      <Sidebar items={TEACHER_ITEMS} subtitle="Giảng viên" open={open} onClose={() => setOpen(false)} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Header onMenu={() => setOpen(true)} base="/teacher" />
        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 lg:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
