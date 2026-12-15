// Trang Quản trị (chỉ ROLE_ADMIN) – tài khoản, phòng máy, máy trạm toàn hệ thống & ma trận phân quyền.
import {
  Building2,
  CheckSquare,
  KeyRound,
  Lock,
  Monitor,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Square,
  Trash2,
  Unlock,
  UserCog,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api/endpoints';
import { errorMessage } from '../api/http';
import type { AdminUser, CommandType, Computer, ComputerStatus, Role, Room } from '../api/types';
import { CommandDialog, wakeComputers } from '../components/CommandDialogs';
import { StatusPill } from '../components/StatusPill';
import { Avatar, Badge, Button, ConfirmDialog, Empty, ErrorState, Modal, Page, PageHeader, Spinner, Tabs, cx, toast } from '../components/ui';
import { fmtAgo, fmtDateTime, specsSummary } from '../lib/format';
import { refreshAccess } from '../lib/accessSync';
import { allSelected, roomScope, saveRoomAssignment, toggleAllRooms, toggleRoom } from '../lib/roomAssign';
import { saveSettings } from '../lib/settings';
import { useAuth } from '../store/authStore';
import { useComputers } from '../store/computerStore';
import { validSubnet } from '../lib/subnet';
import { getTerms, useTerms } from '../store/termsStore';
import { matchesText } from '../lib/textSearch';
import { presenceView, usePresenceFeed } from '../store/presenceStore';
import { useNow } from '../hooks/useNow';
import { StaffScreenModal } from '../components/StaffScreenModal';

type Tab = 'users' | 'rooms' | 'computers' | 'matrix';
const TABS: Tab[] = ['users', 'rooms', 'computers', 'matrix'];

const ROLE_LABEL: Record<Role, string> = {
  ROLE_ADMIN: 'Quản trị viên',
  get ROLE_TEACHER() {
    return getTerms().Manager;
  },
};

// Tải lại danh sách phòng ở thanh bên; phòng đang xem vừa bị xóa → chọn lại (lastRoomId / phòng đầu tiên) – lib/accessSync.ts.
const reloadRooms = () => refreshAccess({ silent: true });

export default function Admin() {
  const [params, setParams] = useSearchParams();
  const rawTab = params.get('tab') as Tab | null;
  const tab: Tab = rawTab && TABS.includes(rawTab) ? rawTab : 'users';
  const setTab = (next: Tab) => setParams(next === 'users' ? {} : { tab: next }, { replace: true });
  return (
    <Page wide>
      <PageHeader title="Quản trị hệ thống" subtitle="Tài khoản, phân quyền, phòng máy và máy trạm." />
      <div className="card overflow-hidden">
        <Tabs
          className="px-3"
          value={tab}
          onChange={setTab}
          items={[
            { key: 'users', label: 'Tài khoản', icon: <UserCog /> },
            {
              key: 'matrix',
              label: 'Ma trận phân quyền',
              icon: <ShieldCheck />,
            },
            { key: 'rooms', label: 'Phòng máy', icon: <Building2 /> },
            {
              key: 'computers',
              label: 'Máy trạm toàn hệ thống',
              icon: <Monitor />,
            },
          ]}
        />
        {tab === 'users' && <UsersTab />}
        {tab === 'matrix' && <AccessMatrixTab />}
        {tab === 'rooms' && <RoomsTab />}
        {tab === 'computers' && <ComputersTab />}
      </div>
    </Page>
  );
}

function useLoader<T>(fn: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await fn());
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  return { data, error, loading, load };
}

function Toolbar({ children, count, onReload, loading }: { children?: React.ReactNode; count?: string; onReload: () => void; loading: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-line p-4">
      {children}
      <span className="num ml-auto text-xs text-muted">{count}</span>
      <Button size="sm" icon={<RefreshCw className={cx('h-3.5 w-3.5', loading && 'animate-spin')} />} onClick={onReload} disabled={loading}>
        Làm mới
      </Button>
    </div>
  );
}

function Loading({ error, retry }: { error: string | null; retry: () => void }) {
  if (error) return <ErrorState title="Không tải được dữ liệu" message={error} onRetry={retry} />;
  return (
    <div className="flex h-40 items-center justify-center gap-2 text-sm text-muted">
      <Spinner /> Đang tải...
    </div>
  );
}

/** Ô nhập có nhãn + gợi ý / lỗi ngay dưới ô (form Quản trị). */
function Field({ label, hint, error, children }: { label: ReactNode; hint?: ReactNode; error?: string | null; children: ReactNode }) {
  return (
    <label className="grid gap-1">
      <span className="text-xs font-semibold text-muted">{label}</span>
      {children}
      {error ? <span className="text-2xs text-crit">{error}</span> : hint ? <span className="text-2xs text-muted">{hint}</span> : null}
    </label>
  );
}

function FormError({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-xl border border-crit/30 bg-crit/[0.08] px-3 py-2 text-xs text-crit" role="alert">
      {children}
    </div>
  );
}

const Optional = () => <span className="font-normal text-muted/70">(tùy chọn)</span>;

// ------------------------------------------------------------------ Tài khoản
type UserFilter = 'ALL' | Role | 'UNASSIGNED';

function UsersTab() {
  const tm = useTerms();
  const me = useAuth((s) => s.user);
  const rooms = useComputers((s) => s.rooms);
  const { data, error, loading, load } = useLoader(api.users);
  // v1.21: trạng thái trực tuyến của từng tài khoản (máy tính / điện thoại), cập nhật tức thời
  const livePresence = usePresenceFeed(data, load);
  const now = useNow(30_000);
  const presenceOf = (u: AdminUser) => presenceView(u.presence === undefined ? undefined : (livePresence[u.id] ?? u.presence), u.lastLoginAt, now);
  const onlineCount = (data ?? []).filter((u) => (livePresence[u.id] ?? u.presence)?.online).length;
  const [edit, setEdit] = useState<AdminUser | 'new' | null>(null);
  const [assign, setAssign] = useState<AdminUser | null>(null);
  const [screenOf, setScreenOf] = useState<AdminUser | null>(null); // v1.22: xem màn hình máy giảng viên
  const [del, setDel] = useState<AdminUser | null>(null);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const [roleFilter, setRoleFilter] = useState<UserFilter>('ALL');

  const stats = useMemo(() => {
    const list = data ?? [];
    const admins = list.filter((u) => u.role === 'ROLE_ADMIN').length;
    const teachers = list.filter((u) => u.role === 'ROLE_TEACHER').length;
    const unassigned = list.filter((u) => u.role === 'ROLE_TEACHER' && (!u.roomIds || u.roomIds.length === 0)).length;
    return { admins, teachers, unassigned };
  }, [data]);
  const weakPw = useMemo(() => (data ?? []).filter((u) => u.mustChangePassword), [data]);

  const visible = useMemo(() => {
    return (data ?? []).filter((u) => {
      if (roleFilter === 'ROLE_ADMIN' && u.role !== 'ROLE_ADMIN') return false;
      if (roleFilter === 'ROLE_TEACHER' && u.role !== 'ROLE_TEACHER') return false;
      if (roleFilter === 'UNASSIGNED' && (u.role !== 'ROLE_TEACHER' || (u.roomIds && u.roomIds.length > 0))) return false;
      return matchesText(q, [u.username, u.fullName]);
    });
  }, [data, q, roleFilter]);

  const remove = async () => {
    if (!del) return;
    setBusy(true);
    try {
      await api.deleteUser(del.id);
      toast('success', 'Đã xóa tài khoản', del.username);
      setDel(null);
      void load();
    } catch (e) {
      toast('error', 'Không xóa được', errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Toolbar
        count={
          data
            ? `${visible.length !== data.length ? `${visible.length}/` : ''}${data.length} tài khoản (${stats.admins} QTV · ${stats.teachers} ${tm.manager}${stats.unassigned ? ` · ${stats.unassigned} chưa gán phòng` : ''})${data.some((u) => u.presence !== undefined) ? ` · ${onlineCount} trực tuyến` : ''}`
            : ''
        }
        onReload={load}
        loading={loading}
      >
        <Button size="sm" variant="primary" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setEdit('new')}>
          Thêm tài khoản
        </Button>
        <div className="relative w-56">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input
            className="field pl-9 pr-8"
            placeholder="Tìm tài khoản, họ tên..."
            aria-label="Tìm tài khoản"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setQ('')}
          />
          {q && (
            <button
              type="button"
              onClick={() => setQ('')}
              className="absolute right-2 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-md text-muted hover:bg-surface3 hover:text-ink"
              aria-label="Xóa từ khóa"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <select className="field w-48" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value as UserFilter)} aria-label="Lọc vai trò">
          <option value="ALL">Mọi vai trò</option>
          <option value="ROLE_ADMIN">Quản trị viên</option>
          <option value="ROLE_TEACHER">{ROLE_LABEL.ROLE_TEACHER}</option>
          <option value="UNASSIGNED">Chưa phân công phòng</option>
        </select>
      </Toolbar>
      {!data ? (
        <Loading error={error} retry={load} />
      ) : visible.length === 0 ? (
        <Empty
          icon={<Search />}
          title="Không có tài khoản phù hợp"
          action={
            <Button
              size="sm"
              onClick={() => {
                setQ('');
                setRoleFilter('ALL');
              }}
            >
              Xóa bộ lọc
            </Button>
          }
        >
          Thử đổi từ khóa hoặc bộ lọc vai trò.
        </Empty>
      ) : (
        <div className="overflow-x-auto">
          {/* FT-01: tài khoản còn dùng mật khẩu mặc định / do quản trị viên cấp → nhắc ngay trên bảng */}
          {weakPw.length > 0 && (
            <div className="flex items-center gap-2 border-b border-warn/30 bg-warn/[0.08] px-4 py-2 text-xs text-warn" role="status">
              <KeyRound className="h-3.5 w-3.5 shrink-0" />
              <span>
                <b className="num">{weakPw.length}</b> tài khoản còn dùng mật khẩu mặc định hoặc do quản trị viên cấp (
                {weakPw.map((u) => u.username).join(', ')}) – sẽ bị buộc đổi mật khẩu ở lần đăng nhập tới.
              </span>
            </div>
          )}
          <table className="table-base min-w-[880px]">
            <thead>
              <tr>
                <th className="w-40">Tên đăng nhập</th>
                <th className="min-w-[120px]">Họ tên</th>
                <th className="w-32">Vai trò</th>
                <th className="min-w-[100px]">Phòng phụ trách</th>
                <th className="min-w-[170px]">Hoạt động</th>
                <th className="w-[1%] whitespace-nowrap text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((u) => (
                <tr key={u.id}>
                  <td>
                    <span className="flex items-center gap-2.5">
                      <Avatar name={u.fullName} size={28} status={presenceOf(u)?.online ? 'ok' : undefined} />
                      <span className="text-sm font-medium">{u.username}</span>
                      {me?.username === u.username && (
                        <Badge size="sm" tone="accent" title="Tài khoản đang đăng nhập">
                          Bạn
                        </Badge>
                      )}
                    </span>
                    {u.mustChangePassword && (
                      <span
                        className="ml-[38px] mt-0.5 flex items-center gap-1 whitespace-nowrap text-xs text-warn"
                        title="Còn dùng mật khẩu mặc định hoặc do quản trị viên cấp – sẽ bị buộc đổi ở lần đăng nhập tới"
                      >
                        <KeyRound className="h-3 w-3" /> Mật khẩu mặc định
                      </span>
                    )}
                  </td>
                  <td className="font-medium">{u.fullName}</td>
                  <td>
                    <Badge size="sm" tone={u.role === 'ROLE_ADMIN' ? 'accent' : 'muted'} dot>
                      {ROLE_LABEL[u.role]}
                    </Badge>
                  </td>
                  <td>
                    <RoomScopeCell user={u} rooms={rooms} />
                  </td>
                  <td className="whitespace-nowrap text-xs" title={u.createdAt ? `Tạo lúc ${fmtDateTime(u.createdAt)}` : undefined}>
                    {(() => {
                      const pv = presenceOf(u);
                      // Server cũ (không có presence) → chỉ có lần đăng nhập gần nhất
                      if (!pv)
                        return u.lastLoginAt ? (
                          <>
                            <span className="block text-ink/85">{fmtAgo(u.lastLoginAt)}</span>
                            <span className="num block text-muted">{fmtDateTime(u.lastLoginAt)}</span>
                          </>
                        ) : u.lastLoginAt === null ? (
                          <span className="text-muted">Chưa đăng nhập</span>
                        ) : (
                          <span className="num text-muted">Tạo {u.createdAt ? fmtDateTime(u.createdAt) : '—'}</span>
                        );
                      const never = !pv.online && u.lastLoginAt === null && !(livePresence[u.id] ?? u.presence)?.lastSeenAt;
                      return (
                        <>
                          <span className={cx('flex items-center gap-1.5 font-medium', pv.online ? 'text-ok' : 'text-muted')}>
                            <span className={cx('h-2 w-2 shrink-0 rounded-full', pv.online ? 'bg-ok' : 'bg-muted/50')} aria-hidden />
                            {never ? 'Chưa đăng nhập' : pv.text}
                          </span>
                          {pv.devices ? (
                            <span className="block pl-3.5 text-muted">{pv.devices}</span>
                          ) : u.lastLoginAt ? (
                            <span className="num block pl-3.5 text-muted">Đăng nhập {fmtDateTime(u.lastLoginAt)}</span>
                          ) : null}
                        </>
                      );
                    })()}
                  </td>
                  <td className="text-right">
                    <div className="inline-flex flex-nowrap gap-1">
                      {u.role === 'ROLE_TEACHER' && (
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={<Monitor className="h-3.5 w-3.5" />}
                          onClick={() => setScreenOf(u)}
                          aria-label={`Xem màn hình máy của ${u.username}`}
                          title={`Xem màn hình máy của ${u.username} (app giảng viên gửi mỗi 5 giây khi đang đăng nhập trên máy tính)`}
                        >
                          <span className="hidden 2xl:inline">Màn hình</span>
                        </Button>
                      )}
                      {u.role === 'ROLE_TEACHER' && (
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={<Building2 className="h-3.5 w-3.5" />}
                          onClick={() => setAssign(u)}
                          aria-label={`Phân công phòng cho ${u.username}`}
                          title={`Phân công phòng cho ${u.username}`}
                        >
                          {/* màn hình hẹp: chỉ biểu tượng (tooltip ghi rõ) để cột Xóa không bị đẩy khỏi bảng */}
                          <span className="hidden 2xl:inline">Phân công</span>
                        </Button>
                      )}
                      <Button size="sm" variant="ghost" icon={<Pencil className="h-3.5 w-3.5" />} onClick={() => setEdit(u)}>
                        Sửa
                      </Button>
                      {/* Xóa màu đỏ, tách khỏi Sửa bằng vạch ngăn để không bấm nhầm */}
                      <span className="mx-1 w-px self-stretch bg-line" aria-hidden />
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-crit hover:bg-crit/10 hover:text-crit disabled:text-crit/40"
                        icon={<Trash2 className="h-3.5 w-3.5" />}
                        disabled={me?.username === u.username}
                        title={me?.username === u.username ? 'Không thể xóa tài khoản bạn đang đăng nhập' : `Xóa tài khoản ${u.username}`}
                        onClick={() => setDel(u)}
                      >
                        Xóa
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {edit && (
        <UserDialog
          user={edit === 'new' ? null : edit}
          isSelf={edit !== 'new' && edit.username === me?.username}
          onClose={() => setEdit(null)}
          onSaved={() => {
            setEdit(null);
            void load();
          }}
        />
      )}
      {screenOf && <StaffScreenModal user={screenOf} online={!!presenceOf(screenOf)?.online} onClose={() => setScreenOf(null)} />}
      {assign && (
        <AssignRoomsModal
          user={assign}
          rooms={rooms}
          onClose={() => setAssign(null)}
          onSaved={() => {
            setAssign(null);
            void load();
          }}
        />
      )}
      <ConfirmDialog open={!!del} danger title="Xóa tài khoản?" confirmText="Xóa" loading={busy} onCancel={() => setDel(null)} onConfirm={remove}>
        Xóa vĩnh viễn tài khoản <b>{del?.username}</b> ({del?.fullName}). Thao tác này không hoàn tác được. Tài khoản đã từng tạo {tm.exam} hoặc có nhật ký sẽ
        không xóa được — khi đó hãy đặt lại mật khẩu để vô hiệu hóa.
      </ConfirmDialog>
    </>
  );
}

function UserDialog({ user, isSelf, onClose, onSaved }: { user: AdminUser | null; isSelf: boolean; onClose: () => void; onSaved: () => void }) {
  const tm = useTerms();
  const formId = useId();
  const rooms = useComputers((s) => s.rooms);
  const [roomSel, setRoomSel] = useState<Set<number>>(() => new Set());
  const [username, setUsername] = useState(user?.username ?? '');
  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [role, setRole] = useState<Role>(user?.role ?? 'ROLE_TEACHER');
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [fieldErr, setFieldErr] = useState<Partial<Record<UserField, string>>>({});
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const validate = () => {
    const e: Partial<Record<UserField, string>> = {};
    if (!user && !/^[a-zA-Z0-9._-]{3,50}$/.test(username.trim())) e.username = 'Tên đăng nhập dài 3–50 ký tự, chỉ gồm chữ không dấu, số và các dấu . _ -';
    if (!fullName.trim()) e.fullName = 'Vui lòng nhập họ tên.';
    if ((!user || password) && (password.length < 8 || password.length > 72)) e.password = 'Mật khẩu phải dài 8–72 ký tự.';
    else if ((password || password2) && password !== password2) e.password2 = 'Hai lần nhập mật khẩu không khớp.';
    return e;
  };

  const save = async (ev?: FormEvent) => {
    ev?.preventDefault();
    if (busy) return;
    setErr(null);
    const e = validate();
    setFieldErr(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      if (user) {
        await api.updateUser(user.id, {
          fullName: fullName.trim(),
          role,
          password: password || undefined,
        });
        toast('success', 'Đã cập nhật tài khoản', user.username + (password ? ' · đã đặt lại mật khẩu' : ''));
      } else {
        const created = await api.createUser({
          username: username.trim(),
          fullName: fullName.trim(),
          role,
          password,
        });
        toast('success', 'Đã tạo tài khoản', username.trim().toLowerCase());
        // v1.5: giảng viên mới mặc định không có phòng → lưu phân công đã chọn ngay sau khi tạo.
        if (role === 'ROLE_TEACHER' && roomSel.size > 0) {
          try {
            await saveRoomAssignment(created.id, roomSel, rooms);
          } catch (e) {
            toast('error', 'Đã tạo tài khoản nhưng chưa phân công được phòng', `${errorMessage(e)} – dùng nút "Phân công phòng" để thử lại.`);
          }
        }
      }
      onSaved();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  // Sửa ô đang báo lỗi → ẩn lỗi của ô đó.
  const change = (k: UserField, set: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => {
    set(e.target.value);
    if (fieldErr[k]) setFieldErr((f) => ({ ...f, [k]: undefined }));
  };

  return (
    <Modal
      open
      onClose={onClose}
      dismissable={!busy}
      title={user ? `Sửa tài khoản ${user.username}` : 'Thêm tài khoản'}
      icon={<UserCog />}
      width="max-w-md"
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Hủy
          </Button>
          <Button type="submit" form={formId} variant="primary" loading={busy}>
            {user ? 'Lưu thay đổi' : 'Tạo tài khoản'}
          </Button>
        </>
      }
    >
      <form id={formId} className="grid gap-4 text-sm" onSubmit={save} noValidate>
        <Field
          label="Tên đăng nhập"
          error={fieldErr.username}
          hint={user ? 'Không đổi được tên đăng nhập sau khi tạo.' : '3–50 ký tự: chữ không dấu, số và . _ -'}
        >
          <input
            className={cx('field font-mono', fieldErr.username && 'border-crit/70')}
            value={username}
            disabled={!!user}
            autoComplete="off"
            spellCheck={false}
            placeholder="vd. gv.nam"
            onChange={change('username', setUsername)}
            data-autofocus={!user || undefined}
            aria-invalid={!!fieldErr.username}
          />
        </Field>
        <Field label="Họ tên" error={fieldErr.fullName}>
          <input
            className={cx('field', fieldErr.fullName && 'border-crit/70')}
            value={fullName}
            placeholder="vd. Trần Văn Nam"
            onChange={change('fullName', setFullName)}
            data-autofocus={user ? true : undefined}
            aria-invalid={!!fieldErr.fullName}
          />
        </Field>
        <Field
          label="Vai trò"
          hint={
            isSelf
              ? 'Không thể tự đổi vai trò của tài khoản đang đăng nhập.'
              : role === 'ROLE_ADMIN'
                ? 'Thêm quyền khởi động lại, tắt máy, tắt tiến trình, xem nhật ký và quản trị. Luôn thấy tất cả phòng.'
                : 'Khóa máy, gửi tin nhắn, điều khiển, trình chiếu và coi thi ở các phòng được phân công.'
          }
        >
          <select className="field" value={role} disabled={isSelf} onChange={(e) => setRole(e.target.value as Role)}>
            <option value="ROLE_TEACHER">{ROLE_LABEL.ROLE_TEACHER}</option>
            <option value="ROLE_ADMIN">{ROLE_LABEL.ROLE_ADMIN}</option>
          </select>
        </Field>
        {!user && role === 'ROLE_TEACHER' && (
          <div className="grid gap-1">
            <span className="text-xs font-semibold text-muted">
              Phòng phụ trách <Optional />
            </span>
            <RoomChecklist rooms={rooms} value={roomSel} onChange={setRoomSel} disabled={busy} maxHeight="max-h-44" />
            <span className="text-2xs text-muted">Không chọn phòng nào: {tm.manager} chưa thấy phòng máy nào cho tới khi được phân công.</span>
          </div>
        )}
        <div className="grid grid-cols-2 items-start gap-2">
          <Field
            label={
              <span className="flex items-center gap-1">
                <KeyRound className="h-3 w-3" />
                {user ? 'Mật khẩu mới' : 'Mật khẩu'}
              </span>
            }
            error={fieldErr.password}
            hint={user ? 'Để trống nếu không đổi' : '8–72 ký tự'}
          >
            <input
              className={cx('field', fieldErr.password && 'border-crit/70')}
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={change('password', setPassword)}
              aria-invalid={!!fieldErr.password}
            />
          </Field>
          <Field label="Nhập lại mật khẩu" error={fieldErr.password2}>
            <input
              className={cx('field', fieldErr.password2 && 'border-crit/70')}
              type="password"
              autoComplete="new-password"
              value={password2}
              onChange={change('password2', setPassword2)}
              aria-invalid={!!fieldErr.password2}
            />
          </Field>
        </div>
        {err && <FormError>{err}</FormError>}
      </form>
    </Modal>
  );
}

type UserField = 'username' | 'fullName' | 'password' | 'password2';

// ------------------------------------------------------------------ Phân công phòng (v1.5)
const CHIP_MAX = 3;

function RoomScopeCell({ user, rooms }: { user: AdminUser; rooms: Room[] }) {
  const scope = roomScope(user, rooms);
  if (scope.kind === 'all')
    return (
      <Badge size="sm" tone="accent" title="Quản trị viên luôn thấy và điều khiển mọi phòng">
        Tất cả phòng
      </Badge>
    );
  if (scope.kind === 'unknown') return <span className="text-muted">—</span>;
  if (scope.kind === 'none')
    return (
      <Badge size="sm" tone="warn" dot>
        Chưa phân công
      </Badge>
    );
  const shown = scope.rooms.slice(0, CHIP_MAX);
  const rest = scope.rooms.slice(CHIP_MAX);
  return (
    <span className="flex flex-wrap items-center gap-1" aria-label={`Phòng phụ trách: ${scope.rooms.map((r) => r.name).join(', ')}`}>
      {shown.map((r) => (
        <Badge key={r.id} size="sm" tone="muted">
          {r.name}
        </Badge>
      ))}
      {rest.length > 0 && (
        <Badge size="sm" tone="muted" title={rest.map((r) => r.name).join(', ')}>
          +{rest.length}
        </Badge>
      )}
    </span>
  );
}

/** Danh sách checkbox phòng + "Chọn tất cả / Bỏ chọn" (dùng trong hộp thoại phân công và form tạo tài khoản). */
function RoomChecklist({
  rooms,
  value,
  onChange,
  disabled,
  maxHeight = 'max-h-72',
}: {
  rooms: Room[];
  value: Set<number>;
  onChange: (v: Set<number>) => void;
  disabled?: boolean;
  maxHeight?: string;
}) {
  const all = allSelected(value, rooms);
  const count = rooms.filter((r) => value.has(r.id)).length;
  if (!rooms.length)
    return (
      <Empty compact icon={<Building2 />} title="Chưa có phòng máy nào">
        Tạo phòng ở tab Phòng máy trước khi phân công.
      </Empty>
    );
  return (
    <div className="overflow-hidden rounded-xl border border-line">
      <div className="flex items-center justify-between gap-3 border-b border-line bg-surface2/60 px-3 py-2">
        <span className="num text-xs text-muted" aria-live="polite">
          Đã chọn <b className="text-ink">{count}</b>/{rooms.length} phòng
        </span>
        <Button
          size="xs"
          variant="ghost"
          disabled={disabled}
          icon={all ? <Square className="h-3.5 w-3.5" /> : <CheckSquare className="h-3.5 w-3.5" />}
          onClick={() => onChange(toggleAllRooms(value, rooms))}
        >
          {all ? 'Bỏ chọn' : 'Chọn tất cả'}
        </Button>
      </div>
      <ul className={cx('divide-y divide-line overflow-y-auto', maxHeight)} role="group" aria-label="Phòng máy">
        {rooms.map((r) => (
          <li key={r.id}>
            <label
              className={cx('flex cursor-pointer items-center gap-3 px-3 py-2.5 transition hover:bg-surface2/70', disabled && 'pointer-events-none opacity-60')}
            >
              <input type="checkbox" checked={value.has(r.id)} disabled={disabled} onChange={() => onChange(toggleRoom(value, r.id))} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{r.roomName}</span>
                <span className="block truncate text-2xs text-muted">
                  <span className="num">{r.ipSubnet || '—'}</span> · <span className="num">{r.computerCount}</span> máy
                  {r.teacherUsernames?.length ? ` · ${r.teacherUsernames.join(', ')}` : ''}
                </span>
              </span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}

function AssignRoomsModal({ user, rooms, onClose, onSaved }: { user: AdminUser; rooms: Room[]; onClose: () => void; onSaved: () => void }) {
  const tm = useTerms();
  const [sel, setSel] = useState<Set<number> | null>(() => (user.roomIds ? new Set(user.roomIds) : null));
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Server chưa trả roomIds trong danh sách → hỏi riêng GET /users/{id}/rooms.
  const fetchCurrent = useCallback(async () => {
    setLoadErr(null);
    try {
      const r = await api.userRooms(user.id);
      setSel(new Set(r.roomIds));
    } catch (e) {
      setLoadErr(errorMessage(e));
    }
  }, [user.id]);
  useEffect(() => {
    if (!user.roomIds) void fetchCurrent();
  }, [user.roomIds, fetchCurrent]);

  const save = async () => {
    if (!sel) return;
    setErr(null);
    setBusy(true);
    try {
      const r = await saveRoomAssignment(user.id, sel, rooms);
      toast('success', 'Đã phân công phòng', `${user.username}: ${r.roomIds.length ? `${r.roomIds.length} phòng` : 'không còn phòng nào'}`);
      onSaved();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      dismissable={!busy}
      title={`Phân công phòng cho ${user.username}`}
      subtitle={`${user.fullName} chỉ truy cập được các phòng đã chọn. Thu hồi có hiệu lực ngay.`}
      icon={<Users />}
      width="max-w-lg"
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Hủy
          </Button>
          <Button variant="primary" loading={busy} disabled={!sel || !rooms.length} onClick={save}>
            Lưu phân công
          </Button>
        </>
      }
    >
      <div className="grid gap-3 text-sm">
        {sel ? (
          <RoomChecklist rooms={rooms} value={sel} onChange={setSel} disabled={busy} />
        ) : loadErr ? (
          <ErrorState title="Không tải được phân công hiện tại" message={loadErr} onRetry={fetchCurrent} />
        ) : (
          <div className="flex h-32 items-center justify-center gap-2 text-sm text-muted">
            <Spinner /> Đang tải...
          </div>
        )}
        {sel && sel.size === 0 && rooms.length > 0 && (
          <div className="rounded-xl border border-warn/30 bg-warn/[0.08] px-3 py-2 text-xs text-warn">
            Không chọn phòng nào: {tm.manager} sẽ không thấy phòng máy nào sau khi lưu.
          </div>
        )}
        {err && <FormError>{err}</FormError>}
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ Ma trận phân quyền (Phòng × Giảng viên)
function AccessMatrixTab() {
  const tm = useTerms();
  const rooms = useComputers((s) => s.rooms);
  const { data, error, loading, load } = useLoader(api.users);
  const [busyUser, setBusyUser] = useState<Record<number, boolean>>({});
  const [localRooms, setLocalRooms] = useState<Record<number, number[]>>({});

  useEffect(() => {
    if (!data) return;
    const next: Record<number, number[]> = {};
    for (const u of data) {
      if (u.role === 'ROLE_TEACHER') next[u.id] = u.roomIds ?? [];
    }
    setLocalRooms(next);
  }, [data]);

  const teachers = useMemo(() => (data ?? []).filter((u) => u.role === 'ROLE_TEACHER').sort((a, b) => a.username.localeCompare(b.username, 'vi')), [data]);

  const toggle = async (teacher: AdminUser, room: Room) => {
    if (busyUser[teacher.id]) return;
    const prev = localRooms[teacher.id] ?? teacher.roomIds ?? [];
    const has = prev.includes(room.id);
    const next = has ? prev.filter((id) => id !== room.id) : [...prev, room.id];
    setLocalRooms((m) => ({ ...m, [teacher.id]: next }));
    setBusyUser((b) => ({ ...b, [teacher.id]: true }));
    try {
      const res = await api.setUserRooms(teacher.id, next);
      setLocalRooms((m) => ({ ...m, [teacher.id]: res.roomIds }));
      toast('success', has ? `Đã gỡ ${room.roomName}` : `Đã cấp ${room.roomName}`, `${tm.Manager}: ${teacher.username}`);
      void reloadRooms();
    } catch (e) {
      setLocalRooms((m) => ({ ...m, [teacher.id]: prev }));
      toast('error', 'Không cập nhật được phân quyền', errorMessage(e));
    } finally {
      setBusyUser((b) => ({ ...b, [teacher.id]: false }));
    }
  };

  if (!rooms.length)
    return (
      <Empty icon={<Building2 />} title="Chưa có phòng máy nào">
        Tạo phòng máy ở tab Phòng máy trước khi phân quyền cho {tm.manager}.
      </Empty>
    );

  return (
    <>
      <Toolbar count={data ? `${teachers.length} ${tm.manager} × ${rooms.length} phòng` : ''} onReload={load} loading={loading}>
        <span className="text-xs text-muted">
          Tích chọn hoặc bỏ chọn ô để cấp / thu hồi quyền quản lý phòng ngay lập tức (Quản trị viên mặc định có toàn quyền mọi phòng).
        </span>
      </Toolbar>
      {!data ? (
        <Loading error={error} retry={load} />
      ) : !teachers.length ? (
        <Empty icon={<Users />} title={`Chưa có tài khoản ${tm.manager} nào`}>
          Tạo tài khoản vai trò {tm.Manager} ở tab Tài khoản để phân công phòng phụ trách.
        </Empty>
      ) : (
        <div className="overflow-x-auto">
          <table className="table-base min-w-[760px]">
            <thead>
              <tr>
                <th className="sticky left-0 z-10 w-64 bg-surface">{tm.Manager}</th>
                {rooms.map((r) => (
                  <th key={r.id} className="min-w-[140px] text-center">
                    <div className="truncate font-semibold">{r.roomName}</div>
                    <div className="num text-xs font-normal text-muted">{r.computerCount} máy</div>
                  </th>
                ))}
                <th className="w-28 text-right">Tổng phòng</th>
              </tr>
            </thead>
            <tbody>
              {teachers.map((t) => {
                const assigned = localRooms[t.id] ?? t.roomIds ?? [];
                const busy = !!busyUser[t.id];
                return (
                  <tr key={t.id}>
                    <td className="sticky left-0 z-10 bg-surface">
                      <div className="flex items-center gap-2.5">
                        <Avatar name={t.fullName} size={28} />
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium">{t.fullName}</div>
                          <div className="truncate font-mono text-2xs text-muted">@{t.username}</div>
                        </div>
                      </div>
                    </td>
                    {rooms.map((r) => {
                      const checked = assigned.includes(r.id);
                      return (
                        <td key={r.id} className="text-center">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void toggle(t, r)}
                            aria-pressed={checked}
                            aria-label={`${checked ? 'Gỡ' : 'Cấp'} phòng ${r.roomName} cho ${t.username}`}
                            className={cx(
                              'inline-flex h-8 w-8 items-center justify-center rounded-lg border transition',
                              checked
                                ? 'border-accent/40 bg-accent/[0.12] text-accent hover:bg-accent/[0.2]'
                                : 'border-line bg-surface2/50 text-muted hover:border-line-strong hover:text-ink',
                              busy && 'opacity-50',
                            )}
                          >
                            {checked ? <CheckSquare className="h-4 w-4" /> : <Square className="h-4 w-4" />}
                          </button>
                        </td>
                      );
                    })}
                    <td className="text-right">
                      <Badge size="sm" tone={assigned.length ? 'ok' : 'warn'} dot>
                        <span className="num">{assigned.length}</span>/{rooms.length}
                      </Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

// ------------------------------------------------------------------ Phòng máy
function RoomsTab() {
  const tm = useTerms();
  const navigate = useNavigate();
  const { data, error, loading, load } = useLoader(api.rooms);
  const [edit, setEdit] = useState<Room | 'new' | null>(null);
  const [del, setDel] = useState<Room | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = () => {
    void load();
    void reloadRooms();
  };

  const remove = async () => {
    if (!del) return;
    setBusy(true);
    try {
      await api.deleteRoom(del.id);
      toast('success', 'Đã xóa phòng', del.roomName);
      setDel(null);
      reload();
    } catch (e) {
      toast('error', 'Không xóa được phòng', errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Toolbar count={data ? `${data.length} phòng` : ''} onReload={load} loading={loading}>
        <Button size="sm" variant="primary" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setEdit('new')}>
          Thêm phòng máy
        </Button>
      </Toolbar>
      {!data ? (
        <Loading error={error} retry={load} />
      ) : (
        <div className="overflow-x-auto">
          <table className="table-base min-w-[1040px]">
            <thead>
              <tr>
                <th className="w-24" title="Mã phòng dùng khi chạy Agent (--room)">
                  Mã phòng
                </th>
                <th>Tên phòng</th>
                <th className="w-40">Dải IP</th>
                <th>Mô tả</th>
                <th className="min-w-[180px]">{tm.Manager} phụ trách</th>
                <th className="w-36 text-right">Máy trạm</th>
                <th className="w-48 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {data.map((r) => (
                <tr key={r.id}>
                  <td className="num text-xs text-muted">{r.id}</td>
                  <td>
                    <span className="flex items-center gap-2.5">
                      <span className="grid h-8 w-8 place-items-center rounded-lg bg-accent/10 text-accent">
                        <Building2 className="h-4 w-4" />
                      </span>
                      <span className="font-semibold">{r.roomName}</span>
                    </span>
                  </td>
                  <td className="font-mono text-xs">{r.ipSubnet || <span className="text-muted">—</span>}</td>
                  <td className="text-ink/85">{r.description || <span className="text-muted">—</span>}</td>
                  <td>
                    {r.teacherUsernames == null ? (
                      <span className="text-muted">—</span>
                    ) : r.teacherUsernames.length === 0 ? (
                      <Badge size="sm" tone="warn" dot>
                        Chưa phân công
                      </Badge>
                    ) : (
                      <span className="flex flex-wrap gap-1" aria-label={`${tm.Manager} phụ trách: ${r.teacherUsernames.join(', ')}`}>
                        {r.teacherUsernames.map((t) => (
                          <Badge key={t} size="sm" tone="muted">
                            <span className="font-mono">{t}</span>
                          </Badge>
                        ))}
                      </span>
                    )}
                  </td>
                  <td className="text-right text-xs">
                    {r.computerCount ? (
                      <>
                        <span className="num text-sm font-semibold">{r.computerCount}</span> máy
                        <span className={cx('block', r.onlineCount ? 'text-ok' : 'text-muted')}>
                          <span className="num">{r.onlineCount}</span> trực tuyến
                        </span>
                      </>
                    ) : (
                      <span className="text-muted">Chưa có máy</span>
                    )}
                  </td>
                  <td className="text-right">
                    <div className="inline-flex gap-1">
                      <Button
                        size="sm"
                        variant="soft"
                        onClick={() => {
                          useComputers.getState().setRoom(r.id);
                          saveSettings({ lastRoomId: r.id });
                          navigate('/monitor');
                        }}
                      >
                        Giám sát
                      </Button>
                      <Button size="sm" variant="ghost" icon={<Pencil className="h-3.5 w-3.5" />} onClick={() => setEdit(r)}>
                        Sửa
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-crit hover:bg-crit/10 hover:text-crit"
                        icon={<Trash2 className="h-3.5 w-3.5" />}
                        disabled={r.computerCount > 0}
                        title={
                          r.computerCount > 0
                            ? `Phòng còn ${r.computerCount} máy – chuyển máy sang phòng khác (tab Máy trạm) rồi mới xóa được`
                            : `Xóa phòng ${r.roomName}`
                        }
                        onClick={() => setDel(r)}
                      >
                        Xóa
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {edit && (
        <RoomDialog
          room={edit === 'new' ? null : edit}
          onClose={() => setEdit(null)}
          onSaved={() => {
            setEdit(null);
            reload();
          }}
        />
      )}
      <ConfirmDialog open={!!del} danger title="Xóa phòng máy?" confirmText="Xóa" loading={busy} onCancel={() => setDel(null)} onConfirm={remove}>
        Xóa vĩnh viễn phòng <b>{del?.roomName}</b>. Thao tác này không hoàn tác được. Phòng đã có {tm.exam} (lưu kết quả) sẽ không xóa được.
      </ConfirmDialog>
    </>
  );
}

function RoomDialog({ room, onClose, onSaved }: { room: Room | null; onClose: () => void; onSaved: () => void }) {
  const formId = useId();
  const [roomName, setRoomName] = useState(room?.roomName ?? '');
  const [ipSubnet, setIpSubnet] = useState(room?.ipSubnet ?? '');
  const [description, setDescription] = useState(room?.description ?? '');
  const [fieldErr, setFieldErr] = useState<{
    roomName?: string;
    ipSubnet?: string;
  }>({});
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async (ev?: FormEvent) => {
    ev?.preventDefault();
    if (busy) return;
    setErr(null);
    const e: { roomName?: string; ipSubnet?: string } = {};
    if (!roomName.trim()) e.roomName = 'Vui lòng nhập tên phòng.';
    if (ipSubnet.trim() && !validSubnet(ipSubnet.trim())) e.ipSubnet = 'Dải IP không hợp lệ: mỗi số 0–255, sau dấu / từ 0–32. Ví dụ: 192.168.1.0/24';
    setFieldErr(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const body = {
        roomName: roomName.trim(),
        ipSubnet: ipSubnet.trim() || undefined,
        description: description.trim() || undefined,
      };
      if (room) await api.updateRoom(room.id, body);
      else await api.createRoom(body);
      toast('success', room ? 'Đã cập nhật phòng' : 'Đã thêm phòng', roomName.trim());
      onSaved();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      dismissable={!busy}
      title={room ? `Sửa phòng ${room.roomName}` : 'Thêm phòng máy'}
      icon={<Building2 />}
      subtitle={
        !room ? (
          <>
            Sau khi tạo, chạy Agent kèm mã phòng (tham số <span className="whitespace-nowrap font-mono">--room</span>) để máy trạm tự vào phòng này khi đăng ký
            lần đầu.
          </>
        ) : undefined
      }
      width="max-w-md"
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Hủy
          </Button>
          <Button type="submit" form={formId} variant="primary" loading={busy}>
            {room ? 'Lưu thay đổi' : 'Thêm phòng'}
          </Button>
        </>
      }
    >
      <form id={formId} className="grid gap-4 text-sm" onSubmit={save} noValidate>
        <Field label="Tên phòng" error={fieldErr.roomName}>
          <input
            className={cx('field', fieldErr.roomName && 'border-crit/70')}
            value={roomName}
            placeholder="vd. Phòng Lab 305 - VKU"
            onChange={(e) => {
              setRoomName(e.target.value);
              setFieldErr((f) => ({ ...f, roomName: undefined }));
            }}
            data-autofocus
            aria-invalid={!!fieldErr.roomName}
          />
        </Field>
        <Field
          label={
            <>
              Dải IP <Optional />
            </>
          }
          error={fieldErr.ipSubnet}
          hint="Địa chỉ mạng kèm độ dài tiền tố, vd. 192.168.3.0/24"
        >
          <input
            className={cx('field font-mono', fieldErr.ipSubnet && 'border-crit/70')}
            value={ipSubnet}
            placeholder="192.168.3.0/24"
            spellCheck={false}
            onChange={(e) => {
              setIpSubnet(e.target.value);
              setFieldErr((f) => ({ ...f, ipSubnet: undefined }));
            }}
            aria-invalid={!!fieldErr.ipSubnet}
          />
        </Field>
        <Field
          label={
            <>
              Mô tả <Optional />
            </>
          }
        >
          <input className="field" value={description} placeholder="vd. 24 máy Core i3, tầng 3" onChange={(e) => setDescription(e.target.value)} />
        </Field>
        {err && <FormError>{err}</FormError>}
      </form>
    </Modal>
  );
}

// ------------------------------------------------------------------ Máy trạm toàn hệ thống
function ComputersTab() {
  const tm = useTerms();
  const rooms = useComputers((s) => s.rooms);
  const [roomFilter, setRoomFilter] = useState<number | 'ALL'>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | ComputerStatus>('ALL');
  const [list, setList] = useState<Computer[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [del, setDel] = useState<Computer | null>(null);
  const [moving, setMoving] = useState<{
    targets: Computer[];
    targetRoom: Room;
  } | null>(null);
  const [bulkCmd, setBulkCmd] = useState<{
    command: CommandType;
    targets: Computer[];
  } | null>(null);
  const [waking, setWaking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<Set<number>>(new Set());

  const roomMap = useMemo(() => new Map(rooms.map((r) => [r.id, r])), [rooms]);

  const load = useCallback(async () => {
    if (!rooms.length) {
      setList([]);
      return;
    }
    setLoading(true);
    try {
      if (roomFilter === 'ALL') {
        const res = await Promise.allSettled(rooms.map((r) => api.computers(r.id)));
        const merged: Computer[] = [];
        rooms.forEach((r, idx) => {
          const item = res[idx];
          if (item.status === 'fulfilled') {
            for (const c of item.value) merged.push({ ...c, roomId: c.roomId ?? r.id });
          }
        });
        setList(merged);
      } else {
        const rows = await api.computers(roomFilter);
        setList(rows.map((c) => ({ ...c, roomId: c.roomId ?? roomFilter })));
      }
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [rooms, roomFilter]);

  useEffect(() => {
    setList(null);
    setSelected(new Set());
    void load();
  }, [load]);

  const visible = useMemo(() => {
    return (list ?? [])
      .filter((c) => {
        if (statusFilter !== 'ALL' && c.status !== statusFilter) return false;
        const rn = c.roomId != null ? roomMap.get(c.roomId)?.roomName : undefined;
        return matchesText(q, [c.computerName, c.ipAddress, c.macAddress, c.windowsUser, c.agentVersion, rn]);
      })
      .sort((a, b) => a.computerName.localeCompare(b.computerName, 'vi', { numeric: true }));
  }, [list, q, statusFilter, roomMap]);

  const selectedList = useMemo(() => (list ?? []).filter((c) => selected.has(c.id)), [list, selected]);
  const selectedOffline = useMemo(() => selectedList.filter((c) => c.status === 'OFFLINE'), [selectedList]);
  const allVisibleSelected = visible.length > 0 && visible.every((c) => selected.has(c.id));

  const toggleOne = (id: number) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const move = async () => {
    if (!moving) return;
    const { targets, targetRoom } = moving;
    setBusy(true);
    try {
      let ok = 0;
      for (const c of targets) {
        if (c.roomId === targetRoom.id || c.status === 'IN_EXAM') continue;
        await api.moveComputer(c.id, targetRoom.id);
        ok++;
      }
      toast('success', `Đã chuyển ${ok} máy`, `Sang ${targetRoom.roomName}`);
      setMoving(null);
      setSelected(new Set());
      void load();
      void reloadRooms();
    } catch (e) {
      toast('error', 'Không chuyển được phòng', errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!del) return;
    setBusy(true);
    try {
      await api.deleteComputer(del.id);
      toast('success', 'Đã xóa máy', del.computerName);
      setDel(null);
      void load();
      void reloadRooms();
    } catch (e) {
      toast('error', 'Không xóa được máy', errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (!rooms.length)
    return (
      <Empty icon={<Building2 />} title="Chưa có phòng máy nào">
        Tạo phòng ở tab Phòng máy trước; máy trạm tự đăng ký vào phòng khi Agent kết nối lần đầu.
      </Empty>
    );

  const canMove = rooms.length > 1;

  return (
    <>
      <Toolbar
        count={list ? (visible.length !== list.length ? `${visible.length}/${list.length} máy` : `${list.length} máy`) : ''}
        onReload={load}
        loading={loading}
      >
        <select
          className="field w-56"
          value={roomFilter}
          onChange={(e) => setRoomFilter(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value))}
          aria-label="Lọc theo phòng máy"
        >
          <option value="ALL">Tất cả phòng máy ({rooms.length})</option>
          {rooms.map((r) => (
            <option key={r.id} value={r.id}>
              {r.roomName}
            </option>
          ))}
        </select>
        <select
          className="field w-40"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'ALL' | ComputerStatus)}
          aria-label="Lọc trạng thái"
        >
          <option value="ALL">Mọi trạng thái</option>
          <option value="ONLINE">Trực tuyến</option>
          <option value="OFFLINE">Ngoại tuyến</option>
          <option value="LOCKED">Đang khóa</option>
          <option value="IN_EXAM">Đang thi</option>
        </select>
        <div className="relative w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input
            className="field pl-9 pr-8"
            placeholder="Tìm máy, IP, MAC, phòng, Agent..."
            aria-label="Tìm máy trạm"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setQ('')}
          />
          {q && (
            <button
              type="button"
              onClick={() => setQ('')}
              className="absolute right-2 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-md text-muted hover:bg-surface3 hover:text-ink"
              aria-label="Xóa từ khóa"
              title="Xóa từ khóa"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </Toolbar>

      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b border-line bg-accent/[0.05] px-4 py-2.5 text-xs">
          <span className="font-semibold text-ink">
            Đã chọn <span className="num text-accent">{selected.size}</span> máy:
          </span>
          <Button
            size="xs"
            variant="soft"
            icon={<Zap className="h-3.5 w-3.5" />}
            loading={waking}
            disabled={!selectedOffline.length}
            onClick={async () => {
              setWaking(true);
              await wakeComputers(selectedOffline);
              setWaking(false);
            }}
          >
            Bật máy
            {selectedOffline.length ? ` (${selectedOffline.length})` : ''}
          </Button>
          <Button size="xs" icon={<Lock className="h-3.5 w-3.5" />} onClick={() => setBulkCmd({ command: 'LOCK_SCREEN', targets: selectedList })}>
            Khóa
          </Button>
          <Button size="xs" icon={<Unlock className="h-3.5 w-3.5" />} onClick={() => setBulkCmd({ command: 'UNLOCK_SCREEN', targets: selectedList })}>
            Mở khóa
          </Button>
          <Button size="xs" icon={<RotateCcw className="h-3.5 w-3.5" />} onClick={() => setBulkCmd({ command: 'REBOOT', targets: selectedList })}>
            Khởi động lại
          </Button>
          <Button
            size="xs"
            variant="danger-outline"
            icon={<Power className="h-3.5 w-3.5" />}
            onClick={() => setBulkCmd({ command: 'SHUTDOWN', targets: selectedList })}
          >
            Tắt máy
          </Button>
          {canMove && (
            <select
              className="field h-7 w-44 text-xs"
              value=""
              aria-label="Chuyển các máy đã chọn sang phòng"
              onChange={(e) => {
                const targetRoom = rooms.find((r) => r.id === Number(e.target.value));
                if (targetRoom) setMoving({ targets: selectedList, targetRoom });
              }}
            >
              <option value="">Chuyển hàng loạt sang...</option>
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.roomName}
                </option>
              ))}
            </select>
          )}
          <Button size="xs" variant="ghost" className="ml-auto" onClick={() => setSelected(new Set())}>
            Bỏ chọn
          </Button>
        </div>
      )}

      {!list ? (
        <Loading error={error} retry={load} />
      ) : visible.length === 0 ? (
        list.length ? (
          <Empty
            icon={<Search />}
            title="Không có máy phù hợp"
            action={
              <Button
                size="sm"
                onClick={() => {
                  setQ('');
                  setStatusFilter('ALL');
                }}
              >
                Xóa bộ lọc
              </Button>
            }
          >
            Thử đổi bộ lọc trạng thái hoặc từ khóa tìm kiếm.
          </Empty>
        ) : (
          <Empty icon={<Monitor />} title="Chưa có máy trạm nào">
            Máy trạm tự đăng ký vào phòng khi Agent kết nối lần đầu.
          </Empty>
        )
      ) : (
        <div className="overflow-x-auto">
          <table className="table-base min-w-[1120px]">
            <thead>
              <tr>
                <th className="w-10">
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    aria-label="Chọn tất cả máy đang hiển thị"
                    onChange={() =>
                      setSelected((prev) => {
                        const next = new Set(prev);
                        if (allVisibleSelected) visible.forEach((c) => next.delete(c.id));
                        else visible.forEach((c) => next.add(c.id));
                        return next;
                      })
                    }
                  />
                </th>
                <th className="w-40">Tên máy</th>
                <th className="w-44">Phòng máy</th>
                <th className="w-32">Trạng thái</th>
                <th className="w-32">IP / MAC</th>
                <th>Cấu hình</th>
                <th className="w-32">Agent / Hoạt động</th>
                {canMove && <th className="w-48">Chuyển phòng</th>}
                <th className="w-20 text-right">
                  <span className="sr-only">Thao tác</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {visible.map((c) => {
                const roomName = c.roomId != null ? roomMap.get(c.roomId)?.roomName : undefined;
                return (
                  <tr key={c.id} className={cx(selected.has(c.id) && 'bg-accent/[0.04]')}>
                    <td>
                      <input type="checkbox" checked={selected.has(c.id)} aria-label={`Chọn ${c.computerName}`} onChange={() => toggleOne(c.id)} />
                    </td>
                    <td>
                      <Link to={`/computers/${c.id}`} className="text-sm font-semibold text-ink hover:text-accent hover:underline">
                        {c.computerName}
                      </Link>
                      {c.windowsUser && <div className="truncate font-mono text-2xs text-muted">{c.windowsUser}</div>}
                    </td>
                    <td>
                      <Badge size="sm" tone="muted">
                        {roomName ?? '—'}
                      </Badge>
                    </td>
                    <td>
                      <StatusPill status={c.status} />
                    </td>
                    <td className="font-mono text-xs">
                      <div>{c.ipAddress || '—'}</div>
                      <div className="text-2xs text-muted">{c.macAddress || '—'}</div>
                    </td>
                    <td className="text-xs text-ink/85">{specsSummary(c.specs) ?? <span className="text-muted">—</span>}</td>
                    <td className="text-xs">
                      <div className="font-mono text-ink/90">{c.agentVersion ? `v${c.agentVersion}` : '—'}</div>
                      <div className="text-2xs text-muted">{c.lastHeartbeat ? fmtAgo(c.lastHeartbeat) : '—'}</div>
                    </td>
                    {canMove && (
                      <td>
                        <select
                          className="field h-8 text-xs disabled:cursor-not-allowed disabled:opacity-50"
                          value=""
                          disabled={c.status === 'IN_EXAM'}
                          title={c.status === 'IN_EXAM' ? `Máy đang thi – chờ ${tm.exam} kết thúc để chuyển phòng` : `Chuyển ${c.computerName} sang phòng khác`}
                          aria-label={`Chuyển ${c.computerName} sang phòng khác`}
                          onChange={(e) => {
                            const targetRoom = rooms.find((r) => r.id === Number(e.target.value));
                            if (targetRoom) setMoving({ targets: [c], targetRoom });
                          }}
                        >
                          <option value="">{c.status === 'IN_EXAM' ? 'Đang thi' : 'Chọn phòng...'}</option>
                          {rooms
                            .filter((r) => r.id !== c.roomId)
                            .map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.roomName}
                              </option>
                            ))}
                        </select>
                      </td>
                    )}
                    <td className="text-right">
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-crit hover:bg-crit/10 hover:text-crit"
                        icon={<Trash2 className="h-3.5 w-3.5" />}
                        disabled={c.status !== 'OFFLINE'}
                        title={c.status !== 'OFFLINE' ? 'Chỉ xóa được máy đang ngoại tuyến' : `Xóa ${c.computerName}`}
                        onClick={() => setDel(c)}
                      >
                        Xóa
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <ConfirmDialog
        open={!!moving}
        title={moving && moving.targets.length > 1 ? `Chuyển ${moving.targets.length} máy sang phòng khác?` : 'Chuyển máy sang phòng khác?'}
        confirmText="Chuyển phòng"
        loading={busy}
        onCancel={() => setMoving(null)}
        onConfirm={move}
      >
        Chuyển <b>{moving?.targets.length === 1 ? moving.targets[0].computerName : `${moving?.targets.length} máy đã chọn`}</b> sang{' '}
        <b>{moving?.targetRoom.roomName}</b>. Máy đang thi hoặc đã thuộc phòng đích sẽ được bỏ qua; chỉ {tm.manager} phụ trách phòng mới thấy và điều khiển
        được.
      </ConfirmDialog>
      <ConfirmDialog open={!!del} danger title="Xóa máy trạm?" confirmText="Xóa" loading={busy} onCancel={() => setDel(null)} onConfirm={remove}>
        Xóa <b>{del?.computerName}</b>
        {del?.macAddress ? ` (${del.macAddress})` : ''} khỏi danh sách. Nếu Agent trên máy này kết nối lại, máy sẽ tự đăng ký lại vào phòng mặc định. Máy đã có
        bài thi được lưu sẽ không xóa được.
      </ConfirmDialog>
      <CommandDialog
        command={bulkCmd?.command ?? null}
        targets={bulkCmd?.targets ?? []}
        onClose={() => setBulkCmd(null)}
        onDone={() => {
          setSelected(new Set());
          void load();
        }}
      />
    </>
  );
}
