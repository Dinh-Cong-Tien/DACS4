import { useState } from 'react'
import { RuleForm } from '../../../components/alert/RuleForm'
import { SeverityBadge } from '../../../components/alert/SeverityBadge'
import { Badge } from '../../../components/common/Badge'
import { Button } from '../../../components/common/Button'
import { Card } from '../../../components/common/Card'
import { ConfirmDialog } from '../../../components/common/ConfirmDialog'
import { EmptyState, ErrorBanner } from '../../../components/common/EmptyState'
import { Toggle } from '../../../components/common/Field'
import { PageHeader } from '../../../components/common/PageHeader'
import { PageLoader } from '../../../components/common/Spinner'
import { TableWrap, THead } from '../../../components/common/DataTable'
import { METRIC_LABEL } from '../../../constants'
import { useApi } from '../../../hooks/useApi'
import { useToast } from '../../../hooks/useToast'
import { alertApi } from '../../../services/api/alertApi'
import type { AlertRule } from '../../../types'
import { errorMessage } from '../../../utils/errors'
import { AlertsTabs } from './AdminAlertsPage'

export function AlertRulesPage() {
  const toast = useToast()
  const { data, loading, error, reload } = useApi(() => alertApi.rules(), [])
  const [form, setForm] = useState<{ rule: AlertRule | null } | null>(null)
  const [del, setDel] = useState<AlertRule | null>(null)

  async function toggle(r: AlertRule, enabled: boolean) {
    try {
      await alertApi.updateRule(r.id, { enabled })
      void reload()
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }
  async function doDelete() {
    if (!del) return
    try {
      await alertApi.deleteRule(del.id)
      toast.success('Đã xóa quy tắc')
      setDel(null)
      void reload()
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  return (
    <>
      <PageHeader title="Quy tắc cảnh báo" subtitle="Alert Engine so khớp số liệu từ Agent với các quy tắc này"
        actions={<Button variant="primary" icon="plus" onClick={() => setForm({ rule: null })}>Thêm quy tắc</Button>} />
      <AlertsTabs />
      <Card bodyClassName="p-0">
        {error && <div className="p-4"><ErrorBanner message={error} onRetry={() => void reload()} /></div>}
        {loading && !data ? <PageLoader /> : (data ?? []).length === 0 ? <EmptyState icon="settings" title="Chưa có quy tắc nào" /> : (
          <TableWrap>
            <THead cols={['Tên', 'Điều kiện', 'Mức độ', 'Bật', { label: '' }]} />
            <tbody className="divide-y divide-line">
              {(data ?? []).map((r) => (
                <tr key={r.id} className="hover:bg-surface2/60">
                  <td className="td font-medium">{r.name}</td>
                  <td className="td"><Badge tone="muted">{METRIC_LABEL[r.metric]}{r.metric !== 'AGENT_OFFLINE' ? ` ${r.operator} ${r.threshold}%` : ''}</Badge></td>
                  <td className="td"><SeverityBadge severity={r.severity} /></td>
                  <td className="td"><Toggle checked={r.enabled} onChange={(v) => void toggle(r, v)} label={`Bật ${r.name}`} /></td>
                  <td className="td text-right"><span className="inline-flex gap-1"><Button size="sm" variant="ghost" icon="edit" aria-label="Sửa" onClick={() => setForm({ rule: r })} /><Button size="sm" variant="ghost" icon="trash" aria-label="Xóa" onClick={() => setDel(r)} /></span></td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        )}
      </Card>
      {form && <RuleForm rule={form.rule} onClose={() => setForm(null)} onSaved={() => void reload()} />}
      {del && <ConfirmDialog danger title={`Xóa quy tắc "${del.name}"?`} message="Các cảnh báo đã phát sinh vẫn được giữ lại." confirmLabel="Xóa" onConfirm={() => void doDelete()} onCancel={() => setDel(null)} />}
    </>
  )
}
