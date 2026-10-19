import { useState } from 'react'
import { cx } from '../../utils/cx'
import { Button } from '../common/Button'
import { Callout } from '../common/Callout'
import { Icon } from '../common/Icon'

interface Cred {
  deviceCode: string
  agentId?: string | null
  agentSecret?: string | null
}

function CopyRow({ label, value }: { label: string; value: string }) {
  const [done, setDone] = useState(false)
  const copy = () => {
    void navigator.clipboard?.writeText(value)
    setDone(true)
    window.setTimeout(() => setDone(false), 1500)
  }
  return (
    <div className="flex items-center gap-3 px-4 py-2.5">
      <span className="w-24 shrink-0 text-xs font-medium text-muted">{label}</span>
      <code className="num min-w-0 flex-1 truncate text-sm" title={value}>{value}</code>
      <button type="button" onClick={copy} className={cx('inline-flex h-7 shrink-0 items-center gap-1 rounded-lg px-2 text-xs font-semibold transition', done ? 'bg-ok/[0.12] text-ok' : 'text-muted hover:bg-surface3 hover:text-ink')} aria-label={`Sao chép ${label}`}>
        <Icon name={done ? 'check' : 'copy'} size={13} /> {done ? 'Đã chép' : 'Chép'}
      </button>
    </div>
  )
}

/** Hiển thị credential của Agent (chỉ xuất hiện một lần) kèm nút sao chép. */
export function CredentialBlock({ cred }: { cred: Cred }) {
  const env = `LCMS_AGENT_DEVICE_CODE=${cred.deviceCode}\nLCMS_AGENT_AGENT_ID=${cred.agentId ?? ''}\nLCMS_AGENT_SECRET=${cred.agentSecret ?? ''}`
  return (
    <div className="space-y-4">
      <Callout tone="warn" title="Secret chỉ hiển thị một lần" compact>
        Hãy lưu lại ngay. Nếu mất, dùng “Cấp lại credential” ở trang Agent để tạo secret mới.
      </Callout>
      <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface2/60">
        <CopyRow label="Mã thiết bị" value={cred.deviceCode} />
        <CopyRow label="Agent ID" value={cred.agentId ?? '—'} />
        <CopyRow label="Secret" value={cred.agentSecret ?? '—'} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted">Đặt các giá trị trên vào cấu hình Agent của máy <b className="num text-ink">{cred.deviceCode}</b>.</p>
        <Button size="sm" icon="copy" onClick={() => void navigator.clipboard?.writeText(env)}>Sao chép dạng biến môi trường</Button>
      </div>
    </div>
  )
}
