import { Bell, Check, ChevronDown, ChevronRight, Cpu, HardDrive, KeyRound, LogOut, MemoryStick, Monitor, Moon, Settings, ShieldAlert, Sun, Usb } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useConnection } from '../../api/realtime';
import { fmtAgo, fmtTime, METRIC_LABEL, VIOLATION_LABEL } from '../../lib/format';
import type { ThemePref } from '../../lib/settings';
import { THEME_LABEL, useTheme } from '../../lib/theme';
import { usbClassLabel, usbDeviceName } from '../../lib/usb';
import { mergeFeed, useAlerts } from '../../store/alertStore';
import { ChangePasswordDialog } from '../ChangePasswordDialog';
import { MessagesButton } from '../Conversation';
import { isAdmin, useAuth } from '../../store/authStore';
import { useTerms } from '../../store/termsStore';
import { Avatar, IconButton, LiveDot, cx, useDismiss, type Tone } from '../ui';
import { crumbHref, currentNav, detailLabel } from './nav';
import { ROLE_LABEL } from './Sidebar';

/** Trạng thái kết nối realtime: Đã kết nối / Đang kết nối lại / Mất kết nối. */
export function useConnectionView(): { tone: Tone; label: string; detail: string } {
  const { state, since } = useConnection();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (state === 'connected') return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [state]);
  const secs = Math.max(0, Math.round((now - since) / 1000));
  if (state === 'connected') return { tone: 'ok', label: 'Đã kết nối', detail: 'Kết nối realtime tới máy chủ ổn định' };
  if (state === 'connecting' && secs < 4) return { tone: 'warn', label: 'Đang kết nối', detail: 'Đang mở kết nối realtime...' };
  if (state === 'reconnecting' && secs < 15)
    return { tone: 'warn', label: 'Đang kết nối lại', detail: `Mất kết nối ${secs} giây, đang thử lại mỗi 3 giây` };
  return { tone: 'crit', label: 'Mất kết nối', detail: `Không kết nối được máy chủ (${secs} giây), đang thử lại` };
}

function ConnectionPill() {
  const v = useConnectionView();
  return (
    <div
      className={cx(
        'mr-1 hidden h-7 items-center gap-2 rounded-md px-2 text-xs md:flex',
        'border font-medium',
        v.tone === 'ok' ? 'border-ok/30 bg-ok/[0.06] text-ok' : v.tone === 'warn' ? 'border-warn/30 bg-warn/[0.08] text-warn' : 'border-crit/35 bg-crit/[0.08] text-crit',
      )}
      title={v.detail}
    >
      <LiveDot tone={v.tone} pulse={v.tone !== 'ok'} size={6} />
      {v.label}
    </div>
  );
}

const THEME_ICON: Record<ThemePref, React.ReactNode> = {
  dark: <Moon className="h-4 w-4" />,
  light: <Sun className="h-4 w-4" />,
  system: <Monitor className="h-4 w-4" />,
};

function ThemeMenu() {
  const { pref, resolved, setPref } = useTheme();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);
  return (
    <div className="relative" ref={ref}>
      <IconButton onClick={() => setOpen((o) => !o)} active={open} aria-label="Giao diện" title={`Giao diện: ${THEME_LABEL[pref]}`}>
        {resolved === 'light' ? <Sun className="h-[17px] w-[17px]" /> : <Moon className="h-[17px] w-[17px]" />}
      </IconButton>
      {open && (
        <div className="card absolute right-0 top-10 z-40 w-48 animate-fadeIn overflow-hidden p-1 shadow-pop" role="menu">
          <div className="eyebrow px-2.5 pb-1 pt-1.5">Giao diện</div>
          {(['dark', 'light', 'system'] as ThemePref[]).map((p) => (
            <button
              key={p}
              role="menuitemradio"
              aria-checked={pref === p}
              onClick={() => {
                setPref(p);
                setOpen(false);
              }}
              className={cx(
                'flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm transition-colors hover:bg-surface3/70',
                'text-ink',
              )}
            >
              <span className={pref === p ? 'text-accent' : 'text-muted'}>{THEME_ICON[p]}</span>
              {THEME_LABEL[p]}
              {pref === p && <Check className="ml-auto h-4 w-4" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const BELL_METRIC_ICON = { CPU: <Cpu className="h-4 w-4" />, RAM: <MemoryStick className="h-4 w-4" />, DISK: <HardDrive className="h-4 w-4" /> };

/** Chuông: vi phạm ca thi + cảnh báo tài nguyên (v1.3) nhận trong phiên (alertStore). */
function AlertBell() {
  const t = useTerms();
  const history = useAlerts((s) => s.history);
  const resource = useAlerts((s) => s.resource);
  const usb = useAlerts((s) => s.usb);
  const unread = useAlerts((s) => s.unread);
  const feed = useMemo(() => mergeFeed(history, resource, 30, usb), [history, resource, usb]);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);
  const go = (to: string) => {
    setOpen(false);
    navigate(to);
  };
  return (
    <div className="relative" ref={ref}>
      <IconButton
        onClick={() => {
          setOpen((o) => !o);
          useAlerts.getState().markRead();
        }}
        active={open}
        aria-label={unread ? `Cảnh báo – ${unread} mục chưa xem` : 'Cảnh báo'}
        aria-haspopup="menu"
        aria-expanded={open}
        title="Cảnh báo"
        className="xl:flex xl:w-auto xl:items-center xl:gap-1.5 xl:px-2"
      >
        <Bell className="h-[17px] w-[17px]" />
        <span className="hidden text-xs font-medium xl:inline">Cảnh báo</span>
        {unread > 0 && (
          // Có nhãn chữ (≥ 1280 px) → số nằm sau chữ, không đè lên chữ
          <span className="num absolute -right-0.5 -top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-crit px-1 text-xs font-semibold leading-none text-white ring-2 ring-surface xl:static xl:ring-0">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </IconButton>
      {open && (
        <div className="card absolute right-0 top-10 z-40 w-[380px] animate-fadeIn overflow-hidden shadow-pop" role="menu">
          <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
            <div>
              <div className="text-sm font-semibold">Cảnh báo</div>
              <div className="text-2xs text-muted">Vi phạm {t.exam}, máy trạm quá tải CPU / RAM / ổ đĩa, cắm thiết bị USB</div>
            </div>
            <span className="num rounded-md bg-surface3 px-1.5 py-0.5 text-2xs text-muted">{history.length + resource.length + usb.length}</span>
          </div>
          {feed.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
              <span className="grid h-9 w-9 place-items-center rounded-lg border border-line bg-surface2 text-ok">
                <Check className="h-5 w-5" />
              </span>
              <div className="text-sm font-semibold">Chưa có cảnh báo</div>
              <div className="text-xs text-muted">Vi phạm trong {t.exam} (kèm còi báo động) và máy trạm quá tải CPU / RAM / ổ đĩa sẽ hiện ở đây.</div>
            </div>
          ) : (
            <ul className="max-h-[400px] divide-y divide-line overflow-y-auto">
              {feed.map((a) =>
                a.kind === 'usb' ? (
                  <li key={a.key}>
                    <button className="flex w-full items-start gap-3 px-4 py-3 text-left transition hover:bg-surface2/70" onClick={() => go('/alerts?tab=usb')}>
                      <span
                        className={cx(
                          'mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-md border border-line bg-surface2',
                          a.event.severity === 'CRIT' ? 'text-crit' : 'text-warn',
                        )}
                      >
                        <Usb className="h-4 w-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-2">
                          <span className="truncate text-sm font-semibold first-letter:uppercase">Cắm {usbClassLabel(a.event.deviceClass)}</span>
                          <span className="num shrink-0 text-2xs text-muted">{fmtTime(a.event.at)}</span>
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-muted">
                          <span className="font-mono text-ink/85">{a.event.computerName}</span>
                          {a.event.name ? ` · ${usbDeviceName(a.event.name)}` : ''} · {fmtAgo(new Date(a.receivedAt).toISOString())}
                        </span>
                      </span>
                    </button>
                  </li>
                ) : a.kind === 'exam' ? (
                  <li key={a.key}>
                    <button className="flex w-full items-start gap-3 px-4 py-3 text-left transition hover:bg-surface2/70" onClick={() => go(`/exams/${a.examId}`)}>
                      <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-md border border-line bg-surface2 text-crit">
                        <ShieldAlert className="h-4 w-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-2">
                          <span className="truncate text-sm font-semibold">{VIOLATION_LABEL[a.violationType] ?? a.violationType}</span>
                          <span className="num shrink-0 text-2xs text-muted">{fmtTime(a.detectedAt)}</span>
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-muted">
                          <span className="font-mono text-ink/85">{a.computerName}</span>
                          {a.details ? ` · ${a.details}` : ''} · {fmtAgo(new Date(a.receivedAt).toISOString())}
                        </span>
                      </span>
                    </button>
                  </li>
                ) : (
                  <li key={a.key}>
                    <button className="flex w-full items-start gap-3 px-4 py-3 text-left transition hover:bg-surface2/70" onClick={() => go(`/computers/${a.alert.computerId}`)}>
                      <span
                        className={cx(
                          'mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-md border border-line bg-surface2',
                          a.alert.status === 'OPEN' ? 'text-warn' : 'text-muted',
                        )}
                      >
                        {BELL_METRIC_ICON[a.alert.metric]}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-2">
                          <span className="truncate text-sm font-semibold">
                            {METRIC_LABEL[a.alert.metric]} vượt ngưỡng <span className="num">{a.alert.thresholdPercent}%</span>
                          </span>
                          <span className="num shrink-0 text-2xs text-muted">{fmtTime(a.alert.startedAt)}</span>
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-muted">
                          <span className="font-mono text-ink/85">{a.alert.computerName}</span> · {a.alert.status === 'OPEN' ? 'lúc mở' : 'đỉnh'} <span className="num">{a.alert.peakPercent.toFixed(1)}%</span> ·{' '}
                          {a.alert.status === 'OPEN' ? (a.alert.acknowledgedBy ? `${a.alert.acknowledgedBy} đã xác nhận` : 'đang mở') : 'đã trở lại bình thường'}
                        </span>
                      </span>
                    </button>
                  </li>
                ),
              )}
            </ul>
          )}
          <button
            onClick={() => go('/alerts')}
            className="block w-full border-t border-line px-4 py-2 text-center text-xs font-medium text-accent transition-colors hover:bg-surface2"
          >
            Xem tất cả cảnh báo tài nguyên →
          </button>
        </div>
      )}
    </div>
  );
}

function UserMenu() {
  const user = useAuth((s) => s.user)!;
  useTerms(); // ROLE_LABEL.ROLE_TEACHER đổi theo bộ từ
  const [open, setOpen] = useState(false);
  const [pw, setPw] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);
  const item = 'flex w-full items-center gap-2.5 px-3 py-2 text-sm transition-colors hover:bg-surface3/70';
  return (
    <div className="relative ml-1" ref={ref}>
      <button
        ref={trigger}
        onClick={() => setOpen((m) => !m)}
        className={cx('flex items-center gap-2 rounded-lg p-1 pr-1.5 transition-colors hover:bg-surface3/70', open && 'bg-surface3/70')}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Tài khoản: ${user.fullName} (${ROLE_LABEL[user.role]})`}
        title="Tài khoản"
      >
        <Avatar name={user.fullName} size={28} />
        <span className="hidden text-left leading-tight md:block">
          <span className="block max-w-[160px] truncate text-xs font-medium">{user.fullName}</span>
          <span className="block max-w-[160px] truncate text-2xs text-muted">{ROLE_LABEL[user.role]}</span>
        </span>
        <ChevronDown className={cx('h-3.5 w-3.5 text-muted transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="card absolute right-0 top-10 z-40 w-60 animate-fadeIn overflow-hidden shadow-pop" role="menu">
          <div className="flex items-center gap-3 border-b border-line px-3 py-2.5">
            <Avatar name={user.fullName} size={36} />
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold">{user.fullName}</div>
              <div className="truncate text-xs text-muted">
                @{user.username} · {ROLE_LABEL[user.role]}
              </div>
            </div>
          </div>
          <div className="py-1">
            <Link to="/settings" onClick={close} className={item} role="menuitem">
              <Settings className="h-4 w-4 text-muted" />
              Cài đặt
            </Link>
            <button
              onClick={() => {
                setOpen(false);
                setPw(true);
              }}
              className={cx(item, 'text-left')}
              role="menuitem"
            >
              <KeyRound className="h-4 w-4 text-muted" />
              Đổi mật khẩu
            </button>
          </div>
          <button
            onClick={() => useAuth.getState().logout('manual')}
            className={cx(item, 'border-t border-line text-left text-crit hover:bg-crit/[0.08]')}
            role="menuitem"
          >
            <LogOut className="h-4 w-4" />
            Đăng xuất
          </button>
        </div>
      )}
      <ChangePasswordDialog
        open={pw}
        onClose={() => {
          setPw(false);
          // Mục menu đã đóng cùng menu → trả focus về nút tài khoản.
          setTimeout(() => trigger.current?.focus(), 0);
        }}
      />
    </div>
  );
}

export function Header() {
  const loc = useLocation();
  const admin = isAdmin(useAuth((s) => s.user));
  useTerms(); // breadcrumb trang chi tiết đổi theo bộ từ
  const cur = currentNav(loc.pathname, admin);
  const detail = cur ? detailLabel(loc.pathname) : null;
  return (
    <header className="relative z-20 flex h-12 shrink-0 items-center gap-3 border-b border-line bg-surface px-5 lg:px-7">
      <nav className="flex min-w-0 items-center gap-2 text-sm" aria-label="Breadcrumb">
        {admin && (
          <span className="hidden rounded-md border border-accent/30 bg-accent/[0.1] px-1.5 py-0.5 text-xs font-semibold uppercase tracking-wide text-accent sm:inline-flex">
            Admin
          </span>
        )}
        <span className="hidden text-muted sm:inline">{cur?.group ?? 'LabMaster'}</span>
        {cur && <ChevronRight className="hidden h-3.5 w-3.5 text-muted/50 sm:block" />}
        {cur &&
          (detail ? (
            <Link to={crumbHref(loc.pathname, admin) ?? cur.to} className="truncate font-medium text-muted transition-colors hover:text-ink" title={`Quay lại ${cur.label}`}>
              {cur.label}
            </Link>
          ) : (
            <span className="truncate font-medium text-ink" aria-current="page">
              {cur.label}
            </span>
          ))}
        {detail && (
          <>
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted/50" />
            <span className="truncate font-medium" aria-current="page">
              {detail}
            </span>
          </>
        )}
      </nav>

      <div className="ml-auto flex items-center gap-1">
        <button
          type="button"
          onClick={() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }))}
          className="mr-1 hidden h-8 items-center gap-2 rounded-lg border border-line px-2.5 text-xs text-muted transition-colors hover:border-line-strong hover:text-ink md:inline-flex"
          title="Bảng lệnh nhanh: chuyển trang, khóa / mở khóa máy… bằng bàn phím"
        >
          Lệnh nhanh
          <kbd className="rounded border border-line px-1 font-mono text-xs">Ctrl K</kbd>
        </button>
        {/* v1.22: minh bạch – app giảng viên đang gửi ảnh màn hình cho quản trị viên (chỉ trong Electron) */}
        {!admin && typeof window !== 'undefined' && window.labmaster?.captureStaffScreen && (
          <span
            className="hidden items-center gap-1 rounded-full px-2 py-1 text-xs text-muted lg:inline-flex"
            title="Khi bạn đăng nhập trên máy tính, quản trị viên có thể xem màn hình máy này (ảnh cập nhật mỗi 5 giây)."
          >
            <Monitor className="h-3.5 w-3.5" aria-hidden />
            QTV xem được màn hình
          </span>
        )}
        <ConnectionPill />
        <ThemeMenu />
        <MessagesButton />
        <AlertBell />
        <UserMenu />
      </div>
    </header>
  );
}
