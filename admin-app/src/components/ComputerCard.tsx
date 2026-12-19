import { AppWindow, Ban, FileUp, Hand, Info, ListTree, Lock, LogOut, MessageSquareText, MessagesSquare, MonitorPlay, MoreHorizontal, Power, Presentation, RotateCcw, ShieldCheck, Unlock, Usb, WifiOff, XCircle, Zap } from 'lucide-react';
import { Link } from 'react-router-dom';
import { memo, useCallback, useRef, useState } from 'react';
import { api } from '../api/endpoints';
import { errorMessage } from '../api/http';
import type { CommandType, Computer } from '../api/types';
import { fmtClock } from '../lib/commandSummary';
import { activeAppLine, appsOf, friendlyAppName, idleMinutes } from '../lib/appNames';
import { useWatchList, watchHit } from '../lib/appWatch';
import { fmtAgo, fmtTime, powerText } from '../lib/format';
import { openLaunch, openSendFile } from './ClassroomActionDialogs';
import type { UsbMark } from '../lib/usb';
import { useAnySeated, useAppExceptionOf, usePersonAt } from '../store/roomExtrasStore';
import { exceptionLabel } from '../lib/appPolicy';
import { openConversation, useHandOf, useUnreadOf } from '../store/conversationStore';
import { useTerms } from '../store/termsStore';
import { useAlerts, useRiskOf, type RiskMark } from '../store/alertStore';
import { useExamWatch } from '../hooks/useRoomFeed';
import { RISK_CLASS, RISK_LEVEL_LABEL } from '../lib/integrity';
import { ScreenThumb } from './ScreenThumb';
import { StatusPill } from './StatusPill';
import { cx, Meter, MiddleTruncate, toast, useDismiss } from './ui';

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
  /** v1.12: vừa cắm thiết bị USB (10 phút) → huy hiệu vàng / đỏ. */
  usb?: UsbMark | null;
  /** v1.12: có máy nào trong phòng báo ứng dụng đang dùng → mọi thẻ chừa dòng "▶ ứng dụng" để thẳng hàng. */
  activityRow?: boolean;
  /** FT-10: thẻ đang giữ điểm Tab của lưới (roving tabindex) – chỉ 1 thẻ có tabIndex=0. */
  tabStop?: boolean;
}

export type ComputerHandlers = Pick<Props, 'onRemote' | 'onLockToggle' | 'onProcesses' | 'onMessage' | 'onCommand' | 'onWake' | 'onShowcase'>;

function Action({
  icon,
  label,
  onClick,
  disabled,
  title,
  compact,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  title?: string;
  /** Chỉ icon (nút phụ hiện khi rê chuột) – thẻ 250 px không đủ chỗ cho 3 nhãn chữ. */
  compact?: boolean;
}) {
  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      disabled={disabled}
      title={compact ? `${label} – ${title ?? ''}`.replace(/ – $/, '') : title}
      aria-label={compact ? label : undefined}
      className={cx(compact ? 'w-9 shrink-0' : 'min-w-0 flex-auto', "flex h-9 items-center justify-center gap-1 whitespace-nowrap px-1 text-xs font-medium text-muted transition-colors hover:bg-surface3/70 hover:text-ink disabled:cursor-not-allowed disabled:text-muted/40 disabled:hover:bg-transparent [&>svg]:h-3.5 [&>svg]:w-3.5 [&>svg]:shrink-0")}
    >
      {icon}
      {!compact && label}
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

/**
 * Thứ bậc thị giác: thẻ máy chỉ hiện tối đa {@link MAX_CARD_BADGES} huy hiệu theo mức quan trọng (giơ tay → rủi ro → USB →
 * bị chặn → ngoại lệ → rảnh); phần còn lại gộp thành "+N" (rê chuột xem đủ). Trước đây 1 máy có thể mang 6 huy hiệu xếp dọc
 * làm thẻ cao lệch và cái quan trọng bị chìm.
 */
export const MAX_CARD_BADGES = 1;
type CardBadge = { key: string; label: string; node: React.ReactNode };
function BadgeStack({ items }: { items: (CardBadge | false | null | undefined | 0)[] }) {
  const list = items.filter(Boolean) as CardBadge[];
  const shown = list.slice(0, MAX_CARD_BADGES);
  const rest = list.slice(MAX_CARD_BADGES);
  return (
    <>
      {shown.map((b) => (
        <span key={b.key} className="contents">
          {b.node}
        </span>
      ))}
      {rest.length > 0 && (
        <span
          title={rest.map((b) => b.label).join(' · ')}
          aria-label={`Còn ${rest.length} trạng thái khác: ${rest.map((b) => b.label).join(', ')}`}
          className="num inline-flex h-[18px] shrink-0 items-center whitespace-nowrap rounded-md border border-line bg-surface3 px-1.5 text-2xs font-semibold text-muted"
        >
          +{rest.length}
        </span>
      )}
    </>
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

/** v1.13: huy hiệu nhỏ "Ngoại lệ" – máy có ngoại lệ kiểm soát ứng dụng (miễn hoàn toàn / cho phép thêm). */
export function ExceptionBadge({ label, note }: { label: string; note?: string | null }) {
  return (
    <span
      title={`Ngoại lệ kiểm soát ứng dụng: ${label}${note ? ` – ${note}` : ''}`}
      className="inline-flex h-[18px] shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-info/30 bg-info/[0.1] px-1.5 text-2xs font-medium text-info"
    >
      <ShieldCheck className="h-3 w-3" />
      Ngoại lệ
    </span>
  );
}

/** v1.12: huy hiệu "Rảnh N phút" (xám) – không thao tác bàn phím / chuột ≥ 5 phút. */
export function IdleBadge({ minutes }: { minutes: number }) {
  return (
    <span
      title={`Không có thao tác bàn phím / chuột trong ${minutes} phút`}
      className="num inline-flex h-[18px] shrink-0 items-center whitespace-nowrap rounded-md border border-line bg-surface3 px-1.5 text-2xs font-medium text-muted"
    >
      Rảnh {minutes} phút
    </span>
  );
}

/** v1.12: huy hiệu USB (vàng WARN / đỏ CRIT) – cắm thiết bị trong 10 phút gần đây. */
export function UsbBadge({ mark }: { mark: UsbMark }) {
  const crit = mark.severity === 'CRIT';
  return (
    <span
      title={`Vừa cắm ${mark.label} lúc ${fmtTime(new Date(mark.at).toISOString())} – xem ở Cảnh báo › Thiết bị USB`}
      className={cx(
        'inline-flex h-[18px] shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-1.5 text-2xs font-semibold',
        crit ? 'border-crit/40 bg-crit/[0.12] text-crit' : 'border-warn/30 bg-warn/[0.12] text-warn',
      )}
    >
      <Usb className="h-3 w-3" />
      USB
    </span>
  );
}

/** v1.15: huy hiệu "Rủi ro cao" / "Rủi ro TB" khi máy đang thi có điểm rủi ro MEDIUM / HIGH (từ `riskLevel` trong alerts). */
export function RiskBadge({ mark }: { mark: RiskMark }) {
  const high = mark.level === 'HIGH';
  return (
    <span
      title={`Điểm rủi ro gian lận ${mark.score ?? '?'} – mức ${RISK_LEVEL_LABEL[mark.level]}. Xem ở tab "Giám sát gian lận" của bài thi.`}
      className={cx('inline-flex h-[18px] shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-1.5 text-2xs font-semibold', RISK_CLASS[mark.level].soft)}
    >
      {high ? 'Rủi ro cao' : 'Rủi ro TB'}
    </span>
  );
}

/** v1.11: huy hiệu "✋ N" – máy đang giơ tay, N = thứ tự trong hàng chờ (nhấp nháy nhẹ), rê chuột xem ghi chú. */
export function HandBadge({ position, note }: { position: number; note?: string | null }) {
  return (
    <span
      title={`Đang giơ tay – thứ ${position} trong hàng chờ${note ? `: “${note}”` : ''}`}
      className="num inline-flex h-[18px] shrink-0 animate-attention items-center gap-0.5 whitespace-nowrap rounded-md border border-warn/40 bg-warn/[0.16] px-1.5 text-2xs font-semibold text-warn"
    >
      <Hand className="h-3 w-3" aria-hidden />{position}
    </span>
  );
}

/** v1.7: hủy lệnh khởi động lại / tắt máy đang đếm ngược (ADMIN; v1.19+: giảng viên hủy được lệnh đăng xuất). */
async function cancelPowerOf(c: Computer) {
  try {
    const r = await api.cancelPower([c.id]);
    if (r.dispatched.length) toast('success', 'Đã hủy lệnh', `${c.computerName} sẽ không ${powerText(c.pendingPower?.action).verb}.`);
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
    const pw = powerText(c.pendingPower.action);
    return (
      <span className="num text-xs font-medium leading-3 text-crit" title={`Máy sẽ ${pw.verb} lúc ${fmtClock(c.pendingPower.executeAt, true)} – ${c.pendingPower.action === 'LOGOFF' ? 'có thể' : 'quản trị viên có thể'} hủy trong menu …`}>
        {pw.short} {fmtClock(c.pendingPower.executeAt)}
      </span>
    );
  }
  if (c.status === 'OFFLINE' && c.lockRequested) {
    return (
      <span className="text-xs font-medium leading-3 text-warn" title="Đã ra lệnh khóa khi máy đang tắt – máy sẽ bị khóa ngay khi bật lên. Bấm Mở khóa để hủy.">
        Sẽ khóa khi bật
      </span>
    );
  }
  if (c.status === 'LOCKED' && c.autoUnlockAt) {
    return (
      <span className="num text-xs leading-3 text-warn" title={`Khóa có thời hạn – máy chủ tự mở khóa lúc ${fmtClock(c.autoUnlockAt, true)}`}>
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
      {/* v1.19 */}
      <MenuItem icon={<AppWindow />} onClick={pick(() => openLaunch([c]))} disabled={offline || inExam} title={offline ? 'Máy đang ngoại tuyến' : inExam ? `Máy đang trong ${t.exam}` : 'Mở trang web hoặc chạy chương trình trên máy này'}>
        Mở web / chương trình
      </MenuItem>
      <MenuItem icon={<FileUp />} onClick={pick(() => openSendFile([c]))} disabled={offline || inExam} title={offline ? 'Máy đang ngoại tuyến' : inExam ? `Máy đang trong ${t.exam}` : 'Gửi 1 file, lưu vào Desktop\\TaiLieu'}>
        Gửi file
      </MenuItem>
      {/* v1.22: ADMIN có hội thoại riêng với máy (tách khỏi hội thoại của giảng viên) */}
      <MenuItem icon={<MessagesSquare />} onClick={pick(() => openConversation(c.id))} title="Xem hội thoại 2 chiều với máy này và trả lời">
        Hội thoại
      </MenuItem>
      {!admin && handlers.onShowcase && (
        <MenuItem icon={<Presentation />} onClick={pick(() => handlers.onShowcase!(c))} disabled={c.status !== 'ONLINE'} title={showcaseTitle}>
          Trình chiếu màn hình máy này
        </MenuItem>
      )}
      <div className="my-1 h-px bg-line" />
      {admin && (
        <MenuItem icon={<RotateCcw />} onClick={pick(() => handlers.onCommand(c, 'REBOOT'))} disabled={offline || inExam} title={powerTitle}>
          Khởi động lại
        </MenuItem>
      )}
      {/* v1.19+: giảng viên cũng đăng xuất được máy trong phòng mình (cuối buổi); khởi động lại / tắt máy vẫn chỉ ADMIN */}
      <MenuItem
        icon={<LogOut />}
        onClick={pick(() => handlers.onCommand(c, 'LOGOFF'))}
        disabled={offline || inExam || (!admin && !!c.pendingPower && c.pendingPower.action !== 'LOGOFF')}
        title={
          offline || inExam
            ? powerTitle
            : !admin && c.pendingPower && c.pendingPower.action !== 'LOGOFF'
              ? `Máy đang chờ ${powerText(c.pendingPower.action).noun} do quản trị viên đặt`
              : 'Đăng xuất phiên Windows (máy vẫn bật)'
        }
      >
        Đăng xuất Windows
      </MenuItem>
      {admin && (
        <MenuItem danger icon={<Power />} onClick={pick(() => handlers.onCommand(c, 'SHUTDOWN'))} disabled={offline || inExam} title={powerTitle}>
          Tắt máy
        </MenuItem>
      )}
      {c.pendingPower && (admin || c.pendingPower.action === 'LOGOFF') && (
        <MenuItem icon={<XCircle />} onClick={pick(() => void cancelPowerOf(c))} title="Gửi lệnh hủy tới máy">
          Hủy lệnh {powerText(c.pendingPower.action).noun}
        </MenuItem>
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
  usb,
  activityRow,
  tabStop = false,
}: Props) {
  const offline = c.status === 'OFFLINE';
  const inExam = c.status === 'IN_EXAM';
  const locked = isLockOn(c); // v1.8.4: máy tắt đã hẹn khóa cũng tính là đang khóa → nút Mở khóa (hủy hẹn)
  const t = useTerms();
  const person = usePersonAt(c.id);
  const anySeated = useAnySeated();
  const hand = useHandOf(c.id);
  const exception = useAppExceptionOf(c.id);
  const unread = useUnreadOf(c.id);
  const riskMark = useRiskOf(c.id);
  const watchedExamId = useExamWatch((s) => s.exam?.id ?? null);
  const risk =
    inExam && riskMark && (riskMark.level === 'HIGH' || riskMark.level === 'MEDIUM') && (watchedExamId == null || watchedExamId === riskMark.examId) ? riskMark : null;
  const m = c.latestMetrics;
  const idle = idleMinutes(c);
  const appLine = offline ? null : activeAppLine(c.activeApp);
  // v1.22: các ứng dụng khác đang mở trên màn hình (không chỉ cửa sổ phía trước); khớp danh sách cần để ý → tô đỏ
  const watchList = useWatchList((s) => s.list);
  const others = offline ? [] : otherApps(c, watchList);
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const closeMenu = useCallback(() => setMenu(false), []);
  useDismiss(menuRef, menu, closeMenu);

  return (
    <div
      data-computer-id={c.id}
      tabIndex={tabStop ? 0 : -1}
      aria-label={`${c.computerName}${selected ? ', đang chọn' : ''}`}
      onKeyDown={(e) => {
        // FT-10: Space chọn / bỏ chọn, Enter mở Điều khiển (chỉ khi focus đúng ở thẻ, không phải nút con)
        if (e.target !== e.currentTarget) return;
        if (e.key === ' ') {
          e.preventDefault();
          onToggle(c.id, e.shiftKey);
        } else if (e.key === 'Enter' && !offline) {
          e.preventDefault();
          onRemote(c);
        }
      }}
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
      {/* Máy ngoại tuyến không có hình → không chừa ô ảnh đen, thẻ gọn lại */}
      {showScreen && !offline && <ScreenThumb id={c.id} name={c.computerName} status={c.status} onOpen={() => onRemote(c)} />}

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
            className={cx('block text-[13px] font-semibold leading-5 underline-offset-4 hover:text-accent hover:underline', offline && 'text-muted')}
          >
            <MiddleTruncate text={c.computerName} />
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
          {/* v1.12: ứng dụng đang dùng (rê chuột xem tiêu đề đầy đủ) */}
          {appLine ? (
            <div className="truncate text-2xs text-ink/75" title={`${friendlyAppName(c.activeApp!.process)} (${c.activeApp!.process})${c.activeApp!.title ? ` – ${c.activeApp!.title}` : ''}`}>
              <span className="text-accent">▶</span> {appLine}
            </div>
          ) : (
            activityRow && <div className="h-4" aria-hidden />
          )}
          {others.length ? (
            <div
              className="flex min-w-0 items-center gap-1 whitespace-nowrap text-2xs text-muted"
              title={`Đang mở trên màn hình:\n${appsOf(c)
                .map((a) => `• ${friendlyAppName(a.process)}${a.title ? ` – ${a.title}` : ''}`)
                .join('\n')}`}
            >
              <AppWindow className="h-3 w-3 shrink-0" aria-label="Đang mở" />
              <span className="min-w-0 truncate">
                {others.map((o, i) => (
                  <span key={o.name}>
                    {i > 0 && ' · '}
                    <span className={o.hot ? 'font-semibold text-crit' : 'text-ink/70'}>{o.name}</span>
                  </span>
                ))}
              </span>
              {others.length > 1 && <span className="num shrink-0">({others.length})</span>}
            </div>
          ) : (
            activityRow && <div className="h-4" aria-hidden />
          )}
        </div>
        {/* Huy hiệu "vừa bị chặn ứng dụng" dạng biểu tượng dưới nhãn trạng thái: cột không rộng thêm → IP không bị cắt ở thẻ hẹp,
            chiều cao đầu thẻ không đổi → các thanh chỉ số vẫn thẳng hàng giữa các thẻ. */}
        <div className="flex shrink-0 flex-col items-end gap-0.5">
          <StatusPill status={c.status} violation={violation} />
          {violation && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                useAlerts.getState().acknowledge(c.id);
              }}
              className="inline-flex h-[18px] items-center rounded-md border border-crit/40 px-1.5 text-2xs font-medium text-crit hover:bg-crit/[0.08]"
              title="Đã xem vi phạm – thẻ thôi báo đỏ (vi phạm vẫn lưu trong lịch sử)"
            >
              Đã xem
            </button>
          )}
          <BadgeStack
            items={[
              hand && { key: 'hand', label: `Giơ tay (thứ ${hand.position})`, node: <HandBadge position={hand.position} note={hand.note} /> },
              risk && { key: 'risk', label: risk.level === 'HIGH' ? 'Rủi ro cao' : 'Rủi ro trung bình', node: <RiskBadge mark={risk} /> },
              usb && { key: 'usb', label: `Vừa cắm ${usb.label}`, node: <UsbBadge mark={usb} /> },
              blocked && { key: 'blocked', label: 'Vừa bị chặn ứng dụng', node: <BlockedBadge compact /> },
              exception && {
                key: 'exception',
                label: 'Có ngoại lệ kiểm soát ứng dụng',
                node: <ExceptionBadge label={exceptionLabel({ extraProcesses: exception.extraProcesses ?? [] })} note={exception.note} />,
              },
              idle != null && { key: 'idle', label: `Rảnh ${idle} phút`, node: <IdleBadge minutes={idle} /> },
            ]}
          />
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
        {offline ? (
          // Ngoại tuyến: không điều khiển được → không hiện nút mờ, chỉ giữ menu ⋯ (khóa hẹn, đổi tên, xóa…)
          <span className="flex-1" />
        ) : (
          <Action icon={<MonitorPlay />} label="Điều khiển" onClick={() => onRemote(c)} title="Xem và điều khiển màn hình" />
        )}
        <div className={cx('flex items-stretch divide-x divide-line', !selected && 'hidden group-focus-within:flex group-hover:flex')}>
        <Action
          icon={locked ? <Unlock /> : <Lock />}
          label={locked ? 'Mở khóa' : 'Khóa'}
          compact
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
        {!offline && (
          <Action icon={<ListTree />} label="Tiến trình" compact onClick={() => onProcesses(c)} title="Xem và tắt tiến trình đang chạy" />
        )}
        </div>
        <button
          onClick={(e) => {
            e.stopPropagation();
            openConversation(c.id);
          }}
          title={unread ? `${unread} tin nhắn chưa đọc – mở hội thoại` : 'Tin nhắn – hội thoại với máy này'}
          aria-label={unread ? `Tin nhắn ${c.computerName} – ${unread} chưa đọc` : `Tin nhắn ${c.computerName}`}
          className={cx(
            'relative h-9 w-9 shrink-0 place-items-center text-muted transition-colors hover:bg-surface3/70 hover:text-ink',
            unread || selected ? 'grid' : 'hidden group-focus-within:grid group-hover:grid',
          )}
        >
          <MessagesSquare className="h-3.5 w-3.5" />
          {unread > 0 && (
            <span className="num absolute right-0.5 top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-crit px-1 text-xs font-semibold leading-none text-white">
              {unread > 9 ? '9+' : unread}
            </span>
          )}
        </button>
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

/** v1.22: tên các ứng dụng đang mở TRỪ ứng dụng phía trước (đã hiện ở dòng ▶), ứng dụng cần để ý lên trước. */
function otherApps(c: Computer, list: readonly string[]): { name: string; hot: boolean }[] {
  const fg = c.activeApp?.process ? friendlyAppName(c.activeApp.process) : null;
  const out: { name: string; hot: boolean }[] = [];
  for (const a of appsOf(c)) {
    const name = friendlyAppName(a.process);
    const hot = !!watchHit(a, list);
    const prev = out.find((o) => o.name === name);
    if (prev) prev.hot ||= hot;
    else if (name !== fg || hot) out.push({ name, hot });
  }
  return out.filter((o) => o.name !== fg || o.hot).sort((x, y) => Number(y.hot) - Number(x.hot));
}
