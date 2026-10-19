import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Avatar } from '../../../components/common/Avatar'
import { Badge } from '../../../components/common/Badge'
import { Button } from '../../../components/common/Button'
import { Card } from '../../../components/common/Card'
import { ConfirmDialog } from '../../../components/common/ConfirmDialog'
import { TBody, TableWrap, THead } from '../../../components/common/DataTable'
import { EmptyState, ErrorBanner } from '../../../components/common/EmptyState'
import { Icon } from '../../../components/common/Icon'
import { PageHeader } from '../../../components/common/PageHeader'
import { SkeletonRows } from '../../../components/common/Spinner'
import { StatCard } from '../../../components/common/StatCard'
import { Segmented, Tabs } from '../../../components/common/Tabs'
import { ROLE_LABEL, ROLE_TONE } from '../../../constants'
import { useApi } from '../../../hooks/useApi'
import { useRealtimeEvent } from '../../../hooks/useRealtime'
import { useToast } from '../../../hooks/useToast'
import { sessionApi } from '../../../services/api/sessionApi'
import { errorMessage } from '../../../utils/errors'
import { formatDateTime, timeAgo } from '../../../utils/format'

type Kind = 'view' | 'control' | 'broadcast' | 'login'
type Show = 'active' | 'all'
const tone = (s: string) => (s === 'ACTIVE' ? 'ok' : s === 'FAILED' ? 'crit' : 'muted')
const LABEL: Record<string, string> = { ACTIVE: 'Đang hoạt động', ENDED: 'Đã kết thúc', FAILED: 'Thất bại', DEVICE_OFFLINE: 'Thiết bị offline' }

function Status({ s }: { s: string }) {
  return <Badge tone={tone(s)} dot pulse={s === 'ACTIVE'} size="sm">{LABEL[s] ?? s}</Badge>
}
function When({ iso }: { iso?: string | null }) {
  if (!iso) return <span className="text-muted">—</span>
  return <span className="num text-xs" title={formatDateTime(iso)}>{timeAgo(iso)}</span>
}
function Who({ name }: { name: string }) {
  return <span className="flex items-center gap-2.5"><Avatar name={name} size={28} /><span className="font-medium">{name}</span></span>
}
function Dev({ code }: { code: string }) {
  return <span className="num font-semibold">{code}</span>
}
/** Trình duyệt rút gọn từ user-agent. */
function ua(s?: string | null) {
  if (!s) return '—'
  const b = /Edg\//.test(s) ? 'Edge' : /Chrome\//.test(s) ? 'Chrome' : /Firefox\//.test(s) ? 'Firefox' : /Safari\//.test(s) ? 'Safari' : 'Trình duyệt'
  const os = /Windows/.test(s) ? 'Windows' : /Mac OS/.test(s) ? 'macOS' : /Linux/.test(s) ? 'Linux' : /Android/.test(s) ? 'Android' : /iPhone|iPad/.test(s) ? 'iOS' : ''
  return os ? `${b} · ${os}` : b
}

export function AdminSessionsPage() {
  const toast = useToast()
  const [tab, setTab] = useState<Kind>('view')
  const [show, setShow] = useState<Show>('all')
  const [confirm, setConfirm] = useState<{ kind: Kind; id: number; label: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const { data, loading, error, reload } = useApi(() => sessionApi.overview(undefined, 100), [], 8_000)
  useRealtimeEvent(['SESSION_UPDATED', 'BROADCAST_STATE'], () => void reload())

  async function end() {
    if (!confirm) return
    setBusy(true)
    try {
      await sessionApi.end(confirm.kind, confirm.id)
      toast.success(confirm.kind === 'login' ? 'Đã thu hồi phiên đăng nhập' : 'Đã kết thúc phiên')
      setConfirm(null)
      void reload()
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  const counts = {
    view: data?.view.filter((s) => s.status === 'ACTIVE').length ?? 0,
    control: data?.control.filter((s) => s.status === 'ACTIVE').length ?? 0,
    broadcast: data?.broadcast.filter((s) => s.status === 'ACTIVE').length ?? 0,
    login: data?.login.length ?? 0,
  }
  const only = <T extends { status?: string }>(rows: T[]) => (show === 'active' && tab !== 'login' ? rows.filter((r) => r.status === 'ACTIVE') : rows)
  const endBtn = (kind: Kind, id: number, label: string, text = 'Kết thúc') => <Button size="sm" variant="danger" icon="stop" onClick={() => setConfirm({ kind, id, label })}>{text}</Button>

  return (
    <>
      <PageHeader eyebrow="Điều hành" title="Phiên làm việc" subtitle="Theo dõi và chấm dứt các phiên xem màn hình, điều khiển từ xa, broadcast và đăng nhập" actions={<Button icon="refresh" onClick={() => void reload()}>Làm mới</Button>} />
      <div className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Đang xem màn hình" value={counts.view} icon="eye" tone={counts.view ? 'info' : 'muted'} onClick={() => setTab('view')} />
        <StatCard label="Đang điều khiển" value={counts.control} icon="mouse" tone={counts.control ? 'accent' : 'muted'} onClick={() => setTab('control')} />
        <StatCard label="Đang broadcast" value={counts.broadcast} icon="broadcast" tone={counts.broadcast ? 'warn' : 'muted'} onClick={() => setTab('broadcast')} />
        <StatCard label="Phiên đăng nhập" value={counts.login} icon="key" tone="ok" onClick={() => setTab('login')} />
      </div>
      <Card bodyClassName="p-0">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-2">
          <Tabs value={tab} onChange={(k) => setTab(k as Kind)} className="border-b-0" items={[
            { key: 'view', label: 'Xem màn hình', icon: 'eye', count: counts.view },
            { key: 'control', label: 'Điều khiển', icon: 'mouse', count: counts.control },
            { key: 'broadcast', label: 'Broadcast', icon: 'broadcast', count: counts.broadcast },
            { key: 'login', label: 'Đăng nhập', icon: 'key', count: counts.login },
          ]} />
          {tab !== 'login' && <Segmented<Show> value={show} onChange={setShow} size="sm" items={[{ key: 'all', label: 'Tất cả' }, { key: 'active', label: 'Đang hoạt động', tone: 'ok' }]} />}
        </div>
        <div className="border-t border-line" />
        {error && <div className="p-4"><ErrorBanner message={error} onRetry={() => void reload()} /></div>}
        {loading && !data ? <SkeletonRows rows={6} /> : !data ? null : (
          <>
            {tab === 'view' && (only(data.view).length === 0 ? <EmptyState icon="eye" title="Chưa có phiên xem màn hình" compact /> : (
              <TableWrap minWidth={820}>
                <THead cols={['Người dùng', 'Thiết bị', 'Chế độ', 'Bắt đầu', 'Kết thúc', 'Trạng thái', { label: '', align: 'right' }]} />
                <TBody>
                  {only(data.view).map((s) => (
                    <tr key={s.id}>
                      <td className="td"><Who name={s.username} /></td>
                      <td className="td"><Dev code={s.deviceCode} /></td>
                      <td className="td"><Badge tone="muted" size="sm">{s.mode}</Badge></td>
                      <td className="td"><When iso={s.startedAt} /></td>
                      <td className="td"><When iso={s.endedAt} /></td>
                      <td className="td"><Status s={s.status} /></td>
                      <td className="td text-right">{s.status === 'ACTIVE' && endBtn('view', s.id, `phiên xem ${s.deviceCode} của ${s.username}`)}</td>
                    </tr>
                  ))}
                </TBody>
              </TableWrap>
            ))}
            {tab === 'control' && (only(data.control).length === 0 ? <EmptyState icon="mouse" title="Chưa có phiên điều khiển" compact /> : (
              <TableWrap minWidth={820}>
                <THead cols={['Quản trị viên', 'Thiết bị', 'Bắt đầu', 'Kết thúc', 'Kết quả', 'Trạng thái', { label: '', align: 'right' }]} />
                <TBody>
                  {only(data.control).map((s) => (
                    <tr key={s.id}>
                      <td className="td"><Who name={s.username} /></td>
                      <td className="td"><Dev code={s.deviceCode} /></td>
                      <td className="td"><When iso={s.startedAt} /></td>
                      <td className="td"><When iso={s.endedAt} /></td>
                      <td className="td max-w-[220px] truncate text-xs text-muted" title={s.result ?? ''}>{s.result ?? '—'}</td>
                      <td className="td"><Status s={s.status} /></td>
                      <td className="td text-right">{s.status === 'ACTIVE' && endBtn('control', s.id, `phiên điều khiển ${s.deviceCode}`)}</td>
                    </tr>
                  ))}
                </TBody>
              </TableWrap>
            ))}
            {tab === 'broadcast' && (only(data.broadcast).length === 0 ? <EmptyState icon="broadcast" title="Chưa có phiên broadcast" compact /> : (
              <TableWrap minWidth={820}>
                <THead cols={['Người phát', 'Phạm vi', { label: 'Số máy', align: 'right' }, 'Bắt đầu', 'Kết thúc', 'Trạng thái', { label: '', align: 'right' }]} />
                <TBody>
                  {only(data.broadcast).map((s) => (
                    <tr key={s.id}>
                      <td className="td"><Who name={s.username} /></td>
                      <td className="td"><Badge tone="accent" size="sm">{s.targetScope}</Badge></td>
                      <td className="td num text-right">{s.targetCount}</td>
                      <td className="td"><When iso={s.startedAt} /></td>
                      <td className="td"><When iso={s.endedAt} /></td>
                      <td className="td"><Status s={s.status} /></td>
                      <td className="td text-right">{s.status === 'ACTIVE' && endBtn('broadcast', s.id, `broadcast của ${s.username}`, 'Dừng')}</td>
                    </tr>
                  ))}
                </TBody>
              </TableWrap>
            ))}
            {tab === 'login' && (data.login.length === 0 ? <EmptyState icon="key" title="Không có phiên đăng nhập" compact /> : (
              <TableWrap minWidth={880}>
                <THead cols={['Người dùng', 'Vai trò', 'Địa chỉ IP', 'Trình duyệt', 'Đăng nhập', 'Hết hạn', { label: '', align: 'right' }]} />
                <TBody>
                  {data.login.map((s) => (
                    <tr key={s.id}>
                      <td className="td"><Who name={s.username} /></td>
                      <td className="td"><Badge tone={ROLE_TONE[s.role] ?? 'muted'} size="sm">{ROLE_LABEL[s.role] ?? s.role}</Badge></td>
                      <td className="td num text-xs text-muted">{s.ipAddress ?? '—'}</td>
                      <td className="td text-xs text-muted" title={s.userAgent ?? ''}><span className="flex items-center gap-1.5"><Icon name="globe" size={13} />{ua(s.userAgent)}</span></td>
                      <td className="td"><When iso={s.createdAt} /></td>
                      <td className="td num whitespace-nowrap text-xs text-muted">{formatDateTime(s.expiresAt)}</td>
                      <td className="td text-right"><Button size="sm" variant="danger" icon="logout" onClick={() => setConfirm({ kind: 'login', id: s.id, label: `phiên đăng nhập của ${s.username}` })}>Thu hồi</Button></td>
                    </tr>
                  ))}
                </TBody>
              </TableWrap>
            ))}
          </>
        )}
        <div className="border-t border-line px-4 py-3 text-xs text-muted">
          <span className="flex items-center gap-1.5"><Icon name="info" size={13} /> Tự làm mới mỗi 8 giây. Xem <Link to="/admin/audit" className="link">Nhật ký</Link> để truy vết chi tiết từng thao tác.</span>
        </div>
      </Card>
      {confirm && <ConfirmDialog danger icon="stop" title={`Kết thúc ${confirm.label}?`} message={confirm.kind === 'login' ? 'Người dùng sẽ bị đăng xuất ngay lập tức và phải đăng nhập lại.' : 'Phiên sẽ bị chấm dứt ngay lập tức ở cả phía Dashboard và Agent.'} confirmLabel={confirm.kind === 'login' ? 'Thu hồi' : 'Kết thúc'} loading={busy} onConfirm={() => void end()} onCancel={() => setConfirm(null)} />}
    </>
  )
}
