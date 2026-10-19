import { useState } from 'react'
import { deviceApi } from '../../services/api/deviceApi'
import type { Device, Room } from '../../types'
import { errorMessage } from '../../utils/errors'
import { Button } from '../common/Button'
import { Callout } from '../common/Callout'
import { Field, Select, TextInput } from '../common/Field'
import { Modal } from '../common/Modal'
import { CredentialBlock } from './CredentialBlock'

/** Thêm / sửa thiết bị. Sau khi thêm, hiển thị credential của Agent MỘT LẦN. */
export function DeviceForm({ device, rooms, onClose, onSaved }: { device?: Device | null; rooms: Room[]; onClose: () => void; onSaved: () => void }) {
  const editing = !!device
  const [code, setCode] = useState(device?.deviceCode ?? '')
  const [hostname, setHostname] = useState(device?.hostname ?? '')
  const [roomId, setRoomId] = useState<string>(device?.roomId ? String(device.roomId) : '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [created, setCreated] = useState<Device | null>(null)
  const codeOk = /^[A-Za-z0-9_-]{2,32}$/.test(code.trim())

  async function submit() {
    setBusy(true)
    setError(null)
    try {
      if (editing && device) {
        await deviceApi.update(device.id, { hostname, roomId: roomId ? Number(roomId) : null })
        onSaved()
        onClose()
      } else {
        const d = await deviceApi.create({ deviceCode: code.trim(), hostname: hostname || undefined, roomId: roomId ? Number(roomId) : null })
        setCreated(d)
        onSaved()
      }
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  if (created) {
    return (
      <Modal title="Đã thêm thiết bị" description={`Cấu hình Agent trên máy ${created.deviceCode} bằng thông tin dưới đây.`} icon="shieldCheck" onClose={onClose} footer={<Button variant="primary" icon="check" onClick={onClose}>Đã lưu lại, đóng</Button>}>
        <CredentialBlock cred={created} />
      </Modal>
    )
  }

  return (
    <Modal
      title={editing ? `Sửa thiết bị ${device!.deviceCode}` : 'Thêm thiết bị'}
      description={editing ? 'Thay đổi hostname hoặc phòng của thiết bị.' : 'Hệ thống sẽ tạo credential để Agent trên máy này kết nối.'}
      icon="monitor"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Hủy</Button>
          <Button variant="primary" icon={editing ? 'check' : 'plus'} loading={busy} onClick={submit} disabled={!editing && !codeOk}>{editing ? 'Lưu thay đổi' : 'Thêm thiết bị'}</Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <Callout tone="crit" compact>{error}</Callout>}
        <Field label="Mã thiết bị (Device ID)" required hint="Ví dụ PC-06. Chữ, số, gạch nối; không thể đổi sau khi tạo." error={code && !codeOk && !editing ? 'Mã chỉ gồm chữ, số, “-” hoặc “_” (2–32 ký tự)' : null}>
          <TextInput className="num" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} disabled={editing} placeholder="PC-06" autoFocus={!editing} />
        </Field>
        <Field label="Hostname" hint="Agent sẽ tự cập nhật nếu để trống.">
          <TextInput value={hostname} onChange={(e) => setHostname(e.target.value)} placeholder="Tên máy" autoFocus={editing} />
        </Field>
        <Field label="Phòng">
          <Select value={roomId} onChange={(e) => setRoomId(e.target.value)}>
            <option value="">— Chưa gán phòng —</option>
            {rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </Select>
        </Field>
      </div>
    </Modal>
  )
}
