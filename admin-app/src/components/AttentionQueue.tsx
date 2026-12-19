// FT-03 – hàng đợi "Cần chú ý" trên trang Giám sát: một danh sách thay cho việc dò 40–50 thẻ máy.
import { AlertTriangle, AppWindow, Check, ChevronDown, ChevronUp, Cpu, Eye, Hand, MessageSquareText, MonitorPlay, Usb, WifiOff } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import type { Computer } from '../api/types';
import { useExamWatch } from '../hooks/useRoomFeed';
import { useNow } from '../hooks/useNow';
import { buildAttention, type AttentionItem, type AttentionKind } from '../lib/attention';
import { activeUsbMark } from '../lib/usb';
import { isSnoozed, useSnooze } from '../lib/alertSnooze';
import { useAlerts } from '../store/alertStore';
import { lowerHand, openConversation, useConversation } from '../store/conversationStore';
import { useComputers } from '../store/computerStore';
import { useRoomExtras } from '../store/roomExtrasStore';
import { Button, cx } from './ui';

const ICON: Record<AttentionKind, ReactNode> = {
  violation: <AlertTriangle className="h-3.5 w-3.5" />,
  hand: <Hand className="h-3.5 w-3.5" />,
  usb: <Usb className="h-3.5 w-3.5" />,
  app: <AppWindow className="h-3.5 w-3.5" />,
  offline: <WifiOff className="h-3.5 w-3.5" />,
  resource: <Cpu className="h-3.5 w-3.5" />,
  unread: <MessageSquareText className="h-3.5 w-3.5" />,
};
const TONE_CLS = { crit: 'bg-crit/[0.12] text-crit', warn: 'bg-warn/[0.14] text-warn', info: 'bg-info/[0.12] text-info' };
const COLLAPSED_ROWS = 5;

/** Cuộn tới thẻ máy và nháy viền để mắt tìm thấy ngay. */
export function revealComputer(id: number) {
  const el = document.querySelector<HTMLElement>(`[data-computer-id="${id}"]`);
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.classList.add('ring-2', 'ring-accent');
  setTimeout(() => el.classList.remove('ring-2', 'ring-accent'), 1600);
}

export function AttentionQueue({
  admin,
  onRemote,
  onShowOffline,
  onReveal = revealComputer,
  apps,
}: {
  admin: boolean;
  onRemote: (c: Computer) => void;
  onShowOffline: () => void;
  /** Cuộn tới thẻ máy; trang Giám sát truyền vào để bỏ bộ lọc / chuyển về Lưới khi thẻ đang bị ẩn. */
  onReveal?: (id: number) => void;
  /** v1.22: máy đang mở ứng dụng trong danh sách cần để ý (computerId → từ khóa khớp). */
  apps?: ReadonlyMap<number, string>;
}) {
  const computers = useComputers((s) => s.computers);
  const order = useComputers((s) => s.order);
  const flashing = useAlerts((s) => s.flashing);
  const history = useAlerts((s) => s.history);
  const resource = useAlerts((s) => s.resource);
  const usbMarks = useAlerts((s) => s.usbMarks);
  const acknowledge = useAlerts((s) => s.acknowledge);
  const hands = useConversation((s) => s.hands);
  const unread = useConversation((s) => s.unread);
  const exam = useExamWatch((s) => s.exam);
  const session = useRoomExtras((s) => s.session);
  const now = useNow(30_000);
  const [expanded, setExpanded] = useState(false);
  const snoozeUntil = useSnooze((s) => s.until);

  const items = useMemo(
    () =>
      buildAttention({
        computers,
        flashing,
        violations: history,
        hands: admin ? [] : hands,
        usb: Object.fromEntries(Object.entries(usbMarks).map(([k, m]) => [k, activeUsbMark(m, now)])),
        resource: resource.map((r) => r.alert).filter((a) => !isSnoozed(snoozeUntil, a.computerId)),
        unread: admin ? {} : unread,
        inSession: exam?.status === 'ACTIVE' || !!session,
        roomIds: new Set(order),
        apps,
      }),
    [admin, computers, order, flashing, history, hands, usbMarks, resource, unread, exam, session, now, snoozeUntil, apps],
  );

  if (!items.length) return null;
  const shown = expanded ? items : items.slice(0, COLLAPSED_ROWS);
  const crit = items.filter((i) => i.tone === 'crit').length;

  const actions = (it: AttentionItem) => {
    const c = it.computerId != null ? computers[it.computerId] : undefined;
    const view = it.computerId != null && (
      <Button size="sm" variant="ghost" icon={<Eye className="h-3.5 w-3.5" />} onClick={() => onReveal(it.computerId!)}>
        Xem
      </Button>
    );
    switch (it.kind) {
      case 'violation':
        return (
          <>
            {view}
            <Button size="sm" icon={<Check className="h-3.5 w-3.5" />} onClick={() => acknowledge(it.computerId!)}>
              Đã xem
            </Button>
          </>
        );
      case 'hand': {
        const h = hands.find((x) => x.computerId === it.computerId);
        return (
          <>
            <Button size="sm" variant="soft" icon={<MonitorPlay className="h-3.5 w-3.5" />} disabled={!c || c.status === 'OFFLINE'} onClick={() => c && onRemote(c)}>
              Điều khiển
            </Button>
            <Button size="sm" icon={<MessageSquareText className="h-3.5 w-3.5" />} onClick={() => openConversation(it.computerId)}>
              Nhắn
            </Button>
            {h && (
              <Button size="sm" icon={<Check className="h-3.5 w-3.5" />} onClick={() => void lowerHand(h)}>
                Hạ tay
              </Button>
            )}
          </>
        );
      }
      case 'app':
        return (
          <>
            {view}
            <Button size="sm" variant="soft" icon={<MonitorPlay className="h-3.5 w-3.5" />} disabled={!c || c.status === 'OFFLINE'} onClick={() => c && onRemote(c)}>
              Xem màn hình
            </Button>
          </>
        );
      case 'unread':
        return (
          <Button size="sm" icon={<MessageSquareText className="h-3.5 w-3.5" />} onClick={() => openConversation(it.computerId)}>
            Đọc
          </Button>
        );
      case 'offline':
        return (
          <Button size="sm" onClick={onShowOffline}>
            Lọc máy ngoại tuyến
          </Button>
        );
      default:
        return view;
    }
  };

  return (
    <section className={cx('card mb-4 overflow-hidden', crit ? 'border-crit/40' : 'border-warn/40')} aria-label="Cần chú ý">
      <header className="flex items-center gap-2.5 border-b border-line px-4 py-2">
        <h2 className="text-sm font-semibold">
          Cần chú ý <span className={cx('num', crit ? 'text-crit' : 'text-warn')}>· {items.length}</span>
        </h2>
        <span className="hidden text-xs text-muted sm:inline">Việc nặng nhất ở trên cùng</span>
        {items.length > COLLAPSED_ROWS && (
          <button type="button" className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-muted hover:text-ink" onClick={() => setExpanded((v) => !v)}>
            {expanded ? (
              <>
                Thu gọn <ChevronUp className="h-3.5 w-3.5" />
              </>
            ) : (
              <>
                Xem cả {items.length} mục <ChevronDown className="h-3.5 w-3.5" />
              </>
            )}
          </button>
        )}
      </header>
      <ul className="max-h-[320px] divide-y divide-line overflow-y-auto">
        {shown.map((it) => (
          <li key={it.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
            <span className={cx('grid h-6 w-6 shrink-0 place-items-center rounded-md', TONE_CLS[it.tone])}>{ICON[it.kind]}</span>
            <span className="min-w-0 flex-1">
              <span className={cx('text-[13px] font-semibold', it.computerId != null && 'font-mono')}>{it.title}</span>
              <span className="ml-2 text-xs text-ink/80">{it.detail}</span>
            </span>
            <span className="flex shrink-0 items-center gap-1.5">{actions(it)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
