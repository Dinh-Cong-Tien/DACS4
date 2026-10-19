import { useMemo, useState } from 'react'
import { Badge } from '../../../components/common/Badge'
import { Button } from '../../../components/common/Button'
import { Card } from '../../../components/common/Card'
import { TBody, TableWrap, THead } from '../../../components/common/DataTable'
import { EmptyState, ErrorBanner } from '../../../components/common/EmptyState'
import { Icon, type IconName } from '../../../components/common/Icon'
import { PageHeader } from '../../../components/common/PageHeader'
import { SkeletonRows } from '../../../components/common/Spinner'
import { Segmented } from '../../../components/common/Tabs'
import { useApi } from '../../../hooks/useApi'
import { userApi } from '../../../services/api/userApi'
import { cx } from '../../../utils/cx'
import { formatDateTime, formatTime, timeAgo } from '../../../utils/format'
import { ProfileTabs } from '../profile/ProfileTabs'

const LABEL: Record<string, string> = {
  LOGIN: 'Đăng nhập', LOGOUT: 'Đăng xuất', VIEW_DEVICE: 'Xem thiết bị', VIEW_SCREEN: 'Xem màn hình', VIEW_ALERT: 'Xem cảnh báo', PASSWORD_CHANGE: 'Đổi mật khẩu',
  PROFILE_UPDATE: 'Cập nhật hồ sơ', PREFERENCES_UPDATE: 'Đổi tùy chọn', CONTROL_REQUEST: 'Điều khiển từ xa', LOCK: 'Khóa máy', UNLOCK: 'Mở khóa', BROADCAST_START: 'Bắt đầu broadcast', BROADCAST_STOP: 'Dừng broadcast',
}
const ICON: Record<string, IconName> = {
  LOGIN: 'login', LOGOUT: 'logout', VIEW_DEVICE: 'monitor', VIEW_SCREEN: 'eye', VIEW_ALERT: 'alert', PASSWORD_CHANGE: 'key', PROFILE_UPDATE: 'user', PREFERENCES_UPDATE: 'settings',
  CONTROL_REQUEST: 'mouse', LOCK: 'lock', UNLOCK: 'unlock', BROADCAST_START: 'broadcast', BROADCAST_STOP: 'broadcast',
}
type Show = 'all' | 'failed'

export function UserActivityPage() {
  const { data, loading, error, reload } = useApi(() => userApi.activity(100), [])
  const [show, setShow] = useState<Show>('all')
  const rows = useMemo(() => (data ?? []).filter((a) => show === 'all' || a.status !== 'SUCCESS'), [data, show])
  const failed = (data ?? []).filter((a) => a.status !== 'SUCCESS').length
  const lastLogin = (data ?? []).find((a) => a.action === 'LOGIN' && a.status === 'SUCCESS')

  return (
    <>
      <PageHeader eyebrow="Tài khoản" title="Nhật ký hoạt động" subtitle="Lịch sử đăng nhập và các thao tác của bạn trên hệ thống, phục vụ kiểm tra an toàn tài khoản"
        meta={lastLogin && <Badge tone="muted"><Icon name="login" size={11} /> Đăng nhập gần nhất {timeAgo(lastLogin.createdAt)}{lastLogin.ipAddress ? ` từ ${lastLogin.ipAddress}` : ''}</Badge>}
        actions={<Button icon="refresh" onClick={() => void reload()}>Làm mới</Button>} />
      <ProfileTabs />
      <Card bodyClassName="p-0" title="100 hoạt động gần nhất" icon="activity"
        actions={<Segmented<Show> value={show} onChange={setShow} size="sm" items={[{ key: 'all', label: 'Tất cả', count: data?.length }, { key: 'failed', label: 'Thất bại', tone: 'crit', count: failed }]} />}>
        {error && <div className="p-4"><ErrorBanner message={error} onRetry={() => void reload()} /></div>}
        {loading && !data ? <SkeletonRows rows={6} /> : rows.length === 0 ? <EmptyState icon="activity" title={show === 'failed' ? 'Không có thao tác thất bại' : 'Chưa có hoạt động'} compact /> : (
          <TableWrap minWidth={680}>
            <THead cols={['Thời gian', 'Hoạt động', 'Đối tượng', 'Kết quả', 'Địa chỉ IP']} />
            <TBody>
              {rows.map((a) => {
                const ok = a.status === 'SUCCESS'
                return (
                  <tr key={a.id}>
                    <td className="td whitespace-nowrap">
                      <div className="num text-sm">{formatTime(a.createdAt)}</div>
                      <div className="num text-2xs text-muted" title={formatDateTime(a.createdAt)}>{new Date(a.createdAt).toLocaleDateString('vi-VN')} · {timeAgo(a.createdAt)}</div>
                    </td>
                    <td className="td">
                      <span className="flex items-center gap-2.5">
                        <span className={cx('grid h-8 w-8 shrink-0 place-items-center rounded-lg', ok ? 'bg-accent/10 text-accent' : 'bg-crit/[0.12] text-crit')}><Icon name={ICON[a.action] ?? 'activity'} size={14} /></span>
                        <span className="font-medium">{LABEL[a.action] ?? a.action}</span>
                      </span>
                    </td>
                    <td className="td text-sm text-muted">{a.targetType && <span className="text-xs">{a.targetType} </span>}<span className="num">{a.targetId ?? '—'}</span></td>
                    <td className="td"><Badge tone={ok ? 'ok' : 'crit'} size="sm">{ok ? 'Thành công' : 'Thất bại'}</Badge></td>
                    <td className="td num text-xs text-muted">{a.ipAddress ?? '—'}</td>
                  </tr>
                )
              })}
            </TBody>
          </TableWrap>
        )}
      </Card>
    </>
  )
}
