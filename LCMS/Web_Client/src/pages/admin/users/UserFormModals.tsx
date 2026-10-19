import { useState } from 'react'
import { Badge } from '../../../components/common/Badge'
import { Button } from '../../../components/common/Button'
import { Field, Select, TextInput, Toggle } from '../../../components/common/Field'
import { Modal } from '../../../components/common/Modal'
import { PageLoader } from '../../../components/common/Spinner'
import { useApi } from '../../../hooks/useApi'
import { deviceApi } from '../../../services/api/deviceApi'
import { roomApi } from '../../../services/api/roomApi'
import { userApi } from '../../../services/api/userApi'
import type { Role, User } from '../../../types'
import { errorMessage } from '../../../utils/errors'

export function UserFormModal({ user, onClose, onSaved }: { user: User | null; onClose: () => void; onSaved: () => void }) {
  const editing = !!user
  const [username, setUsername] = useState(user?.username ?? '')
  const [email, setEmail] = useState(user?.email ?? '')
  const [fullName, setFullName] = useState(user?.fullName ?? '')
  const [role, setRole] = useState<Role>(user?.role ?? 'USER')
  const [status, setStatus] = useState<'ACTIVE' | 'DISABLED'>(user?.status ?? 'ACTIVE')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    setBusy(true)
    setError(null)
    try {
      if (user) await userApi.update(user.id, { email, fullName, role, status })
      else await userApi.create({ username, email, fullName, role, password })
      onSaved()
      onClose()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={editing ? `Sửa người dùng ${user!.username}` : 'Thêm người dùng'} onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>Hủy</Button><Button variant="primary" loading={busy} onClick={submit} disabled={!email || !fullName || (!editing && (!username || password.length < 8))}>Lưu</Button></>}>
      <div className="space-y-4">
        {error && <div className="rounded-lg border border-crit/40 bg-crit/10 px-3 py-2 text-sm text-crit">{error}</div>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Tên đăng nhập"><TextInput value={username} onChange={(e) => setUsername(e.target.value)} disabled={editing} autoFocus={!editing} /></Field>
          <Field label="Họ tên"><TextInput value={fullName} onChange={(e) => setFullName(e.target.value)} /></Field>
        </div>
        <Field label="Email"><TextInput type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        {!editing && <Field label="Mật khẩu ban đầu" hint="Tối thiểu 8 ký tự, gồm cả chữ và số."><TextInput type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" /></Field>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Vai trò"><Select value={role} onChange={(e) => setRole(e.target.value as Role)}><option value="USER">USER — chỉ xem</option><option value="TEACHER">TEACHER — giảng viên phòng máy</option><option value="STUDENT">STUDENT — sinh viên</option><option value="ADMIN">ADMIN — toàn quyền</option></Select></Field>
          {editing && <Field label="Trạng thái"><Select value={status} onChange={(e) => setStatus(e.target.value as 'ACTIVE' | 'DISABLED')}><option value="ACTIVE">Hoạt động</option><option value="DISABLED">Vô hiệu hóa</option></Select></Field>}
        </div>
      </div>
    </Modal>
  )
}

export function ResetPasswordModal({ user, onClose }: { user: User; onClose: () => void }) {
  const [pw, setPw] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  async function submit() {
    setBusy(true)
    setError(null)
    try {
      await userApi.resetPassword(user.id, pw)
      setDone(true)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title={`Đặt lại mật khẩu — ${user.username}`} onClose={onClose} size="sm"
      footer={done ? <Button variant="primary" onClick={onClose}>Đóng</Button> : <><Button variant="ghost" onClick={onClose}>Hủy</Button><Button variant="primary" loading={busy} disabled={pw.length < 8} onClick={submit}>Đặt lại</Button></>}>
      {done ? <p className="text-sm text-ok">Đã đặt lại mật khẩu. Mọi phiên đăng nhập của người dùng này đã bị đăng xuất.</p> : (
        <div className="space-y-3">
          {error && <div className="rounded-lg border border-crit/40 bg-crit/10 px-3 py-2 text-sm text-crit">{error}</div>}
          <Field label="Mật khẩu mới" hint="Tối thiểu 8 ký tự, gồm cả chữ và số."><TextInput type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" autoFocus /></Field>
        </div>
      )}
    </Modal>
  )
}

interface Grant { canViewScreen: boolean }

/** Cấp quyền xem cho USER theo phòng hoặc từng thiết bị; tách riêng quyền xem màn hình. */
export function PermissionsModal({ user, onClose, onSaved }: { user: User; onClose: () => void; onSaved: () => void }) {
  const rooms = useApi(() => roomApi.list(), [])
  const devices = useApi(() => deviceApi.list(), [])
  const perms = useApi(() => userApi.permissions(user.id), [user.id])
  const [roomG, setRoomG] = useState<Record<number, Grant> | null>(null)
  const [devG, setDevG] = useState<Record<number, Grant> | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!rooms.data || !devices.data || !perms.data) return <Modal title="Phân quyền" onClose={onClose}><PageLoader /></Modal>

  const rg: Record<number, Grant> = roomG ?? Object.fromEntries(perms.data.filter((p) => p.roomId).map((p) => [p.roomId!, { canViewScreen: p.canViewScreen }]))
  const dg: Record<number, Grant> = devG ?? Object.fromEntries(perms.data.filter((p) => p.deviceId).map((p) => [p.deviceId!, { canViewScreen: p.canViewScreen }]))

  const toggle = (g: Record<number, Grant>, set: (v: Record<number, Grant>) => void, id: number) => {
    const n = { ...g }
    if (n[id]) delete n[id]
    else n[id] = { canViewScreen: false }
    set(n)
  }
  const screen = (g: Record<number, Grant>, set: (v: Record<number, Grant>) => void, id: number, v: boolean) => set({ ...g, [id]: { canViewScreen: v } })

  async function save() {
    setBusy(true)
    setError(null)
    try {
      const grants = [
        ...Object.entries(rg).map(([id, g]) => ({ roomId: Number(id), canViewScreen: g.canViewScreen })),
        ...Object.entries(dg).map(([id, g]) => ({ deviceId: Number(id), canViewScreen: g.canViewScreen })),
      ]
      await userApi.setPermissions(user.id, grants)
      onSaved()
      onClose()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const row = (key: string, label: string, sub: string, checked: boolean, screenOn: boolean, onToggle: () => void, onScreen: (v: boolean) => void) => (
    <li key={key} className="flex items-center justify-between gap-3 px-4 py-2.5">
      <label className="flex min-w-0 flex-1 items-center gap-3 text-sm">
        <input type="checkbox" checked={checked} onChange={onToggle} />
        <span className="min-w-0"><span className="block truncate font-medium">{label}</span><span className="block truncate text-xs text-muted">{sub}</span></span>
      </label>
      <span className="flex items-center gap-2 text-xs text-muted">Xem màn hình <Toggle checked={screenOn} disabled={!checked} onChange={onScreen} label={`Xem màn hình ${label}`} /></span>
    </li>
  )

  return (
    <Modal title={`Phân quyền xem — ${user.username}`} size="lg" onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>Hủy</Button><Button variant="primary" loading={busy} onClick={save}>Lưu quyền</Button></>}>
      {error && <div className="mb-3 rounded-lg border border-crit/40 bg-crit/10 px-3 py-2 text-sm text-crit">{error}</div>}
      {user.role === 'ADMIN' ? <p className="text-sm text-muted">ADMIN luôn có toàn quyền — không cần cấp quyền.</p> : (
        <div className="space-y-5">
          <p className="text-xs text-muted">USER chỉ thấy thiết bị được cấp. "Xem màn hình" là quyền riêng — tắt thì USER chỉ xem thông số, không xem được màn hình.</p>
          <section>
            <h3 className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted">Theo phòng <Badge tone="info">áp dụng cho mọi máy trong phòng</Badge></h3>
            <ul className="divide-y divide-line rounded-lg border border-line">
              {rooms.data.map((r) => row(`r${r.id}`, r.name, `${r.deviceCount ?? 0} thiết bị`, !!rg[r.id], !!rg[r.id]?.canViewScreen, () => toggle(rg, setRoomG, r.id), (v) => screen(rg, setRoomG, r.id, v)))}
              {rooms.data.length === 0 && <li className="px-4 py-3 text-sm text-muted">Chưa có phòng.</li>}
            </ul>
          </section>
          <section>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">Theo thiết bị</h3>
            <ul className="max-h-64 divide-y divide-line overflow-y-auto rounded-lg border border-line">
              {devices.data.map((d) => row(`d${d.id}`, d.deviceCode, d.roomName || 'Chưa gán phòng', !!dg[d.id], !!dg[d.id]?.canViewScreen, () => toggle(dg, setDevG, d.id), (v) => screen(dg, setDevG, d.id, v)))}
            </ul>
          </section>
        </div>
      )}
    </Modal>
  )
}
