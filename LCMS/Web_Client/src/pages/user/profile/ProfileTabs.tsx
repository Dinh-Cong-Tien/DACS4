import { RouteTabs } from '../../../components/common/Tabs'
import { useAuth } from '../../../hooks/useAuth'

export function ProfileTabs() {
  const { isAdmin } = useAuth()
  const b = isAdmin ? '/admin/profile' : '/profile'
  return (
    <div className="mb-5">
      <RouteTabs items={[
        { to: b, label: 'Thông tin', icon: 'user', end: true },
        { to: `${b}/password`, label: 'Đổi mật khẩu', icon: 'key' },
        { to: `${b}/preferences`, label: 'Tùy chọn', icon: 'settings' },
      ]} />
    </div>
  )
}
