import { useState } from 'react'
import { Avatar } from '../../../components/common/Avatar'
import { Badge } from '../../../components/common/Badge'
import { Button } from '../../../components/common/Button'
import { Card } from '../../../components/common/Card'
import { ConfirmDialog } from '../../../components/common/ConfirmDialog'
import { EmptyState, ErrorBanner } from '../../../components/common/EmptyState'
import { SearchBox, Select } from '../../../components/common/Field'
import { PageHeader } from '../../../components/common/PageHeader'
import { PageLoader } from '../../../components/common/Spinner'
import { TableWrap, THead } from '../../../components/common/DataTable'
import { useApi } from '../../../hooks/useApi'
import { useAuth } from '../../../hooks/useAuth'
import { useDebounce } from '../../../hooks/useDebounce'
import { useToast } from '../../../hooks/useToast'
import { userApi } from '../../../services/api/userApi'
import type { User } from '../../../types'
import { errorMessage } from '../../../utils/errors'
import { timeAgo } from '../../../utils/format'
import { PermissionsModal, ResetPasswordModal, UserFormModal } from './UserFormModals'

export function AdminUsersPage() {
  const { user: me } = useAuth()
  const toast = useToast()
  const [q, setQ] = useState('')
  const dq = useDebounce(q, 300)
  const [role, setRole] = useState('')
  const [status, setStatus] = useState('')
  const { data, loading, error, reload } = useApi(() => userApi.list({ q: dq, role, status }), [dq, role, status])
  const [form, setForm] = useState<{ user: User | null } | null>(null)
  const [reset, setReset] = useState<User | null>(null)
  const [perm, setPerm] = useState<User | null>(null)
  const [del, setDel] = useState<User | null>(null)

  async function doDelete() {
    if (!del) return
    try {
      await userApi.remove(del.id)
      toast.success(`Đã xóa ${del.username}`)
      setDel(null)
      void reload()
    } catch (e) {
      toast.error(errorMessage(e))
      setDel(null)
    }
  }

  return (
    <>
      <PageHeader title="Người dùng" subtitle="Tài khoản ADMIN / USER và phân quyền xem theo phòng, thiết bị"
        actions={<Button variant="primary" icon="plus" onClick={() => setForm({ user: null })}>Thêm người dùng</Button>} />
      <Card bodyClassName="p-0">
        <div className="flex flex-wrap items-center gap-3 border-b border-line p-4">
          <div className="min-w-[220px] flex-1"><SearchBox value={q} onChange={setQ} placeholder="Tìm theo tên, username, email..." /></div>
          <Select className="w-40" value={role} onChange={(e) => setRole(e.target.value)} aria-label="Lọc vai trò"><option value="">Mọi vai trò</option><option value="ADMIN">ADMIN</option><option value="USER">USER</option></Select>
          <Select className="w-44" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Lọc trạng thái"><option value="">Mọi trạng thái</option><option value="ACTIVE">Hoạt động</option><option value="DISABLED">Vô hiệu hóa</option></Select>
        </div>
        {error && <div className="p-4"><ErrorBanner message={error} onRetry={() => void reload()} /></div>}
        {loading && !data ? <PageLoader /> : (data ?? []).length === 0 ? <EmptyState icon="users" title="Không có người dùng phù hợp" /> : (
          <TableWrap>
            <THead cols={['Người dùng', 'Email', 'Vai trò', 'Trạng thái', 'Đăng nhập cuối', { label: '' }]} />
            <tbody className="divide-y divide-line">
              {(data ?? []).map((u) => (
                <tr key={u.id} className="hover:bg-surface2/60">
                  <td className="td"><div className="flex items-center gap-3"><Avatar name={u.fullName} url={u.avatarUrl} size={34} /><div><div className="font-medium">{u.fullName}</div><div className="text-xs text-muted">@{u.username}</div></div></div></td>
                  <td className="td text-muted">{u.email}</td>
                  <td className="td"><Badge tone={u.role === 'ADMIN' ? 'accent' : 'info'}>{u.role}</Badge></td>
                  <td className="td"><Badge tone={u.status === 'ACTIVE' ? 'ok' : 'muted'} dot>{u.status === 'ACTIVE' ? 'Hoạt động' : 'Vô hiệu hóa'}</Badge></td>
                  <td className="td text-xs text-muted">{u.lastLogin ? timeAgo(u.lastLogin) : 'Chưa từng'}</td>
                  <td className="td text-right"><span className="inline-flex gap-1">
                    {u.role === 'USER' && <Button size="sm" variant="ghost" icon="shield" title="Phân quyền" aria-label={`Phân quyền ${u.username}`} onClick={() => setPerm(u)} />}
                    <Button size="sm" variant="ghost" icon="key" title="Đặt lại mật khẩu" aria-label={`Đặt lại mật khẩu ${u.username}`} onClick={() => setReset(u)} />
                    <Button size="sm" variant="ghost" icon="edit" aria-label={`Sửa ${u.username}`} onClick={() => setForm({ user: u })} />
                    <Button size="sm" variant="ghost" icon="trash" aria-label={`Xóa ${u.username}`} disabled={u.id === me?.id} onClick={() => setDel(u)} />
                  </span></td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        )}
      </Card>
      {form && <UserFormModal user={form.user} onClose={() => setForm(null)} onSaved={() => void reload()} />}
      {reset && <ResetPasswordModal user={reset} onClose={() => setReset(null)} />}
      {perm && <PermissionsModal user={perm} onClose={() => setPerm(null)} onSaved={() => toast.success('Đã lưu quyền')} />}
      {del && <ConfirmDialog danger title={`Xóa ${del.username}?`} message="Tài khoản và quyền liên quan sẽ bị xóa. Nhật ký thao tác cũ vẫn được giữ lại." confirmLabel="Xóa" onConfirm={() => void doDelete()} onCancel={() => setDel(null)} />}
    </>
  )
}
