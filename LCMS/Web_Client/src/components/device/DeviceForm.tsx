import { useState } from 'react'
import { deviceApi } from '../../services/api/deviceApi'
import type { Device, Room } from '../../types'
import { errorMessage } from '../../utils/errors'
import { Button } from '../common/Button'
import { Field, Select, TextInput } from '../common/Field'
import { Modal } from '../common/Modal'
import { Icon } from '../common/Icon'

/** Thêm / sửa thiết bị. Sau khi thêm, hiển thị credential của Agent MỘT LẦN. */
export function DeviceForm({ device, rooms, onClose, onSaved }: { device?: Device | null; rooms: Room[]; onClose: () => void; onSaved: () => void }) {
  const editing = !!device
  const [code, setCode] = useState(device?.deviceCode ?? '')
  const [hostname, setHostname] = useState(device?.hostname ?? '')
  const [roomId, setRoomId] = useState<string>(device?.roomId ? String(device.roomId) : '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [created, setCreated] = useState<Device | null>(null)

  async function submit() {
    setBusy(true)
    setError(null)
    try {
      if (editing && device) {
        await deviceApi.update(device.id, { hostname, roomId: roomId ? Number(roomId) : null })
        onSaved()
        onClose()
      } else {
        const d = await deviceApi.create({ deviceCode: code, hostname: hostname || undefined, roomId: roomId ? Number(roomId) : null })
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
      <Modal title="Đã thêm thiết bị" onClose={onClose} footer={<Button variant="primary" onClick={onClose}>Đã lưu lại, đóng</Button>}>
        <p className="mb-3 text-sm text-muted">Cấu hình Agent trên máy <b className="text-ink">{created.deviceCode}</b> bằng thông tin dưới đây. Secret chỉ hiển thị <b>một lần duy nhất</b>.</p>
        <pre className="num overflow-x-auto rounded-lg border border-line bg-surface2 p-3 text-xs leading-6">{`device-code: ${created.deviceCode}
agent-id:    ${created.agentId}
secret:      ${created.agentSecret}`}</pre>
        <Button className="mt-3" icon="copy" size="sm" onClick={() => navigator.clipboard?.writeText(`LCMS_AGENT_DEVICE_CODE=${created.deviceCode}\nLCMS_AGENT_AGENT_ID=${created.agentId}\nLCMS_AGENT_SECRET=${created.agentSecret}`)}>
          Sao chép dạng biến môi trường
        </Button>
        <p className="mt-3 flex items-start gap-2 text-xs text-warn"><Icon name="info" size={14} />Nếu mất secret, hãy dùng "Cấp lại credential" ở trang Agent.</p>
      </Modal>
    )
  }

  return (
    <Modal
      title={editing ? `Sửa thiết bị ${device!.deviceCode}` : 'Thêm thiết bị'}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Hủy</Button>
          <Button variant="primary" loading={busy} onClick={submit} disabled={!editing && code.trim().length < 2}>{editing ? 'Lưu' : 'Thêm thiết bị'}</Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <div className="rounded-lg border border-crit/40 bg-crit/10 px-3 py-2 text-sm text-crit">{error}</div>}
        <Field label="Mã thiết bị (Device ID)" hint="Ví dụ PC-06. Không thể đổi sau khi tạo.">
          <TextInput value={code} onChange={(e) => setCode(e.target.value)} disabled={editing} placeholder="PC-06" autoFocus={!editing} />
        </Field>
        <Field label="Hostname">
          <TextInput value={hostname} onChange={(e) => setHostname(e.target.value)} placeholder="Tên máy" />
        </Field>
        <Field label="Phòng">
          <Select value={roomId} onChange={(e) => setRoomId(e.target.value)}>
            <option value="">— Chưa gán —</option>
            {rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </Select>
        </Field>
      </div>
    </Modal>
  )
}
