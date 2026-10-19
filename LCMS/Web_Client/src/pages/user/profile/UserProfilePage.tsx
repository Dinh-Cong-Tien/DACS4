import { useEffect, useRef, useState } from 'react'
import { Avatar } from '../../../components/common/Avatar'
import { Badge } from '../../../components/common/Badge'
import { Button } from '../../../components/common/Button'
import { Card } from '../../../components/common/Card'
import { DL, DLRow } from '../../../components/common/DescriptionList'
import { Field, TextInput } from '../../../components/common/Field'
import { Icon } from '../../../components/common/Icon'
import { PageHeader } from '../../../components/common/PageHeader'
import { ROLE_LABEL, ROLE_TONE } from '../../../constants'
import { useAuth } from '../../../hooks/useAuth'
import { useToast } from '../../../hooks/useToast'
import { userApi } from '../../../services/api/userApi'
import { errorMessage } from '../../../utils/errors'
import { formatDateTime, timeAgo } from '../../../utils/format'
import { ProfileTabs } from './ProfileTabs'

const ROLE_DESC: Record<string, string> = {
  ADMIN: 'Toàn quyền quản trị, điều khiển và cấu hình hệ thống.',
  TEACHER: 'Giám sát, khóa máy và broadcast trong phòng được phân công.',
  STUDENT: 'Nhận bài giảng, thông báo và theo dõi máy của mình.',
  USER: 'Chỉ xem thiết bị và màn hình được cấp quyền.',
}

/** Thu nhỏ ảnh về 128×128 (JPEG) trước khi lưu để nhẹ database. */
function resizeToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    const url = URL.createObjectURL(file)
    img.onload = () => {
      const size = 128
      const c = document.createElement('canvas')
      c.width = size
      c.height = size
      const ctx = c.getContext('2d')
      if (!ctx) return reject(new Error('Trình duyệt không hỗ trợ canvas'))
      const s = Math.min(img.width, img.height)
      ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size)
      URL.revokeObjectURL(url)
      resolve(c.toDataURL('image/jpeg', 0.85))
    }
    img.onerror = () => reject(new Error('Không đọc được ảnh'))
    img.src = url
  })
}

export function UserProfilePage() {
  const { user, setUser } = useAuth()
  const toast = useToast()
  const [fullName, setFullName] = useState(user?.fullName ?? '')
  const [email, setEmail] = useState(user?.email ?? '')
  const [avatar, setAvatar] = useState<string | null>(user?.avatarUrl ?? null)
  const [busy, setBusy] = useState(false)
  const [drag, setDrag] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (user) {
      setFullName(user.fullName)
      setEmail(user.email)
      setAvatar(user.avatarUrl ?? null)
    }
  }, [user])
  if (!user) return null
  const dirty = fullName !== user.fullName || email !== user.email || (avatar ?? null) !== (user.avatarUrl ?? null)
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())

  async function save() {
    setBusy(true)
    try {
      setUser(await userApi.updateProfile({ fullName: fullName.trim(), email: email.trim(), avatarUrl: avatar ?? '' }))
      toast.success('Đã cập nhật hồ sơ')
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  async function pick(file?: File) {
    if (!file) return
    if (!file.type.startsWith('image/')) return toast.error('Vui lòng chọn file ảnh')
    try {
      setAvatar(await resizeToDataUrl(file))
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  return (
    <>
      <PageHeader eyebrow="Tài khoản" title="Hồ sơ cá nhân" subtitle="Thông tin hiển thị trong nhật ký, phiên làm việc và thông báo của hệ thống" />
      <ProfileTabs />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4">
          <Card>
            <div
              className={`flex flex-col items-center gap-4 rounded-xl border border-dashed p-4 text-center transition ${drag ? 'border-accent bg-accent/[0.06]' : 'border-transparent'}`}
              onDragOver={(e) => { e.preventDefault(); setDrag(true) }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => { e.preventDefault(); setDrag(false); void pick(e.dataTransfer.files?.[0]) }}
            >
              <Avatar name={fullName} url={avatar} size={112} ring />
              <div>
                <div className="text-base font-semibold">{fullName || user.username}</div>
                <div className="num text-xs text-muted">@{user.username}</div>
              </div>
              <Badge tone={ROLE_TONE[user.role] ?? 'muted'}>{ROLE_LABEL[user.role] ?? user.role}</Badge>
              <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => void pick(e.target.files?.[0])} />
              <div className="flex gap-2">
                <Button size="sm" icon="camera" onClick={() => fileRef.current?.click()}>Chọn ảnh</Button>
                {avatar && <Button size="sm" variant="ghost" icon="trash" onClick={() => setAvatar(null)}>Xóa</Button>}
              </div>
              <p className="text-2xs text-muted">Kéo thả ảnh vào đây · tự thu nhỏ về 128×128</p>
            </div>
          </Card>
          <Card title="Vai trò & quyền" icon="shield">
            <p className="text-sm text-muted">{ROLE_DESC[user.role] ?? ''}</p>
            <DL className="mt-3">
              <DLRow label="Trạng thái" mono={false}><Badge tone={user.status === 'ACTIVE' ? 'ok' : 'muted'} dot size="sm">{user.status === 'ACTIVE' ? 'Hoạt động' : 'Vô hiệu hóa'}</Badge></DLRow>
              <DLRow label="Đăng nhập gần nhất">{user.lastLogin ? timeAgo(user.lastLogin) : '—'}</DLRow>
              <DLRow label="Ngày tạo">{formatDateTime(user.createdAt)}</DLRow>
            </DL>
          </Card>
        </div>
        <Card title="Thông tin tài khoản" icon="user" className="lg:col-span-2" footer={
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-muted">{dirty ? 'Có thay đổi chưa lưu' : 'Mọi thay đổi đã được lưu'}</span>
            <Button variant="primary" icon="check" loading={busy} onClick={save} disabled={!dirty || !fullName.trim() || !emailOk}>Lưu thay đổi</Button>
          </div>
        }>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Họ và tên" required><TextInput value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Nguyễn Văn A" /></Field>
            <Field label="Email" required error={email && !emailOk ? 'Email không hợp lệ' : null}><TextInput type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="ten@truong.edu.vn" /></Field>
            <Field label="Tên đăng nhập" hint="Không thể thay đổi."><TextInput className="num" value={user.username} disabled /></Field>
            <Field label="Vai trò" hint="Do quản trị viên cấp."><TextInput value={ROLE_LABEL[user.role] ?? user.role} disabled /></Field>
          </div>
          <div className="mt-5 flex items-start gap-3 rounded-xl border border-line bg-surface2/60 p-4 text-xs text-muted">
            <Icon name="key" size={16} className="shrink-0 text-accent" />
            <span>Muốn đổi mật khẩu? Vào tab <b className="text-ink">Đổi mật khẩu</b>. Mọi thay đổi hồ sơ đều được ghi vào nhật ký hoạt động.</span>
          </div>
        </Card>
      </div>
    </>
  )
}
