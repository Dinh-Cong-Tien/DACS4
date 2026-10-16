import { useState } from 'react'
import { roomApi } from '../../services/api/roomApi'
import type { Room } from '../../types'
import { errorMessage } from '../../utils/errors'
import { Button } from '../common/Button'
import { Field, TextInput } from '../common/Field'
import { Modal } from '../common/Modal'

export function RoomForm({ room, onClose, onSaved }: { room?: Room | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(room?.name ?? '')
  const [description, setDescription] = useState(room?.description ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    setBusy(true)
    setError(null)
    try {
      if (room) await roomApi.update(room.id, { name, description })
      else await roomApi.create({ name, description })
      onSaved()
      onClose()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={room ? 'Sửa phòng' : 'Thêm phòng'} onClose={onClose} size="sm"
      footer={<><Button variant="ghost" onClick={onClose}>Hủy</Button><Button variant="primary" loading={busy} disabled={!name.trim()} onClick={submit}>Lưu</Button></>}>
      <div className="space-y-4">
        {error && <div className="rounded-lg border border-crit/40 bg-crit/10 px-3 py-2 text-sm text-crit">{error}</div>}
        <Field label="Tên phòng"><TextInput value={name} onChange={(e) => setName(e.target.value)} autoFocus placeholder="Room C" /></Field>
        <Field label="Mô tả"><TextInput value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Phòng máy tầng 3" /></Field>
      </div>
    </Modal>
  )
}
