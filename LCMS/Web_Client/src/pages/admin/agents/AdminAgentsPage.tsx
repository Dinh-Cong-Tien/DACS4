import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Badge } from '../../../components/common/Badge'
import { Button } from '../../../components/common/Button'
import { Callout } from '../../../components/common/Callout'
import { Card } from '../../../components/common/Card'
import { ConfirmDialog } from '../../../components/common/ConfirmDialog'
import { TBody, TableWrap, THead } from '../../../components/common/DataTable'
import { EmptyState, ErrorBanner } from '../../../components/common/EmptyState'
import { SearchBox } from '../../../components/common/Field'
import { Icon } from '../../../components/common/Icon'
import { Modal } from '../../../components/common/Modal'
import { PageHeader } from '../../../components/common/PageHeader'
import { SkeletonRows } from '../../../components/common/Spinner'
import { StatCard } from '../../../components/common/StatCard'
import { Segmented } from '../../../components/common/Tabs'
import { CredentialBlock } from '../../../components/device/CredentialBlock'
import { useApi } from '../../../hooks/useApi'
import { useRealtimeEvent } from '../../../hooks/useRealtime'
import { useToast } from '../../../hooks/useToast'
import { agentApi } from '../../../services/api/agentApi'
import { useLive } from '../../../stores/liveStore'
import type { Agent } from '../../../types'
import { cx } from '../../../utils/cx'
import { errorMessage } from '../../../utils/errors'
import { formatDateTime, timeAgo } from '../../../utils/format'

type Filter = 'all' | 'online' | 'offline' | 'error'

export function AdminAgentsPage() {
  const toast = useToast()
  const { data, loading, error, reload } = useApi(() => agentApi.list(), [], 10_000)
  useRealtimeEvent(['DEVICE_ONLINE', 'DEVICE_OFFLINE', 'DEVICE_UPDATED'], () => void reload())
  const conn = useLive((s) => s.connection)
  const [filter, setFilter] = useState<Filter>('all')
  const [q, setQ] = useState('')
  const [confirm, setConfirm] = useState<Agent | null>(null)
  const [secret, setSecret] = useState<{ deviceCode: string; agentId: string; agentSecret: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const agents = useMemo(() => data ?? [], [data])
  const online = agents.filter((a) => a.connected).length
  const withError = agents.filter((a) => a.lastError).length
  const versions = new Set(agents.map((a) => a.version).filter(Boolean)).size

  const list = useMemo(() => {
    const s = q.trim().toLowerCase()
    return agents.filter((a) => {
      if (filter === 'online' && !a.connected) return false
      if (filter === 'offline' && a.connected) return false
      if (filter === 'error' && !a.lastError) return false
      if (!s) return true
      return [a.deviceCode, a.agentId, a.hostname, a.ipAddress, a.roomName, a.version].some((v) => v?.toLowerCase().includes(s))
    })
  }, [agents, filter, q])

  async function doReset() {
    if (!confirm) return
    setBusy(true)
    try {
      setSecret(await agentApi.resetCredential(confirm.deviceId))
      setConfirm(null)
      void reload()
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="Quản lý"
        title="Agent"
        subtitle="Theo dõi kết nối TCP, phiên bản, heartbeat và lỗi của Agent trên từng máy trạm"
        meta={<Badge tone={conn === 'open' ? 'ok' : 'warn'} dot pulse={conn === 'open'}>{conn === 'open' ? 'Realtime đã kết nối' : 'Realtime đang kết nối lại'}</Badge>}
        actions={<Button icon="refresh" onClick={() => void reload()}>Làm mới</Button>}
      />
      <div className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Tổng Agent" value={agents.length} icon="agent" tone="accent" hint={`${versions} phiên bản`} />
        <StatCard label="Đang kết nối" value={online} icon="wifi" tone="ok" hint={agents.length ? `${Math.round((online / agents.length) * 100)}% tổng số` : undefined} onClick={() => setFilter('online')} />
        <StatCard label="Mất kết nối" value={agents.length - online} icon="wifiOff" tone="muted" onClick={() => setFilter('offline')} />
        <StatCard label="Có lỗi gần nhất" value={withError} icon="alertCircle" tone={withError ? 'crit' : 'muted'} onClick={() => setFilter('error')} />
      </div>
      <Card bodyClassName="p-0">
        <div className="flex flex-wrap items-center gap-3 border-b border-line bg-surface2/40 p-4">
          <div className="min-w-[220px] flex-1"><SearchBox value={q} onChange={setQ} placeholder="Tìm mã máy, Agent ID, IP, phiên bản..." /></div>
          <Segmented<Filter>
            value={filter}
            onChange={setFilter}
            items={[
              { key: 'all', label: 'Tất cả', count: agents.length },
              { key: 'online', label: 'Kết nối', tone: 'ok', count: online },
              { key: 'offline', label: 'Mất kết nối', tone: 'muted', count: agents.length - online },
              { key: 'error', label: 'Có lỗi', tone: 'crit', count: withError },
            ]}
          />
        </div>
        {error && <div className="p-4"><ErrorBanner message={error} onRetry={() => void reload()} /></div>}
        {loading && !data ? <SkeletonRows rows={6} /> : list.length === 0 ? (
          <EmptyState icon="agent" title={agents.length === 0 ? 'Chưa có Agent' : 'Không có Agent phù hợp'} hint={agents.length === 0 ? 'Thêm thiết bị ở trang Thiết bị để tạo credential cho Agent.' : 'Thử đổi bộ lọc hoặc từ khóa.'} />
        ) : (
          <TableWrap minWidth={960}>
            <THead cols={['Thiết bị', 'Agent ID', 'Địa chỉ IP', 'Phiên bản', 'Kết nối', 'Heartbeat cuối', 'Lỗi gần nhất', { label: '', align: 'right' }]} />
            <TBody>
              {list.map((a) => (
                <tr key={a.id}>
                  <td className="td">
                    <div className="flex items-center gap-3">
                      <span className={cx('grid h-9 w-9 shrink-0 place-items-center rounded-xl', a.connected ? 'bg-ok/[0.12] text-ok' : 'bg-surface3 text-muted')}><Icon name="agent" size={16} /></span>
                      <div className="min-w-0">
                        <Link to={`/admin/devices/${a.deviceId}`} className="num font-semibold transition hover:text-accent">{a.deviceCode}</Link>
                        <div className="truncate text-xs text-muted">{a.hostname || '—'}{a.roomName ? ` · ${a.roomName}` : ''}</div>
                      </div>
                    </div>
                  </td>
                  <td className="td num whitespace-nowrap text-xs text-muted">{a.agentId}</td>
                  <td className="td num text-xs text-muted">{a.ipAddress || '—'}</td>
                  <td className="td">{a.version ? <Badge tone="muted" size="sm"><span className="num">v{a.version.replace(/^v/i, '')}</span></Badge> : <span className="text-muted">—</span>}</td>
                  <td className="td whitespace-nowrap">
                    <Badge tone={a.connected ? 'ok' : 'muted'} dot pulse={a.connected}>{a.connected ? 'Đang kết nối' : 'Mất kết nối'}</Badge>
                    {!a.enabled && <Badge tone="warn" size="sm" className="ml-1.5">Tắt</Badge>}
                  </td>
                  <td className="td whitespace-nowrap text-xs text-muted" title={formatDateTime(a.lastHeartbeat)}>{timeAgo(a.lastHeartbeat)}</td>
                  <td className="td max-w-[220px]">
                    {a.lastError ? <span className="flex items-center gap-1.5 truncate text-xs text-crit" title={a.lastError}><Icon name="alertCircle" size={13} className="shrink-0" />{a.lastError}</span> : <span className="text-xs text-muted">—</span>}
                  </td>
                  <td className="td text-right"><Button size="sm" variant="ghost" icon="key" title="Cấp lại credential" aria-label={`Cấp lại credential cho ${a.deviceCode}`} onClick={() => setConfirm(a)} /></td>
                </tr>
              ))}
            </TBody>
          </TableWrap>
        )}
        <div className="border-t border-line px-4 py-3 text-xs text-muted">
          <span className="flex items-center gap-1.5"><Icon name="info" size={13} /> Agent kết nối tới máy chủ qua cổng TCP (NDJSON). Heartbeat quá hạn sẽ chuyển thiết bị sang trạng thái Mất tín hiệu.</span>
        </div>
      </Card>
      {confirm && <ConfirmDialog danger icon="key" title={`Cấp lại credential cho ${confirm.deviceCode}?`} message="Secret cũ sẽ vô hiệu ngay lập tức và Agent đang chạy bị ngắt kết nối. Bạn phải cập nhật secret mới trên máy đó." confirmLabel="Cấp lại" loading={busy} onConfirm={() => void doReset()} onCancel={() => setConfirm(null)} />}
      {secret && (
        <Modal title="Credential mới" description={`Cập nhật vào cấu hình Agent của máy ${secret.deviceCode}.`} icon="shieldCheck" onClose={() => setSecret(null)} footer={<Button variant="primary" icon="check" onClick={() => setSecret(null)}>Đã lưu lại, đóng</Button>}>
          <CredentialBlock cred={secret} />
          <Callout tone="info" compact className="mt-4">Sau khi cập nhật, khởi động lại Agent để kết nối với secret mới.</Callout>
        </Modal>
      )}
    </>
  )
}
