import { useState } from 'react'
import { RuleForm } from '../../../components/alert/RuleForm'
import { SeverityBadge } from '../../../components/alert/SeverityBadge'
import { Button } from '../../../components/common/Button'
import { Callout } from '../../../components/common/Callout'
import { Card } from '../../../components/common/Card'
import { ConfirmDialog } from '../../../components/common/ConfirmDialog'
import { TBody, TableWrap, THead } from '../../../components/common/DataTable'
import { EmptyState, ErrorBanner } from '../../../components/common/EmptyState'
import { Toggle } from '../../../components/common/Field'
import { Icon, type IconName } from '../../../components/common/Icon'
import { PageHeader } from '../../../components/common/PageHeader'
import { SkeletonRows } from '../../../components/common/Spinner'
import { METRIC_LABEL } from '../../../constants'
import { useApi } from '../../../hooks/useApi'
import { useToast } from '../../../hooks/useToast'
import { alertApi } from '../../../services/api/alertApi'
import type { AlertRule } from '../../../types'
import { cx } from '../../../utils/cx'
import { errorMessage } from '../../../utils/errors'
import { AlertsTabs } from './AdminAlertsPage'

const METRIC_ICON: Record<AlertRule['metric'], IconName> = { CPU: 'cpu', RAM: 'ram', DISK: 'disk', AGENT_OFFLINE: 'wifiOff' }

export function AlertRulesPage() {
  const toast = useToast()
  const { data, loading, error, reload } = useApi(() => alertApi.rules(), [])
  const [form, setForm] = useState<{ rule: AlertRule | null } | null>(null)
  const [del, setDel] = useState<AlertRule | null>(null)
  const [busy, setBusy] = useState<number | null>(null)
  const rules = data ?? []
  const enabled = rules.filter((r) => r.enabled).length

  async function toggle(r: AlertRule, on: boolean) {
    setBusy(r.id)
    try {
      await alertApi.updateRule(r.id, { enabled: on })
      void reload()
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(null)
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
      <PageHeader eyebrow="Giám sát" title="Quy tắc cảnh báo" subtitle="Alert Engine đối chiếu CPU, RAM, ổ đĩa và trạng thái Agent với các quy tắc này sau mỗi lần nhận metric"
        actions={<Button variant="primary" icon="plus" onClick={() => setForm({ rule: null })}>Thêm quy tắc</Button>} />
      <AlertsTabs />
      <Card bodyClassName="p-0" title="Danh sách quy tắc" icon="sliders" subtitle={`${enabled}/${rules.length} đang bật`}>
        {error && <div className="p-4"><ErrorBanner message={error} onRetry={() => void reload()} /></div>}
        {loading && !data ? <SkeletonRows rows={5} /> : rules.length === 0 ? (
          <EmptyState icon="sliders" title="Chưa có quy tắc nào" hint="Tạo quy tắc đầu tiên, ví dụ “CPU > 90% trong mức Cao”." action={<Button variant="primary" icon="plus" onClick={() => setForm({ rule: null })}>Thêm quy tắc</Button>} />
        ) : (
          <TableWrap minWidth={720}>
            <THead cols={['Quy tắc', 'Điều kiện kích hoạt', 'Mức độ', 'Trạng thái', { label: '', align: 'right' }]} />
            <TBody>
              {rules.map((r) => (
                <tr key={r.id} className={cx(!r.enabled && 'opacity-60')}>
                  <td className="td">
                    <div className="flex items-center gap-3">
                      <span className={cx('grid h-9 w-9 shrink-0 place-items-center rounded-xl', r.enabled ? 'bg-accent/10 text-accent' : 'bg-surface3 text-muted')}><Icon name={METRIC_ICON[r.metric]} size={16} /></span>
                      <div className="min-w-0">
                        <div className="truncate font-medium">{r.name}</div>
                        <div className="num text-xs text-muted">#{r.id}</div>
                      </div>
                    </div>
                  </td>
                  <td className="td">
                    <span className="num inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface2 px-2.5 py-1 text-xs font-semibold">
                      {METRIC_LABEL[r.metric]}{r.metric !== 'AGENT_OFFLINE' && <><span className="text-muted">{r.operator}</span>{r.threshold}%</>}
                    </span>
                  </td>
                  <td className="td"><SeverityBadge severity={r.severity} /></td>
                  <td className="td">
                    <span className="flex items-center gap-2 text-xs text-muted">
                      <Toggle checked={r.enabled} disabled={busy === r.id} onChange={(v) => void toggle(r, v)} label={`Bật ${r.name}`} size="sm" />
                      {r.enabled ? 'Đang bật' : 'Đã tắt'}
                    </span>
                  </td>
                  <td className="td text-right">
                    <span className="inline-flex gap-1">
                      <Button size="sm" variant="ghost" icon="edit" aria-label="Sửa" title="Sửa" onClick={() => setForm({ rule: r })} />
                      <Button size="sm" variant="ghost" icon="trash" aria-label="Xóa" title="Xóa" onClick={() => setDel(r)} />
                    </span>
                  </td>
                </tr>
              ))}
            </TBody>
          </TableWrap>
        )}
      </Card>
      <Callout tone="info" className="mt-4" compact>Quy tắc <b>Agent offline</b> kích hoạt khi heartbeat quá hạn theo <b>Cài đặt hệ thống</b>; các quy tắc còn lại so sánh phần trăm sử dụng tài nguyên.</Callout>
      {form && <RuleForm rule={form.rule} onClose={() => setForm(null)} onSaved={() => void reload()} />}
      {del && <ConfirmDialog danger icon="trash" title={`Xóa quy tắc “${del.name}”?`} message="Các cảnh báo đã phát sinh từ quy tắc này vẫn được giữ lại." confirmLabel="Xóa" onConfirm={() => void doDelete()} onCancel={() => setDel(null)} />}
    </>
  )
}
