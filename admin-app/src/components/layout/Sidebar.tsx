import { Building2, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useEffect } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useExamWatch } from '../../hooks/useRoomFeed';
import { saveSettings } from '../../lib/settings';
import { isAdmin, useAuth } from '../../store/authStore';
import { useComputers } from '../../store/computerStore';
import { useQbank } from '../../store/qbankStore';
import { getTerms, useTerms } from '../../store/termsStore';
import { LogoMark } from '../Logo';
import { RoomPicker } from '../RoomPicker';
import { cx } from '../ui';
import { currentNav, navFor, type NavItem } from './nav';

export const ROLE_LABEL = {
  ROLE_ADMIN: 'Quản trị viên',
  get ROLE_TEACHER() {
    return getTerms().Manager;
  },
};

function RoomSelect({ collapsed, onExpand }: { collapsed: boolean; onExpand: () => void }) {
  const rooms = useComputers((s) => s.rooms);
  const roomsLoaded = useComputers((s) => s.roomsLoaded);
  const roomId = useComputers((s) => s.roomId);
  const admin = isAdmin(useAuth((s) => s.user));
  const room = rooms.find((r) => r.id === roomId);
  // v1.5: không có phòng nào (giảng viên chưa được phân công / chưa tạo phòng).
  const none = roomsLoaded && rooms.length === 0;
  const noneText = admin ? 'Chưa có phòng máy' : 'Chưa được phân công phòng';
  if (collapsed) {
    return (
      <button
        onClick={onExpand}
        title={none ? noneText : room ? `Phòng máy: ${room.roomName} – bấm để đổi phòng` : 'Chọn phòng máy'}
        aria-label={none ? noneText : room ? `Phòng máy: ${room.roomName}. Mở rộng thanh bên để đổi phòng` : 'Chọn phòng máy'}
        className="mx-auto grid h-8 w-8 place-items-center rounded-lg border border-line bg-surface2 text-muted transition-colors hover:border-line-strong hover:text-ink"
      >
        <Building2 className="h-4 w-4" />
      </button>
    );
  }
  return (
    <div data-tour="room">
      <div className="mb-1.5 flex items-center justify-between px-0.5">
        <label className="text-xs font-medium text-muted" htmlFor={none ? undefined : 'room-select'}>
          {admin ? 'Phòng đang giám sát' : 'Phòng máy'}
        </label>
        {admin && (
          <span className="rounded bg-accent/[0.12] px-1.5 py-0.5 text-[11px] font-semibold text-accent" title="Quản trị viên xem và thao tác được tất cả phòng máy">
            Tất cả ({rooms.length})
          </span>
        )}
      </div>
      {none ? (
        <div className="flex items-center gap-2 rounded-lg border border-dashed border-line-strong bg-surface2/60 px-2.5 py-2 text-xs text-muted" role="status">
          <Building2 className="h-4 w-4 shrink-0" />
          <span>{noneText}</span>
        </div>
      ) : (
        <RoomPicker
          id="room-select"
          rooms={rooms}
          value={roomId}
          ariaLabel={admin ? 'Phòng đang giám sát' : 'Phòng máy'}
          onChange={(id) => {
            if (id == null) return;
            useComputers.getState().setRoom(id);
            saveSettings({ lastRoomId: id });
          }}
        />
      )}
      {room && (
        <div className="mt-1 flex items-center justify-between px-0.5 text-2xs text-muted">
          <span className="num">{room.ipSubnet || '—'}</span>
          <span>
            <span className="num">{room.computerCount}</span> máy
          </span>
        </div>
      )}
    </div>
  );
}

export function Sidebar({ collapsed, onToggleCollapse }: { collapsed: boolean; onToggleCollapse: () => void }) {
  const user = useAuth((s) => s.user)!;
  const admin = isAdmin(user);
  useTerms(); // nhãn mục điều hướng đổi theo bộ từ
  const activeExam = useExamWatch((s) => s.exam);
  // v1.17: Server cũ (404 /question-bank) → ẩn mục "Ngân hàng câu hỏi".
  const qbank = useQbank((s) => s.supported);
  const token = useAuth((s) => s.token);
  useEffect(() => {
    if (token) void useQbank.getState().probe();
  }, [token]);
  const items = navFor(admin, qbank);
  // Trang chi tiết (vd. ADMIN mở /exams/5 → "Giám sát đào tạo") vẫn tô sáng mục cha.
  const activeTo = currentNav(useLocation().pathname, admin)?.to;
  // Gom theo nhóm, giữ nguyên thứ tự xuất hiện
  const groups: { name: string; items: NavItem[] }[] = [];
  for (const it of items) {
    const last = groups[groups.length - 1];
    if (last && last.name === it.group) last.items.push(it);
    else groups.push({ name: it.group, items: [it] });
  }

  return (
    <aside
      className={cx(
        'relative flex h-full shrink-0 flex-col border-r border-line bg-surface transition-[width] duration-200 ease-out',
        collapsed ? 'w-[60px]' : 'w-[232px]',
      )}
      data-collapsed={collapsed || undefined}
    >
      {/* Brand + nút thu gọn / mở rộng */}
      <div className={cx('flex h-12 shrink-0 items-center border-b border-line', collapsed ? 'justify-center px-2' : 'gap-2.5 pl-4 pr-2')}>
        {collapsed ? (
          <button
            onClick={onToggleCollapse}
            className="group/brand relative grid h-9 w-9 place-items-center rounded-lg transition-colors hover:bg-surface3/70"
            aria-label="Mở rộng thanh bên"
            title="Mở rộng thanh bên"
          >
            <span className="transition-opacity group-hover/brand:opacity-0">
              <LogoMark size={24} />
            </span>
            <PanelLeftOpen className="absolute h-[18px] w-[18px] text-accent opacity-0 transition-opacity group-hover/brand:opacity-100" />
          </button>
        ) : (
          <>
            <LogoMark size={24} />
            <div className="min-w-0 flex-1 leading-tight">
              <div className="truncate text-sm font-semibold tracking-tight">
                Hybrid LabMaster
              </div>
              <div className={cx('truncate text-2xs', admin ? 'font-medium text-accent' : 'text-muted')}>
                {admin ? 'Quản trị toàn hệ thống' : 'Quản lý phòng máy'}
              </div>
            </div>
            <button
              onClick={onToggleCollapse}
              className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-muted transition-colors hover:bg-surface3/70 hover:text-accent"
              aria-label="Thu gọn thanh bên"
              title="Thu gọn thanh bên"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          </>
        )}
      </div>

      <div className={cx('shrink-0 pt-3', collapsed ? 'px-2' : 'px-3')}>
        <RoomSelect collapsed={collapsed} onExpand={onToggleCollapse} />
      </div>

      {/* Navigation */}
      <nav className={cx('flex-1 overflow-y-auto overflow-x-hidden py-3', collapsed ? 'px-2' : 'px-2')} aria-label="Điều hướng chính">
        {groups.map((g, gi) => (
          <div key={g.name} className={cx(gi > 0 && 'mt-4')}>
            {!collapsed && <div className="mb-1 px-2.5 text-2xs font-medium text-muted/80">{g.name}</div>}
            {collapsed && gi > 0 && <div className="mx-auto mb-2 h-px w-5 bg-line" />}
            <ul className="space-y-px">
              {g.items.map((it) => {
                const badge = it.to === '/exams' && activeExam ? (activeExam.status === 'ENDING' ? 'Thu bài' : 'Đang thi') : null;
                return (
                  <li key={it.to}>
                    <NavLink
                      to={it.to}
                      title={collapsed ? (badge ? `${it.label} · ${badge}` : it.label) : undefined}
                      aria-label={collapsed ? (badge ? `${it.label} (${badge})` : it.label) : undefined}
                      className={({ isActive: navActive }) => {
                        const isActive = navActive || activeTo === it.to;
                        return cx(
                          'group relative flex h-8 items-center rounded-lg text-sm transition-colors duration-100',
                          collapsed ? 'justify-center' : 'gap-2.5 px-2.5',
                          isActive ? 'bg-surface3 font-medium text-ink' : 'text-muted hover:bg-surface3/60 hover:text-ink',
                        );
                      }}
                    >
                      {({ isActive: navActive }) => {
                        const isActive = navActive || activeTo === it.to;
                        return (
                        <>
                          {isActive && (
                            <span className="absolute -left-2 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-accent" />
                          )}
                          <span
                            className={cx(
                              'shrink-0 [&>svg]:h-4 [&>svg]:w-4 [&>svg]:stroke-[1.75]',
                              isActive ? 'text-accent' : 'text-muted group-hover:text-ink',
                            )}
                          >
                            {it.icon}
                          </span>
                          {!collapsed && <span className="truncate">{it.label}</span>}
                          {!collapsed && badge && (
                            <span className="ml-auto inline-flex items-center gap-1 rounded-md bg-ok/[0.14] px-1.5 py-0.5 text-2xs font-medium text-ok">
                              <span className="h-1.5 w-1.5 rounded-full bg-current" />
                              {badge}
                            </span>
                          )}
                          {collapsed && badge && <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-ok ring-2 ring-surface" />}
                        </>
                        );
                      }}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

    </aside>
  );
}
