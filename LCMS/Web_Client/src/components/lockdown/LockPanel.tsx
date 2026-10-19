import { useState } from 'react'
import { commandApi } from '../../services/api/commandApi'
import { useToast } from '../../hooks/useToast'
import type { CommandGroup, ScopeSpec } from '../../types'
import { errorMessage } from '../../utils/errors'
import { cx } from '../../utils/cx'
import { Button } from '../common/Button'
import { ConfirmDialog } from '../common/ConfirmDialog'
import { Field, TextInput } from '../common/Field'
import { Icon } from '../common/Icon'
import { CommandResult } from './CommandResult'

/** Khóa / mở khóa theo phạm vi (một máy, một phòng, tất cả, hoặc danh sách chọn). Chỉ ADMIN. */
export function LockPanel({ spec, label, showMessage = true, onDone, size = 'md', compact }: {
  spec: ScopeSpec
  label: string
  showMessage?: boolean
  onDone?: () => void
  size?: 'sm' | 'md'
  compact?: boolean
}) {
  const toast = useToast()
  const [message, setMessage] = useState('')
  const [confirm, setConfirm] = useState<'lock' | 'unlock' | null>(null)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<CommandGroup | null>(null)

  async function run(kind: 'lock' | 'unlock') {
    setBusy(true)
    try {
      const g = kind === 'lock' ? await commandApi.lock(spec, message.trim() || undefined) : await commandApi.unlock(spec)
      setResult(g)
      toast.success(kind === 'lock' ? `Đã gửi lệnh khóa ${label}` : `Đã gửi lệnh mở khóa ${label}`)
      onDone?.()
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
      setConfirm(null)
    }
  }

  const count = spec.scope === 'SELECTED' ? spec.deviceIds?.length : undefined
  return (
    <div className={cx('space-y-3', compact && 'space-y-2')}>
      {showMessage && (
        <Field label={compact ? undefined : 'Thông báo trên màn hình khóa'} hint={compact ? undefined : 'Không bắt buộc. Tối đa 200 ký tự.'}>
          <div className="relative">
            <TextInput value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Ví dụ: Hết giờ thực hành, vui lòng lưu bài." maxLength={200} className="pr-14" />
            <span className="num pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-2xs text-muted">{message.length}/200</span>
          </div>
        </Field>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="warn" size={size} icon="lock" onClick={() => setConfirm('lock')}>Khóa {label}</Button>
        <Button variant="secondary" size={size} icon="unlock" onClick={() => setConfirm('unlock')}>Mở khóa {label}</Button>
        {count != null && <span className="ml-auto flex items-center gap-1.5 text-xs text-muted"><Icon name="monitor" size={13} /> {count} máy</span>}
      </div>
      {result && <CommandResult group={result} />}
      {confirm && (
        <ConfirmDialog
          title={confirm === 'lock' ? `Khóa ${label}?` : `Mở khóa ${label}?`}
          icon={confirm === 'lock' ? 'lock' : 'unlock'}
          message={confirm === 'lock'
            ? <>Người dùng tại máy sẽ không thể thao tác cho tới khi bạn mở khóa, hoặc cơ chế fail-safe của Agent kích hoạt.{message.trim() && <><br /><span className="mt-2 block rounded-lg border border-line bg-surface2 px-3 py-2 text-xs text-ink">“{message.trim()}”</span></>}</>
            : 'Máy sẽ trở lại trạng thái sử dụng bình thường.'}
          confirmLabel={confirm === 'lock' ? 'Khóa ngay' : 'Mở khóa'}
          warn={confirm === 'lock'}
          loading={busy}
          onConfirm={() => void run(confirm)}
          onCancel={() => setConfirm(null)}
        />
      )}
    </div>
  )
}
