import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Badge } from '../../../components/common/Badge'
import { Button } from '../../../components/common/Button'
import { Card } from '../../../components/common/Card'
import { ConfirmDialog } from '../../../components/common/ConfirmDialog'
import { EmptyState, ErrorBanner } from '../../../components/common/EmptyState'
import { Modal } from '../../../components/common/Modal'
import { PageHeader } from '../../../components/common/PageHeader'
import { PageLoader } from '../../../components/common/Spinner'
import { StatCard } from '../../../components/common/StatCard'
import { TableWrap, THead } from '../../../components/common/DataTable'
import { useApi } from '../../../hooks/useApi'
import { useRealtimeEvent } from '../../../hooks/useRealtime'
import { useToast } from '../../../hooks/useToast'
import { agentApi } from '../../../services/api/agentApi'
import type { Agent } from '../../../types'
import { errorMessage } from '../../../utils/errors'
import { timeAgo } from '../../../utils/format'

export function AdminAgentsPage() {
  const toast = useToast()
  const { data, loading, error, reload } = useApi(() => agentApi.list(), [], 10_000)
  useRealtimeEvent(['DEVICE_ONLINE', 'DEVICE_OFFLINE', 'DEVICE_UPDATED'], () => void reload())
  const [confirm, setConfirm] = useState<Agent | null>(null)
  const [secret, setSecret] = useState<{ deviceCode: string; agentId: string; agentSecret: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const agents = data ?? []
  const online = agents.filter((a) => a.connected).length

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
      <PageHeader title="Agent" subtitle="Theo dõi kết nối, phiên bản, heartbeat và lỗi của Agent trên từng máy" actions={<Button icon="refresh" onClick={() => void reload()}>Làm mới</Button>} />
      <div className="mb-4 grid gap-4 sm:grid-cols-3">
        <StatCard label="Tổng Agent" value={agents.length} icon="agent" tone="accent" />
        <StatCard label="Đang kết nối" value={online} icon="network" tone="ok" />
        <StatCard label="Không kết nối" value={agents.length - online} icon="power" tone="muted" />
      </div>
      <Card bodyClassName="p-0">
        {error && <div className="p-4"><ErrorBanner message={error} onRetry={() => void reload()} /></div>}
        {loading && !data ? <PageLoader /> : agents.length === 0 ? <EmptyState icon="agent" title="Chưa có Agent" hint="Thêm thiết bị để tạo credential cho Agent." /> : (
          <TableWrap>
            <THead cols={['Thiết bị', 'Agent ID', 'IP', 'Phiên bản', 'Kết nối', 'Heartbeat cuối', 'Lỗi gần nhất', { label: '' }]} />
            <tbody className="divide-y divide-line">
              {agents.map((a) => (
                <tr key={a.id} className="hover:bg-surface2/60">
                  <td className="td"><Link to={`/admin/devices/${a.deviceId}`} className="font-medium hover:text-accent">{a.deviceCode}</Link><div className="text-xs text-muted">{a.roomName || '—'}</div></td>
                  <td className="td num text-xs text-muted">{a.agentId}</td>
                  <td className="td num text-xs text-muted">{a.ipAddress || '—'}</td>
                  <td className="td num text-xs">{a.version || '—'}</td>
                  <td className="td"><Badge tone={a.connected ? 'ok' : 'muted'} dot>{a.connected ? 'Online' : 'Offline'}</Badge></td>
                  <td className="td text-xs text-muted">{timeAgo(a.lastHeartbeat)}</td>
                  <td className="td max-w-[220px] truncate text-xs text-crit" title={a.lastError ?? ''}>{a.lastError || '—'}</td>
                  <td className="td text-right"><Button size="sm" variant="ghost" icon="key" onClick={() => setConfirm(a)}>Cấp lại credential</Button></td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        )}
      </Card>
      {confirm && <ConfirmDialog danger title={`Cấp lại credential cho ${confirm.deviceCode}?`} message="Secret cũ sẽ vô hiệu và Agent đang chạy bị ngắt kết nối. Bạn phải cập nhật secret mới trên máy đó." confirmLabel="Cấp lại" loading={busy} onConfirm={() => void doReset()} onCancel={() => setConfirm(null)} />}
      {secret && (
        <Modal title="Credential mới" onClose={() => setSecret(null)} footer={<Button variant="primary" onClick={() => setSecret(null)}>Đã lưu lại, đóng</Button>}>
          <p className="mb-3 text-sm text-muted">Secret chỉ hiển thị <b>một lần</b>. Cập nhật vào cấu hình Agent của máy <b className="text-ink">{secret.deviceCode}</b>.</p>
          <pre className="num overflow-x-auto rounded-lg border border-line bg-surface2 p-3 text-xs leading-6">{`agent-id: ${secret.agentId}\nsecret:   ${secret.agentSecret}`}</pre>
        </Modal>
      )}
    </>
  )
}
