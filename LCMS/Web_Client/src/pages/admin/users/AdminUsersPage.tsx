import { useMemo, useState } from 'react'
import { Avatar } from '../../../components/common/Avatar'
import { Badge } from '../../../components/common/Badge'
import { Button } from '../../../components/common/Button'
import { Card } from '../../../components/common/Card'
import { ConfirmDialog } from '../../../components/common/ConfirmDialog'
import { TBody, TableWrap, THead } from '../../../components/common/DataTable'
import { EmptyState, ErrorBanner } from '../../../components/common/EmptyState'
import { SearchBox, Select } from '../../../components/common/Field'
import { PageHeader } from '../../../components/common/PageHeader'
import { SkeletonRows } from '../../../components/common/Spinner'
import { StatCard } from '../../../components/common/StatCard'
import { Segmented } from '../../../components/common/Tabs'
import { ROLE_LABEL, ROLE_TONE } from '../../../constants'
import { useApi } from '../../../hooks/useApi'
import { useAuth } from '../../../hooks/useAuth'
import { useDebounce } from '../../../hooks/useDebounce'
import { useToast } from '../../../hooks/useToast'
import { userApi } from '../../../services/api/userApi'
import type { User } from '../../../types'
import { cx } from '../../../utils/cx'
import { errorMessage } from '../../../utils/errors'
import { formatDateTime, timeAgo } from '../../../utils/format'
import { PermissionsModal, ResetPasswordModal, UserFormModal } from './UserFormModals'

type RoleFilter = '' | 'ADMIN' | 'TEACHER' | 'STUDENT' | 'USER'

export function AdminUsersPage() {
  const { user: me } = useAuth()
  const toast = useToast()
  const [q, setQ] = useState('')
  const dq = useDebounce(q, 300)
  const [role, setRole] = useState<RoleFilter>('')
  const [status, setStatus] = useState('')
  const { data, loading, error, reload } = useApi(() => userApi.list({ q: dq, role, status }), [dq, role, status])
  const all = useApi(() => userApi.list({}), [])
  const [form, setForm] = useState<{ user: User | null } | null>(null)
  const [reset, setReset] = useState<User | null>(null)
  const [perm, setPerm] = useState<User | null>(null)
  const [del, setDel] = useState<User | null>(null)

  const counts = useMemo(() => {
    const u = all.data ?? []
    const by = (r: string) => u.filter((x) => x.role === r).length
    return { total: u.length, ADMIN: by('ADMIN'), TEACHER: by('TEACHER'), STUDENT: by('STUDENT'), USER: by('USER'), disabled: u.filter((x) => x.status === 'DISABLED').length }
  }, [all.data])

  async function doDelete() {
    if (!del) return
    try {
      await userApi.remove(del.id)
      toast.success(`Đã xóa ${del.username}`)
      setDel(null)
      void reload()
      void all.reload()
    } catch (e) {
      toast.error(errorMessage(e))
      setDel(null)
    }
  }
  const refresh = () => { void reload(); void all.reload() }

  return (
    <>
      <PageHeader eyebrow="Quản lý" title="Người dùng" subtitle="Tài khoản quản trị viên, giảng viên, sinh viên, người dùng và phân quyền xem theo phòng hoặc thiết bị"
        actions={<Button variant="primary" icon="plus" onClick={() => setForm({ user: null })}>Thêm người dùng</Button>} />
      <div className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Tổng tài khoản" value={counts.total} icon="users" tone="accent" hint={counts.disabled ? `${counts.disabled} vô hiệu hóa` : undefined} onClick={() => setRole('')} />
        <StatCard label="Quản trị viên" value={counts.ADMIN} icon="shield" tone="accent" onClick={() => setRole('ADMIN')} />
        <StatCard label="Giảng viên" value={counts.TEACHER} icon="graduation" tone="info" onClick={() => setRole('TEACHER')} />
        <StatCard label="Sinh viên & người dùng" value={counts.STUDENT + counts.USER} icon="user" tone="ok" hint={`${counts.STUDENT} sinh viên · ${counts.USER} người dùng`} />
      </div>
      <Card bodyClassName="p-0">
        <div className="flex flex-wrap items-center gap-3 border-b border-line bg-surface2/40 p-4">
          <div className="min-w-[220px] flex-1"><SearchBox value={q} onChange={setQ} placeholder="Tìm theo tên, username, email..." /></div>
          <Segmented<RoleFilter>
            value={role}
            onChange={setRole}
            items={[
              { key: '', label: 'Tất cả', count: counts.total },
              { key: 'ADMIN', label: 'Admin', tone: 'accent', count: counts.ADMIN },
              { key: 'TEACHER', label: 'Giảng viên', tone: 'info', count: counts.TEACHER },
              { key: 'STUDENT', label: 'Sinh viên', tone: 'ok', count: counts.STUDENT },
              { key: 'USER', label: 'Người dùng', count: counts.USER },
            ]}
          />
          <Select className="w-44" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Lọc trạng thái"><option value="">Mọi trạng thái</option><option value="ACTIVE">Hoạt động</option><option value="DISABLED">Vô hiệu hóa</option></Select>
        </div>
        {error && <div className="p-4"><ErrorBanner message={error} onRetry={() => void reload()} /></div>}
        {loading && !data ? <SkeletonRows rows={6} /> : (data ?? []).length === 0 ? <EmptyState icon="users" title="Không có người dùng phù hợp" hint="Thử đổi bộ lọc hoặc từ khóa." /> : (
          <TableWrap minWidth={860}>
            <THead cols={['Người dùng', 'Email', 'Vai trò', 'Trạng thái', 'Đăng nhập cuối', { label: '', align: 'right' }]} />
            <TBody>
              {(data ?? []).map((u) => (
                <tr key={u.id} className={cx(u.status === 'DISABLED' && 'opacity-60')}>
                  <td className="td">
                    <div className="flex items-center gap-3">
                      <Avatar name={u.fullName} url={u.avatarUrl} size={36} status={u.status === 'ACTIVE' ? 'ok' : 'muted'} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 font-medium">{u.fullName}{u.id === me?.id && <Badge tone="accent" size="sm">Bạn</Badge>}</div>
                        <div className="num text-xs text-muted">@{u.username}</div>
                      </div>
                    </div>
                  </td>
                  <td className="td text-sm text-muted">{u.email}</td>
                  <td className="td"><Badge tone={ROLE_TONE[u.role] ?? 'muted'}>{ROLE_LABEL[u.role] ?? u.role}</Badge></td>
                  <td className="td"><Badge tone={u.status === 'ACTIVE' ? 'ok' : 'muted'} dot>{u.status === 'ACTIVE' ? 'Hoạt động' : 'Vô hiệu hóa'}</Badge></td>
                  <td className="td whitespace-nowrap text-xs text-muted" title={formatDateTime(u.lastLogin)}>{u.lastLogin ? timeAgo(u.lastLogin) : 'Chưa từng'}</td>
                  <td className="td text-right">
                    <span className="inline-flex gap-1">
                      {u.role !== 'ADMIN' && <Button size="sm" variant="ghost" icon="shield" title="Phân quyền xem" aria-label={`Phân quyền ${u.username}`} onClick={() => setPerm(u)} />}
                      <Button size="sm" variant="ghost" icon="key" title="Đặt lại mật khẩu" aria-label={`Đặt lại mật khẩu ${u.username}`} onClick={() => setReset(u)} />
                      <Button size="sm" variant="ghost" icon="edit" title="Sửa" aria-label={`Sửa ${u.username}`} onClick={() => setForm({ user: u })} />
                      <Button size="sm" variant="ghost" icon="trash" title={u.id === me?.id ? 'Không thể tự xóa' : 'Xóa'} aria-label={`Xóa ${u.username}`} disabled={u.id === me?.id} onClick={() => setDel(u)} />
                    </span>
                  </td>
                </tr>
              ))}
            </TBody>
          </TableWrap>
        )}
        <div className="border-t border-line px-4 py-3 text-xs text-muted">Hiển thị <span className="num font-semibold text-ink">{data?.length ?? 0}</span> / {counts.total} tài khoản. Quyền xem của Admin là toàn quyền; các vai trò khác chỉ thấy thiết bị được cấp.</div>
      </Card>
      {form && <UserFormModal user={form.user} onClose={() => setForm(null)} onSaved={refresh} />}
      {reset && <ResetPasswordModal user={reset} onClose={() => setReset(null)} />}
      {perm && <PermissionsModal user={perm} onClose={() => setPerm(null)} onSaved={() => toast.success('Đã lưu quyền')} />}
      {del && <ConfirmDialog danger icon="trash" title={`Xóa ${del.username}?`} message="Tài khoản và quyền liên quan sẽ bị xóa. Nhật ký thao tác cũ vẫn được giữ lại." confirmLabel="Xóa tài khoản" onConfirm={() => void doDelete()} onCancel={() => setDel(null)} />}
    </>
  )
}
