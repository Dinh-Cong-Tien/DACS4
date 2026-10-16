import { Badge } from '../../../components/common/Badge'
import { Button } from '../../../components/common/Button'
import { Card } from '../../../components/common/Card'
import { EmptyState, ErrorBanner } from '../../../components/common/EmptyState'
import { PageHeader } from '../../../components/common/PageHeader'
import { PageLoader } from '../../../components/common/Spinner'
import { TableWrap, THead } from '../../../components/common/DataTable'
import { useApi } from '../../../hooks/useApi'
import { userApi } from '../../../services/api/userApi'
import { formatDateTime } from '../../../utils/format'

const LABEL: Record<string, string> = {
  LOGIN: 'Đăng nhập', LOGOUT: 'Đăng xuất', VIEW_DEVICE: 'Xem thiết bị', VIEW_SCREEN: 'Xem màn hình', VIEW_ALERT: 'Xem cảnh báo', PASSWORD_CHANGE: 'Đổi mật khẩu',
}

export function UserActivityPage() {
  const { data, loading, error, reload } = useApi(() => userApi.activity(100), [])
  return (
    <>
      <PageHeader title="Hoạt động của tôi" subtitle="Đăng nhập, đăng xuất, xem thiết bị, xem màn hình, xem cảnh báo" actions={<Button icon="refresh" onClick={() => void reload()}>Làm mới</Button>} />
      <Card bodyClassName="p-0">
        {error && <div className="p-4"><ErrorBanner message={error} onRetry={() => void reload()} /></div>}
        {loading && !data ? <PageLoader /> : (data ?? []).length === 0 ? <EmptyState icon="activity" title="Chưa có hoạt động" /> : (
          <TableWrap>
            <THead cols={['Thời gian', 'Hoạt động', 'Đối tượng', 'Kết quả', 'IP']} />
            <tbody className="divide-y divide-line">
              {(data ?? []).map((a) => (
                <tr key={a.id} className="hover:bg-surface2/60">
                  <td className="td num text-xs text-muted">{formatDateTime(a.createdAt)}</td>
                  <td className="td font-medium">{LABEL[a.action] ?? a.action}</td>
                  <td className="td text-muted">{a.targetId ?? '—'}</td>
                  <td className="td"><Badge tone={a.status === 'SUCCESS' ? 'ok' : 'crit'}>{a.status === 'SUCCESS' ? 'Thành công' : 'Thất bại'}</Badge></td>
                  <td className="td num text-xs text-muted">{a.ipAddress ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        )}
      </Card>
    </>
  )
}
