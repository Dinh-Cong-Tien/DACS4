import { useState } from 'react'
import { Badge } from '../../../components/common/Badge'
import { Button } from '../../../components/common/Button'
import { Card } from '../../../components/common/Card'
import { EmptyState, ErrorBanner } from '../../../components/common/EmptyState'
import { PageHeader } from '../../../components/common/PageHeader'
import { PageLoader } from '../../../components/common/Spinner'
import { Tabs } from '../../../components/common/Tabs'
import { TableWrap, THead } from '../../../components/common/DataTable'
import { useApi } from '../../../hooks/useApi'
import { useRealtimeEvent } from '../../../hooks/useRealtime'
import { useToast } from '../../../hooks/useToast'
import { sessionApi } from '../../../services/api/sessionApi'
import { errorMessage } from '../../../utils/errors'
import { formatDateTime } from '../../../utils/format'

type Kind = 'view' | 'control' | 'broadcast' | 'login'
const tone = (s: string) => (s === 'ACTIVE' ? 'ok' : s === 'FAILED' ? 'crit' : 'muted')

export function AdminSessionsPage() {
  const toast = useToast()
  const [tab, setTab] = useState<Kind>('view')
  const { data, loading, error, reload } = useApi(() => sessionApi.overview(undefined, 100), [], 8_000)
  useRealtimeEvent(['SESSION_UPDATED', 'BROADCAST_STATE'], () => void reload())

  async function end(kind: Kind, id: number) {
    try {
      await sessionApi.end(kind, id)
      toast.success('Đã kết thúc phiên')
      void reload()
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }
  const counts = {
    view: data?.view.filter((s) => s.status === 'ACTIVE').length ?? 0,
    control: data?.control.filter((s) => s.status === 'ACTIVE').length ?? 0,
    broadcast: data?.broadcast.filter((s) => s.status === 'ACTIVE').length ?? 0,
    login: data?.login.length ?? 0,
  }

  return (
    <>
      <PageHeader title="Phiên làm việc" subtitle="Phiên xem màn hình, điều khiển, broadcast và đăng nhập" actions={<Button icon="refresh" onClick={() => void reload()}>Làm mới</Button>} />
      <Card bodyClassName="p-0">
        <div className="px-4 pt-2">
          <Tabs value={tab} onChange={(k) => setTab(k as Kind)} items={[
            { key: 'view', label: `Xem màn hình (${counts.view})`, icon: 'eye' },
            { key: 'control', label: `Điều khiển (${counts.control})`, icon: 'mouse' },
            { key: 'broadcast', label: `Broadcast (${counts.broadcast})`, icon: 'broadcast' },
            { key: 'login', label: `Đăng nhập (${counts.login})`, icon: 'key' },
          ]} />
        </div>
        {error && <div className="p-4"><ErrorBanner message={error} onRetry={() => void reload()} /></div>}
        {loading && !data ? <PageLoader /> : !data ? null : (
          <>
            {tab === 'view' && (data.view.length === 0 ? <EmptyState icon="eye" title="Chưa có phiên xem màn hình" /> : (
              <TableWrap><THead cols={['Người dùng', 'Thiết bị', 'Chế độ', 'Bắt đầu', 'Kết thúc', 'Trạng thái', { label: '' }]} /><tbody className="divide-y divide-line">
                {data.view.map((s) => <tr key={s.id}><td className="td font-medium">{s.username}</td><td className="td">{s.deviceCode}</td><td className="td text-muted">{s.mode}</td><td className="td num text-xs text-muted">{formatDateTime(s.startedAt)}</td><td className="td num text-xs text-muted">{formatDateTime(s.endedAt)}</td><td className="td"><Badge tone={tone(s.status)} dot>{s.status}</Badge></td><td className="td text-right">{s.status === 'ACTIVE' && <Button size="sm" variant="danger" onClick={() => void end('view', s.id)}>Kết thúc</Button>}</td></tr>)}
              </tbody></TableWrap>))}
            {tab === 'control' && (data.control.length === 0 ? <EmptyState icon="mouse" title="Chưa có phiên điều khiển" /> : (
              <TableWrap><THead cols={['Admin', 'Thiết bị', 'Bắt đầu', 'Kết thúc', 'Kết quả', 'Trạng thái', { label: '' }]} /><tbody className="divide-y divide-line">
                {data.control.map((s) => <tr key={s.id}><td className="td font-medium">{s.username}</td><td className="td">{s.deviceCode}</td><td className="td num text-xs text-muted">{formatDateTime(s.startedAt)}</td><td className="td num text-xs text-muted">{formatDateTime(s.endedAt)}</td><td className="td max-w-[220px] truncate text-xs text-muted" title={s.result ?? ''}>{s.result ?? '—'}</td><td className="td"><Badge tone={tone(s.status)} dot>{s.status}</Badge></td><td className="td text-right">{s.status === 'ACTIVE' && <Button size="sm" variant="danger" onClick={() => void end('control', s.id)}>Kết thúc</Button>}</td></tr>)}
              </tbody></TableWrap>))}
            {tab === 'broadcast' && (data.broadcast.length === 0 ? <EmptyState icon="broadcast" title="Chưa có phiên broadcast" /> : (
              <TableWrap><THead cols={['Admin', 'Phạm vi', 'Số máy', 'Bắt đầu', 'Kết thúc', 'Trạng thái', { label: '' }]} /><tbody className="divide-y divide-line">
                {data.broadcast.map((s) => <tr key={s.id}><td className="td font-medium">{s.username}</td><td className="td">{s.targetScope}</td><td className="td num">{s.targetCount}</td><td className="td num text-xs text-muted">{formatDateTime(s.startedAt)}</td><td className="td num text-xs text-muted">{formatDateTime(s.endedAt)}</td><td className="td"><Badge tone={tone(s.status)} dot>{s.status}</Badge></td><td className="td text-right">{s.status === 'ACTIVE' && <Button size="sm" variant="danger" onClick={() => void end('broadcast', s.id)}>Dừng</Button>}</td></tr>)}
              </tbody></TableWrap>))}
            {tab === 'login' && (data.login.length === 0 ? <EmptyState icon="key" title="Không có phiên đăng nhập" /> : (
              <TableWrap><THead cols={['Người dùng', 'Vai trò', 'IP', 'Trình duyệt', 'Đăng nhập lúc', 'Hết hạn', { label: '' }]} /><tbody className="divide-y divide-line">
                {data.login.map((s) => <tr key={s.id}><td className="td font-medium">{s.username}</td><td className="td"><Badge tone={s.role === 'ADMIN' ? 'accent' : 'info'}>{s.role}</Badge></td><td className="td num text-xs text-muted">{s.ipAddress ?? '—'}</td><td className="td max-w-[220px] truncate text-xs text-muted" title={s.userAgent ?? ''}>{s.userAgent ?? '—'}</td><td className="td num text-xs text-muted">{formatDateTime(s.createdAt)}</td><td className="td num text-xs text-muted">{formatDateTime(s.expiresAt)}</td><td className="td text-right"><Button size="sm" variant="danger" onClick={() => void end('login', s.id)}>Thu hồi</Button></td></tr>)}
              </tbody></TableWrap>))}
          </>
        )}
      </Card>
    </>
  )
}
