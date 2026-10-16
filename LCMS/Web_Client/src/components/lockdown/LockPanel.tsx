import { useState } from 'react'
import { commandApi } from '../../services/api/commandApi'
import { useToast } from '../../hooks/useToast'
import type { CommandGroup, ScopeSpec } from '../../types'
import { errorMessage } from '../../utils/errors'
import { Button } from '../common/Button'
import { ConfirmDialog } from '../common/ConfirmDialog'
import { TextInput } from '../common/Field'
import { CommandResult } from './CommandResult'

/** Khóa / mở khóa theo phạm vi (một máy, một phòng, tất cả, hoặc danh sách chọn). Chỉ ADMIN. */
export function LockPanel({ spec, label, showMessage = true, onDone, size = 'md' }: {
  spec: ScopeSpec
  label: string
  showMessage?: boolean
  onDone?: () => void
  size?: 'sm' | 'md'
}) {
  const toast = useToast()
  const [message, setMessage] = useState('')
  const [confirm, setConfirm] = useState<'lock' | 'unlock' | null>(null)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<CommandGroup | null>(null)

  async function run(kind: 'lock' | 'unlock') {
    setBusy(true)
    try {
      const g = kind === 'lock' ? await commandApi.lock(spec, message || undefined) : await commandApi.unlock(spec)
      setResult(g)
      onDone?.()
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
      setConfirm(null)
    }
  }

  return (
    <div className="space-y-3">
      {showMessage && <TextInput value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Thông báo hiển thị trên màn hình khóa (không bắt buộc)" maxLength={200} />}
      <div className="flex flex-wrap gap-2">
        <Button variant="warn" size={size} icon="lock" onClick={() => setConfirm('lock')}>Khóa {label}</Button>
        <Button variant="secondary" size={size} icon="unlock" onClick={() => setConfirm('unlock')}>Mở khóa {label}</Button>
      </div>
      {result && <CommandResult group={result} />}
      {confirm && (
        <ConfirmDialog
          title={confirm === 'lock' ? `Khóa ${label}?` : `Mở khóa ${label}?`}
          message={confirm === 'lock' ? 'Người dùng tại máy sẽ không thể thao tác cho tới khi bạn mở khóa (hoặc cơ chế fail-safe của Agent kích hoạt).' : 'Máy sẽ trở lại trạng thái sử dụng bình thường.'}
          confirmLabel={confirm === 'lock' ? 'Khóa' : 'Mở khóa'}
          danger={confirm === 'lock'}
          loading={busy}
          onConfirm={() => void run(confirm)}
          onCancel={() => setConfirm(null)}
        />
      )}
    </div>
  )
}
