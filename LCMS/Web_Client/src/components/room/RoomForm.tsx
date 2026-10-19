import { useState } from 'react'
import { roomApi } from '../../services/api/roomApi'
import type { Room } from '../../types'
import { errorMessage } from '../../utils/errors'
import { Button } from '../common/Button'
import { Callout } from '../common/Callout'
import { Field, TextArea, TextInput } from '../common/Field'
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
      if (room) await roomApi.update(room.id, { name: name.trim(), description: description.trim() })
      else await roomApi.create({ name: name.trim(), description: description.trim() })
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
      title={room ? `Sửa phòng ${room.name}` : 'Thêm phòng'}
      description="Phòng dùng để gom thiết bị, thao tác hàng loạt và phân quyền."
      icon="rooms"
      onClose={onClose}
      size="sm"
      footer={<><Button variant="ghost" onClick={onClose}>Hủy</Button><Button variant="primary" icon={room ? 'check' : 'plus'} loading={busy} disabled={!name.trim()} onClick={submit}>{room ? 'Lưu thay đổi' : 'Tạo phòng'}</Button></>}
    >
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void submit() }}>
        {error && <Callout tone="crit" compact>{error}</Callout>}
        <Field label="Tên phòng" required><TextInput value={name} onChange={(e) => setName(e.target.value)} autoFocus placeholder="Phòng máy C" /></Field>
        <Field label="Mô tả" hint="Vị trí, mục đích sử dụng, số máy…"><TextArea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Phòng máy tầng 3, dùng cho thực hành lập trình" rows={3} /></Field>
      </form>
    </Modal>
  )
}
