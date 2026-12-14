// v1.11 (docs/06 Mục 9.1): giơ tay & hội thoại – bảng "Cần hỗ trợ", ngăn "Tin nhắn", nút trên thanh trên.
import { Check, CheckCheck, Hand, MessageSquareText, MonitorPlay, Send, Volume2, VolumeX, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Computer, MessageLevel, RoomMessage } from '../api/types';
import { useNow } from '../hooks/useNow';
import { LEVEL_LABEL, computerThread, fmtWaiting, groupRoomMessages, waitingSeconds, type RoomThreadItem } from '../lib/conversation';
import { fmtTime } from '../lib/format';
import { useComputers } from '../store/computerStore';
import {
  closeConversation,
  loadComputerThread,
  lowerAllHands,
  lowerHand,
  markConversationRead,
  openConversation,
  replyTo,
  setChatSound,
  useConversation,
} from '../store/conversationStore';
import { useTerms } from '../store/termsStore';
import { Badge, Button, IconButton, Segmented, cx } from './ui';

const MAX_LEN = 500;

// ---------------- Nút trên thanh trên ----------------

/** Thanh trên: Tin nhắn & giơ tay – số = tin chưa đọc + máy đang giơ tay. */
export function MessagesButton() {
  const roomId = useConversation((s) => s.roomId);
  const unsupported = useConversation((s) => s.unsupported);
  const unread = useConversation((s) => s.unreadTotal);
  const hands = useConversation((s) => s.hands.length);
  const open = useConversation((s) => s.drawerOpen);
  if (roomId == null || unsupported) return null;
  const n = unread + hands;
  const label = [unread ? `${unread} tin chưa đọc` : '', hands ? `${hands} máy giơ tay` : ''].filter(Boolean).join(' · ');
  return (
    <IconButton
      onClick={() => (open ? closeConversation() : openConversation(hands && !unread ? null : useConversation.getState().drawerComputerId))}
      active={open}
      aria-label={label ? `Tin nhắn – ${label}` : 'Tin nhắn'}
      title={label ? `Tin nhắn & giơ tay: ${label}` : 'Tin nhắn & giơ tay'}
      className="xl:flex xl:w-auto xl:items-center xl:gap-1.5 xl:px-2"
    >
      {hands > 0 && !unread ? <Hand className="h-[17px] w-[17px] text-warn" /> : <MessageSquareText className="h-[17px] w-[17px]" />}
      {/* Nhãn chữ cạnh biểu tượng khi đủ chỗ (≥ 1280 px) */}
      <span className="hidden text-xs font-medium xl:inline">Tin nhắn</span>
      {n > 0 && (
        <span
          className={cx(
            'num absolute -right-0.5 -top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full px-1 text-xs font-semibold leading-none text-white ring-2 ring-surface xl:static xl:ring-0',
            unread ? 'bg-crit' : 'bg-warn',
          )}
        >
          {n > 99 ? '99+' : n}
        </span>
      )}
    </IconButton>
  );
}

// ---------------- Bảng "Cần hỗ trợ (n)" ----------------

/** Trang Giám sát: hàng chờ giơ tay, thời gian chờ cập nhật mỗi giây. Không ai giơ tay → không hiện. */
export function HandsPanel({ onRemote }: { onRemote: (c: Computer) => void }) {
  const t = useTerms();
  const hands = useConversation((s) => s.hands);
  const computers = useComputers((s) => s.computers);
  const now = useNow(1000, hands.length > 0);
  if (!hands.length) return null;
  return (
    <section className="card mb-4 overflow-hidden border-warn/40" aria-label="Cần hỗ trợ">
      <header className="flex items-center gap-2.5 border-b border-line bg-warn/[0.07] px-4 py-2">
        <Hand className="h-4 w-4 text-warn" />
        <h2 className="text-sm font-semibold">
          Cần hỗ trợ <span className="num text-warn">({hands.length})</span>
        </h2>
        <span className="hidden text-2xs text-muted sm:inline">Theo thứ tự giơ tay – {t.user} bấm “Giơ tay” trên máy trạm</span>
        <Button size="sm" className="ml-auto" onClick={() => void lowerAllHands()} title="Hạ tay mọi máy trong hàng chờ">
          Hạ hết
        </Button>
      </header>
      <ul className="max-h-[232px] divide-y divide-line overflow-y-auto">
        {hands.map((h) => {
          const c = computers[h.computerId];
          const offline = !c || c.status === 'OFFLINE';
          const wait = waitingSeconds(h.raisedAt, now);
          return (
            <li key={h.computerId} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
              <span className="num grid h-6 w-6 shrink-0 place-items-center rounded-full bg-warn/[0.16] text-xs font-semibold text-warn">{h.position}</span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-mono text-[13px] font-semibold">{h.computerName}</span>
                  {h.studentName && (
                    <span className="truncate text-xs text-ink/85">
                      {h.studentName}
                      {h.studentCode && <span className="text-muted"> · {h.studentCode}</span>}
                    </span>
                  )}
                </span>
                {h.note && <span className="block truncate text-xs text-muted" title={h.note}>“{h.note}”</span>}
              </span>
              <span
                className={cx('num shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold', wait >= 300 ? 'bg-crit/[0.12] text-crit' : 'bg-surface3 text-ink/85')}
                title={`Giơ tay lúc ${fmtTime(h.raisedAt)}`}
              >
                chờ {fmtWaiting(wait)}
              </span>
              <span className="flex shrink-0 items-center gap-1.5">
                <Button size="sm" variant="soft" icon={<MonitorPlay className="h-3.5 w-3.5" />} disabled={offline} title={offline ? 'Máy đang ngoại tuyến' : 'Mở cửa sổ Điều khiển máy này'} onClick={() => c && onRemote(c)}>
                  Điều khiển
                </Button>
                <Button size="sm" icon={<MessageSquareText className="h-3.5 w-3.5" />} onClick={() => openConversation(h.computerId)}>
                  Nhắn
                </Button>
                <Button size="sm" icon={<Check className="h-3.5 w-3.5" />} onClick={() => void lowerHand(h)} title="Đã hỗ trợ xong – hạ tay máy này">
                  Hạ tay
                </Button>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// ---------------- Ngăn "Tin nhắn" ----------------

function LevelBadge({ level }: { level: MessageLevel | null }) {
  if (!level || level === 'INFO') return null;
  return (
    <Badge tone={level === 'URGENT' ? 'crit' : 'warn'} size="sm">
      {LEVEL_LABEL[level]}
    </Badge>
  );
}

function RoomThread({ items }: { items: RoomThreadItem[] }) {
  const t = useTerms();
  const end = useRef<HTMLDivElement>(null);
  // Khối {} – scrollIntoView ở Chromium mới trả về Promise; trả thẳng ra thì React coi là hàm dọn dẹp → lỗi văng
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [items.length]);
  if (!items.length)
    return (
      <div className="px-6 py-14 text-center text-sm text-muted">
        Chưa có tin nhắn nào trong phòng. Tin bạn gửi (nút “Gửi tin nhắn”) và tin {t.user} nhắn / trả lời sẽ hiện ở đây.
      </div>
    );
  return (
    <ul className="space-y-2 px-4 py-3">
      {items.map((it) =>
        it.kind === 'student' ? (
          <li key={it.key}>
            <button
              className="w-full rounded-lg border border-line bg-surface2/60 px-3 py-2 text-left transition hover:border-line-strong"
              onClick={() => openConversation(it.message.computerId)}
              title="Mở hội thoại với máy này"
            >
              <span className="flex items-baseline gap-2 text-2xs text-muted">
                <span className="font-mono font-semibold text-ink/90">{it.message.computerName}</span>
                {it.message.studentName && <span className="truncate">{it.message.studentName}</span>}
                <span className="num ml-auto shrink-0">{fmtTime(it.message.createdAt)}</span>
                {!it.message.readAt && <span className="h-2 w-2 shrink-0 rounded-full bg-crit" aria-label="Chưa đọc" />}
              </span>
              <span className="mt-0.5 block whitespace-pre-wrap break-words text-sm">{it.message.body}</span>
            </button>
          </li>
        ) : (
          <li key={it.key} className="flex justify-end">
            <button
              className="max-w-[88%] rounded-lg bg-accent/[0.12] px-3 py-2 text-left ring-1 ring-inset ring-accent/25 transition enabled:hover:bg-accent/[0.18] disabled:cursor-default"
              disabled={it.computerId == null}
              onClick={() => it.computerId != null && openConversation(it.computerId)}
              title={it.computerNames.join(', ')}
            >
              <span className="flex items-center gap-2 text-2xs text-muted">
                <span className="font-medium text-ink/85">{it.senderName ?? 'Bạn'}</span>
                <LevelBadge level={it.level} />
                <span className="num ml-auto">{fmtTime(it.createdAt)}</span>
              </span>
              <span className="mt-0.5 block whitespace-pre-wrap break-words text-sm">{it.body}</span>
              <span className="mt-1 flex items-center gap-1 text-2xs text-muted">
                <CheckCheck className={cx('h-3 w-3', it.understood === it.recipients && 'text-ok')} />
                {it.recipients === 1 ? (
                  <>
                    {it.computerNames[0]} · {it.understood ? 'đã hiểu' : 'chưa xác nhận'}
                  </>
                ) : (
                  <>
                    gửi <span className="num">{it.recipients}</span> máy · <span className="num">{it.understood}</span> đã hiểu
                  </>
                )}
              </span>
            </button>
          </li>
        ),
      )}
      <div ref={end} />
    </ul>
  );
}

function ChatThread({ messages }: { messages: RoomMessage[] }) {
  const t = useTerms();
  const end = useRef<HTMLDivElement>(null);
  // Khối {} – scrollIntoView ở Chromium mới trả về Promise; trả thẳng ra thì React coi là hàm dọn dẹp → lỗi văng
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [messages.length]);
  if (!messages.length) return <div className="px-6 py-14 text-center text-sm text-muted">Chưa có tin nhắn với máy này. Gõ tin bên dưới để nhắn riêng cho {t.user}.</div>;
  return (
    <ul className="space-y-2 px-4 py-3">
      {messages.map((m) => {
        const mine = m.direction === 'TEACHER';
        return (
          <li key={m.id} className={cx('flex', mine && 'justify-end')}>
            <div className={cx('max-w-[85%] rounded-lg px-3 py-2', mine ? 'bg-accent/[0.12] ring-1 ring-inset ring-accent/25' : 'border border-line bg-surface2/60')}>
              <div className="flex items-center gap-2 text-2xs text-muted">
                <span className="font-medium text-ink/85">{mine ? m.senderName ?? 'Bạn' : m.studentName ?? t.User}</span>
                <LevelBadge level={m.level} />
                <span className="num ml-auto">{fmtTime(m.createdAt)}</span>
              </div>
              <div className="mt-0.5 whitespace-pre-wrap break-words text-sm">{m.body}</div>
              {mine && (
                <div className={cx('mt-1 flex items-center gap-1 text-2xs', m.readAt ? 'text-ok' : 'text-muted')}>
                  <CheckCheck className="h-3 w-3" /> {m.readAt ? `Đã hiểu ${fmtTime(m.readAt)}` : 'Chưa xác nhận'}
                </div>
              )}
            </div>
          </li>
        );
      })}
      <div ref={end} />
    </ul>
  );
}

function ReplyBox({ computer }: { computer: Computer | undefined }) {
  const [text, setText] = useState('');
  const [level, setLevel] = useState<MessageLevel>('INFO');
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const offline = !computer || computer.status === 'OFFLINE';
  const body = text.trim();
  const send = async () => {
    if (!computer || !body || sending || offline) return;
    setSending(true);
    setErr(null);
    const e = await replyTo(computer.id, body.slice(0, MAX_LEN), level);
    setSending(false);
    if (e) setErr(e);
    else setText('');
  };
  return (
    <div className="border-t border-line px-4 py-3">
      {err && <div className="mb-2 rounded-md bg-crit/[0.1] px-2.5 py-1.5 text-xs text-crit">{err}</div>}
      <textarea
        className="field min-h-[64px] resize-none py-2"
        style={{ userSelect: 'text' }}
        maxLength={MAX_LEN}
        rows={2}
        value={text}
        disabled={offline}
        placeholder={offline ? 'Máy đang ngoại tuyến – không gửi được tin nhắn' : 'Nhập tin nhắn… (Enter để gửi, Shift+Enter xuống dòng)'}
        aria-label="Nội dung tin nhắn"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void send();
          }
        }}
      />
      <div className="mt-2 flex items-center gap-2">
        <select className="field h-8 w-auto py-0 text-xs" value={level} onChange={(e) => setLevel(e.target.value as MessageLevel)} aria-label="Mức độ tin nhắn">
          {(['INFO', 'WARNING', 'URGENT'] as MessageLevel[]).map((l) => (
            <option key={l} value={l}>
              {LEVEL_LABEL[l]}
            </option>
          ))}
        </select>
        <span className="num text-2xs text-muted">
          {text.length}/{MAX_LEN}
        </span>
        <Button size="sm" variant="primary" className="ml-auto" icon={<Send className="h-3.5 w-3.5" />} loading={sending} disabled={!body || offline} onClick={() => void send()}>
          Gửi
        </Button>
      </div>
    </div>
  );
}

/** Ngăn "Tin nhắn" bên phải (không chặn thao tác trang phía sau). Đặt 1 lần trong AppShell. */
export function MessagesDrawer() {
  const open = useConversation((s) => s.drawerOpen);
  const computerId = useConversation((s) => s.drawerComputerId);
  const messages = useConversation((s) => s.messages);
  const unread = useConversation((s) => s.unread);
  const unreadTotal = useConversation((s) => s.unreadTotal);
  const hands = useConversation((s) => s.hands);
  const soundOn = useConversation((s) => s.soundOn);
  const computers = useComputers((s) => s.computers);
  const order = useComputers((s) => s.order);
  const now = useNow(1000, open && computerId != null);

  const items = useMemo(() => (open && computerId == null ? groupRoomMessages(messages) : []), [open, computerId, messages]);
  const thread = useMemo(() => (open && computerId != null ? computerThread(messages, computerId) : []), [open, computerId, messages]);
  // Máy có tin chưa đọc / đang giơ tay lên đầu ô chọn
  const options = useMemo(() => {
    const handIds = new Set(hands.map((h) => h.computerId));
    return order
      .map((id) => computers[id])
      .filter(Boolean)
      .sort((a, b) => (unread[b.id] ?? 0) - (unread[a.id] ?? 0) || Number(handIds.has(b.id)) - Number(handIds.has(a.id)));
  }, [order, computers, unread, hands]);

  // Mở hội thoại 1 máy → tải lịch sử của máy đó (1 lần / lần mở)
  useEffect(() => {
    if (open && computerId != null) void loadComputerThread(computerId);
  }, [open, computerId]);
  // Đang xem hội thoại 1 máy mà có tin chưa đọc → đánh dấu đã đọc (16.2)
  const pending = computerId != null ? unread[computerId] ?? 0 : 0;
  useEffect(() => {
    if (!open || computerId == null || !pending) return;
    if (document.visibilityState === 'visible') void markConversationRead(computerId);
    const onVis = () => document.visibilityState === 'visible' && void markConversationRead(computerId);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [open, computerId, pending]);
  // Esc đóng ngăn (khi không có hộp thoại nào mở phía trên)
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('[role=dialog]')) closeConversation();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!open) return null;
  const c = computerId != null ? computers[computerId] : undefined;
  const hand = computerId != null ? hands.find((h) => h.computerId === computerId) : undefined;
  const pickMachine = () => {
    const first = options.find((x) => unread[x.id]) ?? options[0];
    if (first) openConversation(first.id);
  };

  return (
    <aside className="fixed bottom-0 right-0 top-12 z-40 flex w-[420px] max-w-[100vw] animate-slideRight flex-col border-l border-line bg-surface shadow-pop" aria-label="Tin nhắn">
      <header className="flex items-center gap-2 border-b border-line px-4 py-2.5">
        <MessageSquareText className="h-4 w-4 text-accent" />
        <h2 className="text-sm font-semibold">Tin nhắn</h2>
        <span className="ml-auto" />
        <IconButton onClick={() => setChatSound(!soundOn)} aria-label={soundOn ? 'Tắt âm báo' : 'Bật âm báo'} title={soundOn ? 'Âm báo tin mới / giơ tay: bật' : 'Âm báo tin mới / giơ tay: tắt'}>
          {soundOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
        </IconButton>
        <IconButton onClick={closeConversation} aria-label="Đóng" title="Đóng (Esc)">
          <X className="h-4 w-4" />
        </IconButton>
      </header>
      <div className="flex items-center gap-2 border-b border-line px-4 py-2">
        <Segmented
          label="Phạm vi hội thoại"
          value={computerId == null ? 'room' : 'one'}
          onChange={(k) => (k === 'room' ? openConversation(null) : pickMachine())}
          items={[
            { key: 'room', label: 'Cả phòng', count: unreadTotal || undefined, title: 'Mọi tin nhắn trong phòng' },
            { key: 'one', label: '1 máy', title: 'Hội thoại 2 chiều với 1 máy' },
          ]}
        />
        {computerId != null && (
          <select
            className="field h-8 min-w-0 flex-1 py-0 text-xs"
            value={computerId}
            onChange={(e) => openConversation(Number(e.target.value))}
            aria-label="Chọn máy"
          >
            {!c && <option value={computerId}>Máy #{computerId}</option>}
            {options.map((x) => (
              <option key={x.id} value={x.id}>
                {x.computerName}
                {unread[x.id] ? ` · ${unread[x.id]} tin mới` : ''}
                {hands.some((h) => h.computerId === x.id) ? ' · đang giơ tay' : ''}
                {x.status === 'OFFLINE' ? ' (ngoại tuyến)' : ''}
              </option>
            ))}
          </select>
        )}
      </div>
      {hand && (
        <div className="flex items-center gap-2 border-b border-warn/30 bg-warn/[0.08] px-4 py-1.5 text-xs">
          <Hand className="h-3.5 w-3.5 text-warn" />
          <span className="min-w-0 flex-1 truncate">
            Đang giơ tay · chờ <b className="num">{fmtWaiting(waitingSeconds(hand.raisedAt, now))}</b>
            {hand.note ? ` · “${hand.note}”` : ''}
          </span>
          <Button size="sm" onClick={() => void lowerHand(hand)}>
            Hạ tay
          </Button>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto">{computerId == null ? <RoomThread items={items} /> : <ChatThread messages={thread} />}</div>
      {computerId != null && <ReplyBox key={computerId} computer={c} />}
    </aside>
  );
}
