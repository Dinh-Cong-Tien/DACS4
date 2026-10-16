import { useState } from 'react'
import { Outlet } from 'react-router-dom'
import { Header } from './Header'
import { Sidebar, type NavItem } from './Sidebar'

const STUDENT_ITEMS: NavItem[] = [
  { to: '/student', label: 'Máy trạm của tôi', icon: 'monitor', end: true },
  { to: '/student/lessons', label: 'Bài học & Đề thực hành', icon: 'rooms' },
  { to: '/student/notifications', label: 'Thông báo từ Thầy/Cô', icon: 'bell' },
  { to: '/student/activity', label: 'Nhật ký ca học', icon: 'activity' },
  { to: '/student/profile', label: 'Hồ sơ sinh viên', icon: 'user' },
]

export function StudentLayout() {
  const [open, setOpen] = useState(false)
  return (
    <div className="flex min-h-full">
      <Sidebar items={STUDENT_ITEMS} subtitle="Sinh viên" open={open} onClose={() => setOpen(false)} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Header onMenu={() => setOpen(true)} base="/student" />
        <main className="mx-auto w-full max-w-[1300px] flex-1 p-4 lg:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
