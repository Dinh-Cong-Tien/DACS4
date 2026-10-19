import { useState } from 'react'
import { METRIC_LABEL, SEVERITY_LABEL } from '../../constants'
import { alertApi } from '../../services/api/alertApi'
import type { AlertRule, Severity } from '../../types'
import { errorMessage } from '../../utils/errors'
import { Button } from '../common/Button'
import { Callout } from '../common/Callout'
import { Field, Select, SettingRow, TextInput, Toggle } from '../common/Field'
import { Modal } from '../common/Modal'
import { SeverityBadge } from './SeverityBadge'

export function RuleForm({ rule, onClose, onSaved }: { rule?: AlertRule | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(rule?.name ?? '')
  const [metric, setMetric] = useState<AlertRule['metric']>(rule?.metric ?? 'CPU')
  const [operator, setOperator] = useState<AlertRule['operator']>(rule?.operator ?? '>')
  const [threshold, setThreshold] = useState(String(rule?.threshold ?? 90))
  const [severity, setSeverity] = useState<Severity>(rule?.severity ?? 'HIGH')
  const [enabled, setEnabled] = useState(rule?.enabled ?? true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const offline = metric === 'AGENT_OFFLINE'

  async function submit() {
    setBusy(true)
    setError(null)
    const body = { name: name.trim(), metric, operator, threshold: offline ? 0 : Number(threshold), severity, enabled }
    try {
      if (rule) await alertApi.updateRule(rule.id, body)
      else await alertApi.createRule(body)
      onSaved()
      onClose()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title={rule ? 'Sửa quy tắc cảnh báo' : 'Thêm quy tắc cảnh báo'}
      description="Alert Engine đối chiếu số liệu Agent gửi về với quy tắc này."
      icon="sliders"
      onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>Hủy</Button><Button variant="primary" icon="check" loading={busy} disabled={!name.trim()} onClick={submit}>{rule ? 'Lưu thay đổi' : 'Tạo quy tắc'}</Button></>}
    >
      <div className="space-y-4">
        {error && <Callout tone="crit" compact>{error}</Callout>}
        <Field label="Tên quy tắc" required><TextInput value={name} onChange={(e) => setName(e.target.value)} placeholder="CPU vượt 90%" autoFocus /></Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Chỉ số">
            <Select value={metric} onChange={(e) => setMetric(e.target.value as AlertRule['metric'])}>
              {Object.entries(METRIC_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
          <Field label="Điều kiện">
            <Select value={operator} onChange={(e) => setOperator(e.target.value as AlertRule['operator'])} disabled={offline}>
              {['>', '>=', '<', '<='].map((o) => <option key={o}>{o}</option>)}
            </Select>
          </Field>
          <Field label="Ngưỡng (%)">
            <TextInput className="num" type="number" min={0} max={100} value={offline ? '' : threshold} onChange={(e) => setThreshold(e.target.value)} disabled={offline} placeholder={offline ? '—' : '90'} />
          </Field>
        </div>
        <Field label="Mức độ">
          <Select value={severity} onChange={(e) => setSeverity(e.target.value as Severity)}>
            {(Object.keys(SEVERITY_LABEL) as Severity[]).map((s) => <option key={s} value={s}>{SEVERITY_LABEL[s]}</option>)}
          </Select>
        </Field>
        <div className="rounded-xl border border-line bg-surface2/60 px-4 py-3">
          <div className="eyebrow mb-1.5">Xem trước</div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span>Phát cảnh báo</span>
            <SeverityBadge severity={severity} size="sm" />
            <span>khi</span>
            <span className="num rounded-md bg-surface3 px-1.5 py-0.5 font-semibold">{offline ? 'Agent mất kết nối' : `${METRIC_LABEL[metric]} ${operator} ${threshold || 0}%`}</span>
          </div>
        </div>
        <div className="rounded-xl border border-line px-4">
          <SettingRow label="Bật quy tắc" description="Tắt để tạm ngưng mà không cần xóa.">
            <Toggle checked={enabled} onChange={setEnabled} label="Bật quy tắc" />
          </SettingRow>
        </div>
      </div>
    </Modal>
  )
}
