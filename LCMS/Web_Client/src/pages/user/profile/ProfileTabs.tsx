import { RouteTabs } from '../../../components/common/Tabs'
import { useAuth } from '../../../hooks/useAuth'

export function ProfileTabs() {
  const { user } = useAuth()
  const base = user?.role === 'ADMIN' ? '/admin' : user?.role === 'TEACHER' ? '/teacher' : user?.role === 'STUDENT' ? '/student' : ''
  const b = `${base}/profile`
  return (
    <div className="mb-5">
      <RouteTabs items={[
        { to: b, label: 'Thông tin cá nhân', icon: 'user', end: true },
        { to: `${b}/password`, label: 'Đổi mật khẩu', icon: 'key' },
        { to: `${base}/activity`, label: 'Nhật ký hoạt động', icon: 'activity' },
        { to: `${b}/preferences`, label: 'Tùy chọn giao diện', icon: 'sliders' },
      ]} />
    </div>
  )
}
