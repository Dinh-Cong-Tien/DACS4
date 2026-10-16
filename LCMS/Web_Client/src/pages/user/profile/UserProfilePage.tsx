import { useEffect, useRef, useState } from 'react'
import { Avatar } from '../../../components/common/Avatar'
import { Badge } from '../../../components/common/Badge'
import { Button } from '../../../components/common/Button'
import { Card } from '../../../components/common/Card'
import { Field, TextInput } from '../../../components/common/Field'
import { PageHeader } from '../../../components/common/PageHeader'
import { useAuth } from '../../../hooks/useAuth'
import { useToast } from '../../../hooks/useToast'
import { userApi } from '../../../services/api/userApi'
import { errorMessage } from '../../../utils/errors'
import { formatDateTime } from '../../../utils/format'
import { ProfileTabs } from './ProfileTabs'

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
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (user) {
      setFullName(user.fullName)
      setEmail(user.email)
      setAvatar(user.avatarUrl ?? null)
    }
  }, [user])
  if (!user) return null

  async function save() {
    setBusy(true)
    try {
      setUser(await userApi.updateProfile({ fullName, email, avatarUrl: avatar ?? '' }))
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
      <PageHeader title="Hồ sơ cá nhân" />
      <ProfileTabs />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Ảnh đại diện">
          <div className="flex flex-col items-center gap-4">
            <Avatar name={fullName} url={avatar} size={96} />
            <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => void pick(e.target.files?.[0])} />
            <div className="flex gap-2">
              <Button size="sm" icon="camera" onClick={() => fileRef.current?.click()}>Chọn ảnh</Button>
              {avatar && <Button size="sm" variant="ghost" onClick={() => setAvatar(null)}>Xóa ảnh</Button>}
            </div>
            <Badge tone={user.role === 'ADMIN' ? 'accent' : 'info'}>{user.role === 'ADMIN' ? 'Quản trị viên' : 'Người dùng'}</Badge>
          </div>
        </Card>
        <Card title="Thông tin tài khoản" className="lg:col-span-2">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Họ tên"><TextInput value={fullName} onChange={(e) => setFullName(e.target.value)} /></Field>
            <Field label="Email"><TextInput type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
            <Field label="Tên đăng nhập"><TextInput value={user.username} disabled /></Field>
            <Field label="Vai trò"><TextInput value={user.role} disabled /></Field>
            <Field label="Đăng nhập gần nhất"><TextInput value={formatDateTime(user.lastLogin)} disabled /></Field>
            <Field label="Ngày tạo"><TextInput value={formatDateTime(user.createdAt)} disabled /></Field>
          </div>
          <div className="mt-5 flex justify-end"><Button variant="primary" loading={busy} onClick={save} disabled={!fullName.trim() || !email.trim()}>Lưu thay đổi</Button></div>
        </Card>
      </div>
    </>
  )
}
