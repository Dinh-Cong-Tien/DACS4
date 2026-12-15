// v1.11 (docs/06 Mục 9.1, docs/03 Mục 16): tin nhắn 2 chiều & giơ tay của phòng đang xem.
// Sống ở mọi trang (AppShell): huy hiệu ✋ / chấm chưa đọc trên thẻ máy, nút Tin nhắn trên thanh trên, bảng "Cần hỗ trợ".
import { useEffect } from 'react';
import { notifyDesktop } from '../lib/desktopNotify';
import { create } from 'zustand';
import { api } from '../api/endpoints';
import { apiError } from '../api/http';
import { realtime } from '../api/realtime';
import type { HandEvent, RaisedHand, RoomMessage, RoomMessageEvent } from '../api/types';
import { toast } from '../components/ui';
import {
  applyHandEvent,
  applyMessageEvent,
  isNewHand,
  isNewStudentMessage,
  markStudentRead,
  mergeMessages,
  orderHands,
  totalUnread,
  unreadByComputer,
} from '../lib/conversation';
import { isoNow } from '../lib/format';

interface ConversationState {
  roomId: number | null;
  messages: RoomMessage[];
  hands: RaisedHand[];
  /** Số tin STUDENT chưa đọc theo máy (tính lại mỗi lần đổi messages). */
  unread: Record<number, number>;
  unreadTotal: number;
  /** Ngăn "Tin nhắn": đóng / Cả phòng (computerId null) / 1 máy. */
  drawerOpen: boolean;
  drawerComputerId: number | null;
  /** Âm báo tin mới / giơ tay (nhớ trong localStorage). */
  soundOn: boolean;
  /** Server chưa hỗ trợ v1.11 (404) → ẩn tính năng. */
  unsupported: boolean;
}

const SOUND_KEY = 'labmaster.chatSound';
const loadSound = () => {
  try {
    return localStorage.getItem(SOUND_KEY) !== '0';
  } catch {
    return true;
  }
};

export const useConversation = create<ConversationState>(() => ({
  roomId: null,
  messages: [],
  hands: [],
  unread: {},
  unreadTotal: 0,
  drawerOpen: false,
  drawerComputerId: null,
  soundOn: loadSound(),
  unsupported: false,
}));

const set = useConversation.setState;
const get = useConversation.getState;

function setMessages(messages: RoomMessage[]) {
  if (messages === get().messages) return;
  set({ messages, unread: unreadByComputer(messages), unreadTotal: totalUnread(messages) });
}

/** Số thứ tự trong hàng chờ giơ tay (0 = không giơ tay) – dùng trong thẻ máy (memo) mà không render lại cả lưới. */
export const useHandOf = (computerId: number) => useConversation((s) => s.hands.find((h) => h.computerId === computerId) ?? null);
export const useUnreadOf = (computerId: number) => useConversation((s) => s.unread[computerId] ?? 0);

export function setChatSound(on: boolean) {
  set({ soundOn: on });
  try {
    localStorage.setItem(SOUND_KEY, on ? '1' : '0');
  } catch {
    /* bộ nhớ bị chặn */
  }
}

// ---------------- Ngăn Tin nhắn ----------------

/** Mở ngăn Tin nhắn: computerId = hội thoại 1 máy, null = Cả phòng. */
export function openConversation(computerId: number | null) {
  set({ drawerOpen: true, drawerComputerId: computerId });
}
export const closeConversation = () => set({ drawerOpen: false });

/** Hội thoại 1 máy đang mở và cửa sổ đang hiện → tin mới của máy đó coi như đã đọc. */
const viewing = (computerId: number) =>
  get().drawerOpen && get().drawerComputerId === computerId && (typeof document === 'undefined' || document.visibilityState === 'visible');

/** 16.2 – đánh dấu đã đọc (lạc quan; lỗi → để nguyên, lần mở sau gọi lại). */
export async function markConversationRead(computerId: number | null) {
  const roomId = get().roomId;
  if (roomId == null) return;
  const has = get().messages.some((m) => m.direction === 'STUDENT' && !m.readAt && (computerId == null || m.computerId === computerId));
  if (!has) return;
  setMessages(markStudentRead(get().messages, computerId, isoNow()));
  try {
    await api.markMessagesRead(roomId, computerId ?? undefined);
  } catch {
    /* lần sau thử lại */
  }
}

/** Tải lịch sử 1 máy (100 tin gần nhất) rồi gộp vào danh sách phòng. */
export async function loadComputerThread(computerId: number) {
  const roomId = get().roomId;
  if (roomId == null) return;
  try {
    const list = await api.roomMessages(roomId, { computerId, limit: 100 });
    if (get().roomId === roomId) setMessages(mergeMessages(get().messages, list));
  } catch {
    /* hiển thị phần đã có */
  }
}

/** 16.3 – trả lời 1 máy. Tin hiện ra khi Server đẩy sự kiện NEW. @return null nếu gửi được, chuỗi lỗi nếu không. */
export async function replyTo(computerId: number, body: string, level: 'INFO' | 'WARNING' | 'URGENT' = 'INFO'): Promise<string | null> {
  try {
    await api.replyMessage(computerId, body, level);
    return null;
  } catch (e) {
    const a = apiError(e);
    return a.error === 'COMPUTER_OFFLINE' ? 'Máy đang ngoại tuyến – không gửi được tin nhắn.' : a.message;
  }
}

// ---------------- Giơ tay ----------------

export async function lowerHand(h: Pick<RaisedHand, 'computerId' | 'computerName'>) {
  const prev = get().hands;
  set({ hands: applyHandEvent(prev, { event: 'LOWERED', computerId: h.computerId }) });
  try {
    await api.lowerHand(h.computerId);
  } catch (e) {
    set({ hands: prev });
    toast('error', `Không hạ tay được ${h.computerName}`, apiError(e).message);
  }
}

export async function lowerAllHands() {
  const roomId = get().roomId;
  if (roomId == null) return;
  const prev = get().hands;
  set({ hands: [] });
  try {
    await api.lowerAllHands(roomId);
  } catch (e) {
    set({ hands: prev });
    toast('error', 'Không hạ tay được', apiError(e).message);
  }
}

// ---------------- Âm báo ----------------

let audioCtx: AudioContext | null = null;
let lastChime = 0;

/** Âm báo ngắn 2 nốt (WebAudio, không cần file) – chặn lặp trong 1,2 s. */
function chime() {
  if (!get().soundOn) return;
  const now = Date.now();
  if (now - lastChime < 1200) return;
  lastChime = now;
  try {
    audioCtx ??= new AudioContext();
    const ctx = audioCtx;
    const t0 = ctx.currentTime;
    [880, 1320].forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = f;
      const st = t0 + i * 0.13;
      g.gain.setValueAtTime(0.0001, st);
      g.gain.exponentialRampToValueAtTime(0.18, st + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, st + 0.22);
      o.connect(g).connect(ctx.destination);
      o.start(st);
      o.stop(st + 0.25);
    });
  } catch {
    /* thiết bị âm thanh không sẵn sàng */
  }
}

// ---------------- Nguồn dữ liệu ----------------

function onMessageEvent(e: RoomMessageEvent) {
  const cur = get().messages;
  const fresh = isNewStudentMessage(cur, e);
  setMessages(applyMessageEvent(cur, e, isoNow()));
  if (!fresh || e.event !== 'NEW') return;
  const m = e.message;
  if (viewing(m.computerId)) {
    void markConversationRead(m.computerId);
    chime();
    return;
  }
  chime();
  if (get().drawerOpen) return; // ngăn Tin nhắn đang mở: chấm chưa đọc đã đủ, thông báo nổi sẽ che ô trả lời
  const who = m.studentName ? `${m.computerName} · ${m.studentName}` : m.computerName;
  toast('info', `Tin nhắn từ ${who}`, m.body.length > 140 ? `${m.body.slice(0, 140)}…` : m.body, {
    action: { label: 'Trả lời', onClick: () => openConversation(m.computerId) },
  });
}

function onHandEvent(e: HandEvent) {
  const cur = get().hands;
  const fresh = isNewHand(cur, e);
  set({ hands: applyHandEvent(cur, e) });
  if (fresh && e.event === 'RAISED') {
    chime();
    notifyDesktop(`${e.hand.computerName} giơ tay`, e.hand.note || e.hand.studentName || 'Cần hỗ trợ', 'hand', () => openConversation(e.hand.computerId));
    if (get().drawerOpen) return;
    const h = e.hand;
    toast('warning', `✋ ${h.computerName} giơ tay${h.studentName ? ` – ${h.studentName}` : ''}`, h.note || 'Cần hỗ trợ', {
      action: { label: 'Nhắn', onClick: () => openConversation(h.computerId) },
    });
  }
}

/**
 * Gắn trong AppShell: nạp hàng chờ + tin gần đây của phòng, đăng ký 2 topic v1.11, tải lại mỗi lần kết nối lại.
 * v1.22: `withHands = false` (quản trị viên) → chỉ hội thoại riêng của quản trị viên (Server lọc), không có hàng chờ giơ tay.
 */
export function useConversationFeed(roomId: number | null, withHands = true) {
  useEffect(() => {
    set({ roomId, messages: [], hands: [], unread: {}, unreadTotal: 0, drawerComputerId: null, unsupported: false });
    if (roomId == null) return;
    let cancelled = false;
    const u1 = realtime.subscribe(`/topic/rooms/${roomId}/messages`, onMessageEvent);
    const u2 = withHands ? realtime.subscribe(`/topic/rooms/${roomId}/hands`, onHandEvent) : () => {};
    const load = async () => {
      try {
        const [hands, messages] = await Promise.all([
          withHands ? api.roomHands(roomId) : Promise.resolve([] as RaisedHand[]),
          api.roomMessages(roomId, { limit: 300 }),
        ]);
        if (cancelled) return;
        set({ hands: orderHands(hands), unsupported: false });
        setMessages(mergeMessages(get().messages, messages));
      } catch (e) {
        if (!cancelled && apiError(e).status === 404) set({ unsupported: true }); // Server cũ chưa có Mục 16
      }
    };
    const off = realtime.onConnected(() => void load());
    if (!realtime.isConnected) void load();
    return () => {
      cancelled = true;
      u1();
      u2();
      off();
    };
  }, [roomId, withHands]);
}
