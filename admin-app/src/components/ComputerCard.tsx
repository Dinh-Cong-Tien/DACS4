import { Ban, Info, ListTree, Lock, MessageSquareText, MonitorPlay, MoreHorizontal, Power, Presentation, RotateCcw, Unlock, WifiOff, XCircle, Zap } from 'lucide-react';
import { Link } from 'react-router-dom';
import { memo, useCallback, useRef, useState } from 'react';
import { api } from '../api/endpoints';
import { errorMessage } from '../api/http';
import type { CommandType, Computer } from '../api/types';
import { fmtClock } from '../lib/commandSummary';
import { fmtAgo } from '../lib/format';
import { useAnySeated, usePersonAt } from '../store/roomExtrasStore';
import { useTerms } from '../store/termsStore';
import { ScreenThumb } from './ScreenThumb';
import { StatusPill } from './StatusPill';
import { cx, Meter, toast, useDismiss } from './ui';

interface Props {
  c: Computer;
  selected: boolean;
  violation: boolean;
  admin: boolean;
  /** Lưới giám sát màn hình đang bật → hiện ô ảnh 16:9 ở đầu thẻ. */
  showScreen?: boolean;
  onToggle: (id: number, shift: boolean) => void;
  onRemote: (c: Computer) => void;
  onLockToggle: (c: Computer) => void;
  onProcesses: (c: Computer) => void;
  onMessage: (c: Computer) => void;
  onCommand: (c: Computer, command: CommandType) => void;
  /** Wake-on-LAN (v1.3) – chỉ hiện với máy ngoại tuyến. */
  onWake: (c: Computer) => void;
  /** v1.6 F1: "Trình chiếu màn hình máy này". */
  onShowcase?: (c: Computer) => void;
  /** v1.6 F5: vừa bị chặn ứng dụng (10 phút) → badge vàng. */
  blocked?: boolean;
}

export type ComputerHandlers = Pick<Props, 'onRemote' | 'onLockToggle' | 'onProcesses' | 'onMessage' | 'onCommand' | 'onWake' | 'onShowcase'>;

function Action({
  icon,
  label,
  onClick,
  disabled,
  title,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      disabled={disabled}
      title={title}
      className="flex h-9 min-w-0 flex-auto items-center justify-center gap-1 whitespace-nowrap px-1 text-xs font-medium text-muted transition-colors hover:bg-surface3/70 hover:text-ink disabled:cursor-not-allowed disabled:text-muted/40 disabled:hover:bg-transparent [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:shrink-0"
    >
      {icon}
      {label}
    </button>
  );
}

export function MenuItem({ icon, children, onClick, disabled, danger, title }: { icon: React.ReactNode; children: React.ReactNode; onClick: (e: React.MouseEvent) => void; disabled?: boolean; danger?: boolean; title?: string }) {
  return (
    <button
      role="menuitem"
      disabled={disabled}
      title={title}
      onClick={onClick}
      className={cx(
        'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition disabled:cursor-not-allowed disabled:opacity-40 [&>svg]:h-4 [&>svg]:w-4',
        danger ? 'text-crit hover:bg-crit/[0.08]' : 'text-ink hover:bg-surface3/70',
      )}
    >
      {icon}
      {children}
    </button>
  );
}

/** v1.6 F5: badge vàng "Chặn ứng dụng" (bị chặn trong 10 phút gần nhất). */
export function BlockedBadge({ compact }: { compact?: boolean }) {
  return (
    <span
      title="Máy này có ứng dụng bị chặn trong 10 phút gần đây – xem chi tiết ở Nhật ký chặn"
      aria-label={compact ? 'Vừa bị chặn ứng dụng' : undefined}
      className={cx(
        'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-warn/30 bg-warn/[0.12] text-2xs font-medium text-warn',
        compact ? 'h-4 w-4 justify-center [&>svg]:h-2.5 [&>svg]:w-2.5' : 'h-[18px] px-1.5',
      )}
    >
      <Ban className="h-3 w-3" />
      {!compact && 'Chặn ứng dụng'}
    </span>
  );
}

/** v1.7: hủy lệnh khởi động lại / tắt máy đang đếm ngược (ADMIN). */
async function cancelPowerOf(c: Computer) {
  try {
    const r = await api.cancelPower([c.id]);
    if (r.dispatched.length) toast('success', 'Đã hủy lệnh', `${c.computerName} sẽ không ${c.pendingPower?.action === 'REBOOT' ? 'khởi động lại' : 'tắt'}.`);
    else toast('error', 'Không hủy được lệnh', `${c.computerName} đã ngoại tuyến (có thể đã tắt).`);
  } catch (e) {
    toast('error', 'Không hủy được lệnh', errorMessage(e));
  }
}

/**
 * v1.7: dòng nhỏ dưới nhãn trạng thái – khóa có thời hạn ("Mở lúc 09:35") hoặc lệnh nguồn đang đếm ngược
 * ("Tắt lúc 09:31:05", đỏ). Không có gì → không chiếm chỗ.
 */
/**
 * v1.8.4: nút Khóa / Mở khóa – máy đang khóa, hoặc máy đang tắt đã được ra lệnh khóa (sẽ khóa khi bật) → "Mở khóa"
 * (với máy tắt = hủy hẹn khóa). Dùng chung cho thẻ, menu và trang Giám sát.
 */
export function isLockOn(c: Computer): boolean {
  return c.status === 'LOCKED' || (c.status === 'OFFLINE' && !!c.lockRequested);
}

function TimerChip({ c }: { c: Computer }) {
  if (c.pendingPower) {
    const reboot = c.pendingPower.action === 'REBOOT';
    return (
      <span className="num text-[10px] font-medium leading-3 text-crit" title={`Máy sẽ ${reboot ? 'khởi động lại' : 'tắt'} lúc ${fmtClock(c.pendingPower.executeAt, true)} – quản trị viên có thể hủy trong menu …`}>
        {reboot ? 'Khởi động lại' : 'Tắt'} {fmtClock(c.pendingPower.executeAt)}
      </span>
    );
  }
  if (c.status === 'OFFLINE' && c.lockRequested) {
    return (
      <span className="text-[10px] font-medium leading-3 text-warn" title="Đã ra lệnh khóa khi máy đang tắt – máy sẽ bị khóa ngay khi bật lên. Bấm Mở khóa để hủy.">
        Sẽ khóa khi bật
      </span>
    );
  }
  if (c.status === 'LOCKED' && c.autoUnlockAt) {
    return (
      <span className="num text-[10px] leading-3 text-warn" title={`Khóa có thời hạn – máy chủ tự mở khóa lúc ${fmtClock(c.autoUnlockAt, true)}`}>
        Mở lúc {fmtClock(c.autoUnlockAt)}
      </span>
    );
  }
  return null;
}

/**
 * Các mục menu hành động của 1 máy – dùng chung cho menu "…" của thẻ máy và ô sơ đồ phòng (v1.6 F2).
 * `full` = thêm Điều khiển / Khóa / Tiến trình ở đầu (ô sơ đồ không có hàng nút như thẻ).
 */
export function ComputerMenuItems({
  c,
  admin,
  handlers,
  close,
  full,
}: {
  c: Computer;
  admin: boolean;
  handlers: ComputerHandlers;
  close: () => void;
  full?: boolean;
}) {
  const t = useTerms();
  const offline = c.status === 'OFFLINE';
  const inExam = c.status === 'IN_EXAM';
  const locked = isLockOn(c); // v1.8.4: máy tắt đã hẹn khóa cũng tính là đang khóa → nút Mở khóa (hủy hẹn)
  const pick = (fn: () => void) => (e: React.MouseEvent) => {
    e.stopPropagation();
    close();
    fn();
  };
  const showcaseTitle = offline
    ? 'Máy đang ngoại tuyến'
    : inExam
      ? `Máy đang trong ${t.exam}`
      : locked
        ? 'Máy đang bị khóa – mở khóa trước'
        : 'Phát màn hình máy này tới các máy khác trong phòng';
  const powerTitle = offline ? 'Máy đang ngoại tuyến' : inExam ? `Máy đang trong ${t.exam}` : undefined;
  return (
    <>
      {full && (
        <>
          <MenuItem icon={<MonitorPlay />} onClick={pick(() => handlers.onRemote(c))} disabled={offline} title={offline ? 'Máy đang ngoại tuyến' : undefined}>
            Điều khiển
          </MenuItem>
          <MenuItem
            icon={locked ? <Unlock /> : <Lock />}
            onClick={pick(() => handlers.onLockToggle(c))}
            disabled={inExam}
            title={inExam ? `Máy đang trong ${t.exam} (Kiosk đã khóa)` : offline ? 'Máy ngoại tuyến: lệnh được ghi nhớ và áp dụng khi máy kết nối lại' : undefined}
          >
            {locked ? 'Mở khóa' : 'Khóa'}
          </MenuItem>
          <MenuItem icon={<ListTree />} onClick={pick(() => handlers.onProcesses(c))} disabled={offline} title={offline ? 'Máy đang ngoại tuyến' : undefined}>
            Tiến trình
          </MenuItem>
          <div className="my-1 h-px bg-line" />
        </>
      )}
      <Link
        to={`/computers/${c.id}`}
        role="menuitem"
        onClick={(e) => e.stopPropagation()}
        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-ink transition hover:bg-surface3/70 [&>svg]:h-4 [&>svg]:w-4"
      >
        <Info />
        Chi tiết &amp; biểu đồ
      </Link>
      {offline && (
        <MenuItem icon={<Zap />} onClick={pick(() => handlers.onWake(c))} title="Gửi gói Wake-on-LAN để bật máy từ xa">
          Bật máy (Wake-on-LAN)
        </MenuItem>
      )}
      <div className="my-1 h-px bg-line" />
      <MenuItem icon={<MessageSquareText />} onClick={pick(() => handlers.onMessage(c))} disabled={offline} title={offline ? 'Máy đang ngoại tuyến' : undefined}>
        Gửi tin nhắn
      </MenuItem>
      {handlers.onShowcase && (
        <MenuItem icon={<Presentation />} onClick={pick(() => handlers.onShowcase!(c))} disabled={c.status !== 'ONLINE'} title={showcaseTitle}>
          Trình chiếu màn hình máy này
        </MenuItem>
      )}
      {admin && (
        <>
          <div className="my-1 h-px bg-line" />
          <MenuItem icon={<RotateCcw />} onClick={pick(() => handlers.onCommand(c, 'REBOOT'))} disabled={offline || inExam} title={powerTitle}>
            Khởi động lại
          </MenuItem>
          <MenuItem danger icon={<Power />} onClick={pick(() => handlers.onCommand(c, 'SHUTDOWN'))} disabled={offline || inExam} title={powerTitle}>
            Tắt máy
          </MenuItem>
          {c.pendingPower && (
            <MenuItem icon={<XCircle />} onClick={pick(() => void cancelPowerOf(c))} title="Gửi lệnh hủy tới máy (shutdown /a)">
              Hủy lệnh {c.pendingPower.action === 'REBOOT' ? 'khởi động lại' : 'tắt máy'}
            </MenuItem>
          )}
        </>
      )}
    </>
  );
}

export const ComputerCard = memo(function ComputerCard({
  c,
  selected,
  violation,
  admin,
  showScreen,
  onToggle,
  onRemote,
  onLockToggle,
  onProcesses,
  onMessage,
  onCommand,
  onWake,
  onShowcase,
  blocked,
}: Props) {
  const offline = c.status === 'OFFLINE';
  const inExam = c.status === 'IN_EXAM';
  const locked = isLockOn(c); // v1.8.4: máy tắt đã hẹn khóa cũng tính là đang khóa → nút Mở khóa (hủy hẹn)
  const t = useTerms();
  const person = usePersonAt(c.id);
  const anySeated = useAnySeated();
  const m = c.latestMetrics;
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const closeMenu = useCallback(() => setMenu(false), []);
  useDismiss(menuRef, menu, closeMenu);

  return (
    <div
      onClick={(e) => onToggle(c.id, e.shiftKey)}
      className={cx(
        'card group relative flex cursor-default flex-col rounded-xl border transition-[border-color,box-shadow] duration-150',
        violation
          ? 'animate-alarm border-crit'
          : selected
            ? 'border-accent shadow-glow'
            : 'border-line hover:border-line-strong',
        menu && 'z-20',
      )}
    >
      {/* Vạch màu trên đầu thẻ chỉ cho trạng thái cần chú ý (máy bình thường không tô màu) */}
      {!offline && (violation || c.status === 'LOCKED' || inExam) && (
        <span
          className={cx(
            'pointer-events-none absolute inset-x-0 top-0 z-[1] h-[2px] rounded-t-xl',
            violation ? 'bg-crit' : c.status === 'LOCKED' ? 'bg-warn' : 'bg-info',
          )}
        />
      )}
      {showScreen && <ScreenThumb id={c.id} name={c.computerName} status={c.status} onOpen={() => onRemote(c)} />}

      <div className="flex items-start gap-2.5 px-3.5 pt-3">
        <input
          type="checkbox"
          checked={selected}
          onChange={() => {}}
          onClick={(e) => {
            e.stopPropagation();
            onToggle(c.id, e.shiftKey);
          }}
          className={cx('mt-[3px]', !selected && 'opacity-40 transition-opacity group-hover:opacity-100')}
          aria-label={`Chọn ${c.computerName}`}
        />
        <div className="min-w-0 flex-1">
          <Link
            to={`/computers/${c.id}`}
            onClick={(e) => e.stopPropagation()}
            title={`Xem chi tiết và biểu đồ của ${c.computerName}`}
            className={cx('block truncate text-[13px] font-semibold leading-5 underline-offset-4 hover:text-accent hover:underline', offline && 'text-muted')}
          >
            {c.computerName}
          </Link>
          <div className="num truncate text-2xs text-muted">{c.ipAddress}</div>
          {/* v1.8: người đang ngồi máy (đã vào buổi); có người ở bất kỳ máy nào → mọi thẻ chừa dòng này để thẳng hàng */}
          {person ? (
            <div className="truncate text-2xs font-medium text-ink/85" title={`${person.fullName} · ${t.userCode} ${person.studentCode}`}>
              {person.fullName}
            </div>
          ) : (
            anySeated && <div className="h-4" aria-hidden />
          )}
        </div>
        {/* Huy hiệu "vừa bị chặn ứng dụng" dạng biểu tượng dưới nhãn trạng thái: cột không rộng thêm → IP không bị cắt ở thẻ hẹp,
            chiều cao đầu thẻ không đổi → các thanh chỉ số vẫn thẳng hàng giữa các thẻ. */}
        <div className="flex shrink-0 flex-col items-end gap-0.5">
          <StatusPill status={c.status} violation={violation} />
          {blocked && <BlockedBadge compact />}
          <TimerChip c={c} />
        </div>
      </div>

      <div className="px-3.5 pb-3 pt-2.5">
        {offline ? (
          <div className="flex h-[60px] items-center gap-2.5 rounded-lg border border-dashed border-line bg-surface2/50 px-3 text-xs text-muted">
            <WifiOff className="h-4 w-4 shrink-0" />
            <div className="min-w-0 flex-1">
              {c.lastHeartbeat ? (
                <>
                  <div className="text-2xs">Kết nối lần cuối</div>
                  <div className="truncate font-medium text-ink/80">{fmtAgo(c.lastHeartbeat)}</div>
                </>
              ) : (
                <div className="font-medium text-ink/80">Chưa từng kết nối</div>
              )}
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onWake(c);
              }}
              title="Gửi gói Wake-on-LAN để bật máy từ xa"
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-line-strong/70 px-2 text-2xs font-medium text-ink/85 transition-colors hover:border-accent/50 hover:text-accent"
            >
              <Zap className="h-3 w-3" />
              Bật máy
            </button>
          </div>
        ) : (
          <div className="flex h-[60px] flex-col justify-center gap-1.5">
            <Meter label="CPU" value={m?.cpuPercent} />
            <Meter label="RAM" value={m?.ramPercent} warnAt={90} />
            <Meter label="Đĩa" value={m?.diskPercent} warnAt={90} />
          </div>
        )}
      </div>

      <div className="mt-auto flex items-stretch divide-x divide-line border-t border-line">
        <Action
          icon={<MonitorPlay />}
          label="Điều khiển"
          onClick={() => onRemote(c)}
          disabled={offline}
          title={offline ? 'Máy đang ngoại tuyến' : 'Xem và điều khiển màn hình'}
        />
        <Action
          icon={locked ? <Unlock /> : <Lock />}
          label={locked ? 'Mở khóa' : 'Khóa'}
          onClick={() => onLockToggle(c)}
          disabled={inExam}
          title={
            inExam
              ? `Máy đang trong ${t.exam} (Kiosk đã khóa)`
              : offline
                ? 'Máy ngoại tuyến: lệnh được ghi nhớ và áp dụng khi máy kết nối lại'
                : locked
                  ? 'Mở khóa màn hình máy này'
                  : 'Khóa màn hình máy này'
          }
        />
        <Action
          icon={<ListTree />}
          label="Tiến trình"
          onClick={() => onProcesses(c)}
          disabled={offline}
          title={offline ? 'Máy đang ngoại tuyến' : 'Xem và tắt tiến trình đang chạy'}
        />
        <div className="relative" ref={menuRef}>
          <button
            onClick={(e) => {
              e.stopPropagation();
              setMenu((x) => !x);
            }}
            title="Thao tác khác"
            aria-label={`Thao tác khác cho ${c.computerName}`}
            aria-haspopup="menu"
            aria-expanded={menu}
            className={cx('grid h-9 w-8 shrink-0 place-items-center rounded-br-xl text-muted transition-colors hover:bg-surface3/70 hover:text-ink', menu && 'bg-surface3 text-ink')}
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>
          {menu && (
            <div
              className="card absolute right-0 top-full z-30 mt-1 w-60 animate-fadeIn p-1 shadow-pop"
              role="menu"
              onClick={(e) => e.stopPropagation()}
            >
              <ComputerMenuItems
                c={c}
                admin={admin}
                handlers={{ onRemote, onLockToggle, onProcesses, onMessage, onCommand, onWake, onShowcase }}
                close={closeMenu}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
});
