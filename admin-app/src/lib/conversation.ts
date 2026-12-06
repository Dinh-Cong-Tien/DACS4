// v1.11 (docs/06 Mục 9.1, docs/03 Mục 16): tin nhắn 2 chiều & giơ tay – hàm thuần (gộp sự kiện, gom nhóm, đếm chưa đọc,
// hàng chờ giơ tay, định dạng thời gian chờ). Store (store/conversationStore.ts) chỉ gọi các hàm này.
import type { HandEvent, MessageLevel, RaisedHand, RoomMessage, RoomMessageEvent } from '../api/types';

/** Giữ tối đa bấy nhiêu tin của phòng trong bộ nhớ (cũ nhất bị bỏ). */
export const MAX_MESSAGES = 600;

const byId = (a: RoomMessage, b: RoomMessage) => a.id - b.id;

/** Gộp danh sách tin (REST trang mới / lịch sử 1 máy) vào danh sách hiện có: khử trùng theo id, sắp cũ → mới. */
export function mergeMessages(cur: RoomMessage[], incoming: RoomMessage[], max = MAX_MESSAGES): RoomMessage[] {
  if (!incoming.length) return cur;
  const map = new Map<number, RoomMessage>();
  for (const m of cur) map.set(m.id, m);
  for (const m of incoming) {
    const old = map.get(m.id);
    // Bản đến sau có thể thiếu readAt (REST chụp trước sự kiện READ) → giữ readAt đã biết.
    map.set(m.id, old && old.readAt && !m.readAt ? { ...m, readAt: old.readAt } : m);
  }
  const all = [...map.values()].sort(byId);
  return all.length > max ? all.slice(all.length - max) : all;
}

/**
 * Áp 1 sự kiện `/topic/rooms/{roomId}/messages`. READ: đặt `readAt` (= `at`) cho các dòng trong `ids` còn chưa đọc;
 * `ids` rỗng → mọi tin STUDENT chưa đọc của máy đó.
 */
export function applyMessageEvent(cur: RoomMessage[], e: RoomMessageEvent, at: string): RoomMessage[] {
  if (e.event === 'NEW') return e.message ? mergeMessages(cur, [e.message]) : cur;
  if (e.event === 'READ') {
    const ids = new Set(e.ids ?? []);
    let changed = false;
    const next = cur.map((m) => {
      if (m.readAt) return m;
      const hit = ids.size ? ids.has(m.id) : m.computerId === e.computerId && m.direction === 'STUDENT';
      if (!hit) return m;
      changed = true;
      return { ...m, readAt: at };
    });
    return changed ? next : cur;
  }
  return cur;
}

/** Đánh dấu tại chỗ (lạc quan) mọi tin STUDENT chưa đọc của máy / cả phòng (computerId null). */
export function markStudentRead(cur: RoomMessage[], computerId: number | null, at: string): RoomMessage[] {
  let changed = false;
  const next = cur.map((m) => {
    if (m.readAt || m.direction !== 'STUDENT' || (computerId != null && m.computerId !== computerId)) return m;
    changed = true;
    return { ...m, readAt: at };
  });
  return changed ? next : cur;
}

/** Số tin STUDENT chưa đọc theo máy. */
export function unreadByComputer(messages: RoomMessage[]): Record<number, number> {
  const out: Record<number, number> = {};
  for (const m of messages) if (m.direction === 'STUDENT' && !m.readAt) out[m.computerId] = (out[m.computerId] ?? 0) + 1;
  return out;
}

export function totalUnread(messages: RoomMessage[]): number {
  let n = 0;
  for (const m of messages) if (m.direction === 'STUDENT' && !m.readAt) n++;
  return n;
}

/** 1 dòng ở chế độ "Cả phòng". */
export type RoomThreadItem =
  | {
      kind: 'teacher';
      key: string;
      messageId: string | null;
      body: string;
      level: MessageLevel | null;
      senderName: string | null;
      createdAt: string;
      /** Số máy nhận. */
      recipients: number;
      /** Số máy đã bấm "Đã hiểu". */
      understood: number;
      computerNames: string[];
      /** 1 máy nhận → id máy đó (bấm dòng mở hội thoại máy đó). */
      computerId: number | null;
    }
  | { kind: 'student'; key: string; message: RoomMessage };

/**
 * Chế độ "Cả phòng": gom tin TEACHER cùng `messageId` thành 1 dòng ("gửi N máy · M đã hiểu"); tin STUDENT giữ nguyên.
 * Thứ tự theo dòng đầu tiên của mỗi nhóm (id nhỏ nhất).
 */
export function groupRoomMessages(messages: RoomMessage[]): RoomThreadItem[] {
  const sorted = [...messages].sort(byId);
  const out: RoomThreadItem[] = [];
  const groups = new Map<string, Extract<RoomThreadItem, { kind: 'teacher' }> & { ids: Set<number> }>();
  for (const m of sorted) {
    if (m.direction === 'STUDENT') {
      out.push({ kind: 'student', key: `s${m.id}`, message: m });
      continue;
    }
    const gk = m.messageId ?? `#${m.id}`;
    let g = groups.get(gk);
    if (!g) {
      g = {
        kind: 'teacher',
        key: `t${gk}`,
        messageId: m.messageId,
        body: m.body,
        level: m.level,
        senderName: m.senderName,
        createdAt: m.createdAt,
        recipients: 0,
        understood: 0,
        computerNames: [],
        computerId: m.computerId,
        ids: new Set(),
      };
      groups.set(gk, g);
      out.push(g);
    }
    if (g.ids.has(m.computerId)) continue; // 2 dòng cùng máy (không xảy ra) → đếm 1
    g.ids.add(m.computerId);
    g.recipients++;
    if (m.readAt) g.understood++;
    g.computerNames.push(m.computerName);
    g.computerId = g.recipients === 1 ? m.computerId : null;
  }
  return out.map((x) => {
    if (x.kind !== 'teacher') return x;
    const { ids: _ids, ...rest } = x as typeof x & { ids?: Set<number> };
    return rest;
  });
}

/** Tin của 1 máy (hội thoại 2 chiều), cũ → mới. */
export function computerThread(messages: RoomMessage[], computerId: number): RoomMessage[] {
  return messages.filter((m) => m.computerId === computerId).sort(byId);
}

/** Danh sách máy có hội thoại, máy có tin mới nhất lên đầu (cho ô chọn "1 máy"). */
export function conversationComputers(messages: RoomMessage[]): { computerId: number; computerName: string; lastAt: string; unread: number }[] {
  const map = new Map<number, { computerId: number; computerName: string; lastAt: string; lastId: number; unread: number }>();
  for (const m of messages) {
    const x = map.get(m.computerId) ?? { computerId: m.computerId, computerName: m.computerName, lastAt: m.createdAt, lastId: m.id, unread: 0 };
    if (m.id >= x.lastId) {
      x.lastId = m.id;
      x.lastAt = m.createdAt;
      x.computerName = m.computerName;
    }
    if (m.direction === 'STUDENT' && !m.readAt) x.unread++;
    map.set(m.computerId, x);
  }
  return [...map.values()].sort((a, b) => b.lastId - a.lastId).map(({ lastId: _l, ...r }) => r);
}

// ---------------- Giơ tay ----------------

const ts = (iso: string) => {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? 0 : t;
};

/** Sắp hàng chờ theo thời điểm giơ tay (rồi theo position Server gửi) và đánh lại số thứ tự 1..n. */
export function orderHands(hands: RaisedHand[]): RaisedHand[] {
  return [...hands]
    .sort((a, b) => ts(a.raisedAt) - ts(b.raisedAt) || a.position - b.position || a.computerId - b.computerId)
    .map((h, i) => (h.position === i + 1 ? h : { ...h, position: i + 1 }));
}

/** Áp 1 sự kiện `/topic/rooms/{roomId}/hands`: RAISED thay/thêm (1 máy 1 dòng), LOWERED bỏ; luôn đánh lại thứ tự. */
export function applyHandEvent(cur: RaisedHand[], e: HandEvent): RaisedHand[] {
  if (e.event === 'RAISED' && e.hand) return orderHands([...cur.filter((h) => h.computerId !== e.hand.computerId), e.hand]);
  if (e.event === 'LOWERED') {
    if (!cur.some((h) => h.computerId === e.computerId)) return cur;
    return orderHands(cur.filter((h) => h.computerId !== e.computerId));
  }
  return cur;
}

/** Số giây đã chờ (không âm khi đồng hồ máy chủ lệch nhanh hơn). */
export function waitingSeconds(raisedAt: string, now: number): number {
  const t = Date.parse(raisedAt);
  if (Number.isNaN(t)) return 0;
  return Math.max(0, Math.floor((now - t) / 1000));
}

/** "45 giây" · "3:05" · "1:02:03" (giờ:phút:giây). */
export function fmtWaiting(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return `${s} giây`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** Thời gian chờ trung bình cho báo cáo: null → "—", < 60 s → "45 giây", còn lại → "1 phút 35 giây". */
export function fmtAvgWait(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return '—';
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} giây`;
  const m = Math.floor(s / 60);
  return s % 60 ? `${m} phút ${s % 60} giây` : `${m} phút`;
}

/** Sự kiện có nên phát âm báo không: tin STUDENT mới (chưa có trong danh sách) hoặc giơ tay mới. */
export function isNewStudentMessage(cur: RoomMessage[], e: RoomMessageEvent): boolean {
  return e.event === 'NEW' && !!e.message && e.message.direction === 'STUDENT' && !e.message.readAt && !cur.some((m) => m.id === e.message.id);
}
export function isNewHand(cur: RaisedHand[], e: HandEvent): boolean {
  return e.event === 'RAISED' && !!e.hand && !cur.some((h) => h.computerId === e.hand.computerId);
}

export const LEVEL_LABEL: Record<MessageLevel, string> = { INFO: 'Thông báo', WARNING: 'Nhắc nhở', URGENT: 'Khẩn' };
