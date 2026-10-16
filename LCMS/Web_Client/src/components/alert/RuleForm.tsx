import { useState } from 'react'
import { METRIC_LABEL, SEVERITY_LABEL } from '../../constants'
import { alertApi } from '../../services/api/alertApi'
import type { AlertRule, Severity } from '../../types'
import { errorMessage } from '../../utils/errors'
import { Button } from '../common/Button'
import { Field, Select, TextInput, Toggle } from '../common/Field'
import { Modal } from '../common/Modal'

export function RuleForm({ rule, onClose, onSaved }: { rule?: AlertRule | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(rule?.name ?? '')
  const [metric, setMetric] = useState<AlertRule['metric']>(rule?.metric ?? 'CPU')
  const [operator, setOperator] = useState<AlertRule['operator']>(rule?.operator ?? '>')
  const [threshold, setThreshold] = useState(String(rule?.threshold ?? 90))
  const [severity, setSeverity] = useState<Severity>(rule?.severity ?? 'HIGH')
  const [enabled, setEnabled] = useState(rule?.enabled ?? true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    setBusy(true)
    setError(null)
    const body = { name, metric, operator, threshold: Number(threshold), severity, enabled }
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
    <Modal title={rule ? 'Sửa quy tắc cảnh báo' : 'Thêm quy tắc cảnh báo'} onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>Hủy</Button><Button variant="primary" loading={busy} disabled={!name.trim()} onClick={submit}>Lưu</Button></>}>
      <div className="space-y-4">
        {error && <div className="rounded-lg border border-crit/40 bg-crit/10 px-3 py-2 text-sm text-crit">{error}</div>}
        <Field label="Tên quy tắc"><TextInput value={name} onChange={(e) => setName(e.target.value)} placeholder="CPU vượt 90%" autoFocus /></Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Chỉ số">
            <Select value={metric} onChange={(e) => setMetric(e.target.value as AlertRule['metric'])}>
              {Object.entries(METRIC_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
          <Field label="Điều kiện">
            <Select value={operator} onChange={(e) => setOperator(e.target.value as AlertRule['operator'])} disabled={metric === 'AGENT_OFFLINE'}>
              {['>', '>=', '<', '<='].map((o) => <option key={o}>{o}</option>)}
            </Select>
          </Field>
          <Field label="Ngưỡng (%)">
            <TextInput type="number" min={0} max={100} value={metric === 'AGENT_OFFLINE' ? '0' : threshold} onChange={(e) => setThreshold(e.target.value)} disabled={metric === 'AGENT_OFFLINE'} />
          </Field>
        </div>
        <Field label="Mức độ">
          <Select value={severity} onChange={(e) => setSeverity(e.target.value as Severity)}>
            {(Object.keys(SEVERITY_LABEL) as Severity[]).map((s) => <option key={s} value={s}>{SEVERITY_LABEL[s]}</option>)}
          </Select>
        </Field>
        <div className="flex items-center justify-between rounded-lg border border-line px-3 py-2.5">
          <span className="text-sm">Bật quy tắc</span>
          <Toggle checked={enabled} onChange={setEnabled} label="Bật quy tắc" />
        </div>
      </div>
    </Modal>
  )
}
