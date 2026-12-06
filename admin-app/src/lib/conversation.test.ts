import { describe, expect, it } from 'vitest';
import type { RaisedHand, RoomMessage } from '../api/types';
import {
  applyHandEvent,
  applyMessageEvent,
  computerThread,
  conversationComputers,
  fmtAvgWait,
  fmtWaiting,
  groupRoomMessages,
  isNewHand,
  isNewStudentMessage,
  markStudentRead,
  mergeMessages,
  orderHands,
  totalUnread,
  unreadByComputer,
  waitingSeconds,
} from './conversation';

let seq = 0;
const msg = (p: Partial<RoomMessage> & { id: number; computerId: number }): RoomMessage => ({
  roomId: 1,
  computerName: `PC${String(p.computerId).padStart(2, '0')}`,
  sessionId: 40,
  direction: 'STUDENT',
  messageId: null,
  replyTo: null,
  senderName: null,
  studentCode: null,
  studentName: null,
  level: null,
  body: `tin ${++seq}`,
  readAt: null,
  createdAt: `2026-11-29T09:00:${String(p.id % 60).padStart(2, '0')}`,
  ...p,
});
const teacher = (id: number, computerId: number, messageId: string, readAt: string | null = null) =>
  msg({ id, computerId, direction: 'TEACHER', messageId, senderName: 'Thầy A', level: 'INFO', body: 'Mở file bài 2', readAt });

const hand = (computerId: number, raisedAt: string, position = 0): RaisedHand => ({
  computerId,
  computerName: `PC${computerId}`,
  studentCode: null,
  studentName: null,
  note: null,
  raisedAt,
  position,
});

describe('mergeMessages / applyMessageEvent', () => {
  it('khử trùng theo id, sắp cũ → mới, cắt theo giới hạn', () => {
    const a = [msg({ id: 3, computerId: 1 }), msg({ id: 1, computerId: 1 })];
    const m = mergeMessages(a, [msg({ id: 2, computerId: 2 }), msg({ id: 3, computerId: 1, body: 'mới' })]);
    expect(m.map((x) => x.id)).toEqual([1, 2, 3]);
    expect(m[2].body).toBe('mới');
    expect(mergeMessages(m, [msg({ id: 4, computerId: 1 })], 2).map((x) => x.id)).toEqual([3, 4]);
  });
  it('bản REST cũ (chưa đọc) không xóa readAt đã biết', () => {
    const cur = [msg({ id: 1, computerId: 1, readAt: '2026-11-29T09:10:00' })];
    expect(mergeMessages(cur, [msg({ id: 1, computerId: 1 })])[0].readAt).toBe('2026-11-29T09:10:00');
  });
  it('NEW thêm tin; READ theo ids đặt readAt', () => {
    let cur: RoomMessage[] = [];
    cur = applyMessageEvent(cur, { event: 'NEW', message: msg({ id: 10, computerId: 5 }) }, 'x');
    cur = applyMessageEvent(cur, { event: 'NEW', message: teacher(11, 5, 'm-1') }, 'x');
    expect(cur).toHaveLength(2);
    cur = applyMessageEvent(cur, { event: 'READ', computerId: 5, ids: [11] }, '2026-11-29T09:20:00');
    expect(cur.find((m) => m.id === 11)?.readAt).toBe('2026-11-29T09:20:00');
    expect(cur.find((m) => m.id === 10)?.readAt).toBeNull();
  });
  it('READ không có ids → mọi tin STUDENT chưa đọc của máy đó', () => {
    const cur = [msg({ id: 1, computerId: 5 }), msg({ id: 2, computerId: 6 }), teacher(3, 5, 'm-2')];
    const next = applyMessageEvent(cur, { event: 'READ', computerId: 5, ids: [] }, 'T');
    expect(next.map((m) => m.readAt)).toEqual(['T', null, null]);
  });
  it('READ không trúng dòng nào → trả lại đúng mảng cũ (không render lại)', () => {
    const cur = [msg({ id: 1, computerId: 5, readAt: 'T0' })];
    expect(applyMessageEvent(cur, { event: 'READ', computerId: 5, ids: [1] }, 'T')).toBe(cur);
  });
  it('markStudentRead: 1 máy / cả phòng, không đụng tin TEACHER', () => {
    const cur = [msg({ id: 1, computerId: 5 }), msg({ id: 2, computerId: 6 }), teacher(3, 5, 'm-3')];
    expect(markStudentRead(cur, 5, 'T').map((m) => m.readAt)).toEqual(['T', null, null]);
    expect(markStudentRead(cur, null, 'T').map((m) => m.readAt)).toEqual(['T', 'T', null]);
  });
});

describe('đếm chưa đọc', () => {
  const list = [msg({ id: 1, computerId: 5 }), msg({ id: 2, computerId: 5 }), msg({ id: 3, computerId: 6, readAt: 'T' }), msg({ id: 4, computerId: 7 }), teacher(5, 8, 'm-9')];
  it('theo máy + tổng (chỉ tin STUDENT chưa đọc)', () => {
    expect(unreadByComputer(list)).toEqual({ 5: 2, 7: 1 });
    expect(totalUnread(list)).toBe(3);
  });
  it('danh sách máy có hội thoại: tin mới nhất lên đầu, kèm số chưa đọc', () => {
    expect(conversationComputers(list).map((c) => [c.computerId, c.unread])).toEqual([
      [8, 0],
      [7, 1],
      [6, 0],
      [5, 2],
    ]);
  });
  it('hội thoại 1 máy cũ → mới', () => {
    const t = computerThread([msg({ id: 9, computerId: 5 }), teacher(4, 5, 'm-1'), msg({ id: 6, computerId: 6 })], 5);
    expect(t.map((m) => m.id)).toEqual([4, 9]);
  });
});

describe('groupRoomMessages – chế độ "Cả phòng"', () => {
  it('gom tin TEACHER cùng messageId: gửi N máy · M đã hiểu', () => {
    const list = [teacher(1, 1, 'm-a', 'T'), teacher(2, 2, 'm-a'), teacher(3, 3, 'm-a', 'T'), msg({ id: 4, computerId: 2 }), teacher(5, 2, 'm-b')];
    const g = groupRoomMessages(list);
    expect(g.map((x) => x.kind)).toEqual(['teacher', 'student', 'teacher']);
    const first = g[0];
    if (first.kind !== 'teacher') throw new Error();
    expect(first.recipients).toBe(3);
    expect(first.understood).toBe(2);
    expect(first.computerNames).toEqual(['PC01', 'PC02', 'PC03']);
    expect(first.computerId).toBeNull();
    const last = g[2];
    if (last.kind !== 'teacher') throw new Error();
    expect(last.recipients).toBe(1);
    expect(last.computerId).toBe(2);
    expect('ids' in last).toBe(false);
  });
  it('tin TEACHER thiếu messageId (dữ liệu cũ) → mỗi dòng 1 nhóm', () => {
    const list = [msg({ id: 1, computerId: 1, direction: 'TEACHER' }), msg({ id: 2, computerId: 2, direction: 'TEACHER' })];
    expect(groupRoomMessages(list)).toHaveLength(2);
  });
  it('thứ tự theo dòng đầu của nhóm (id nhỏ nhất), không phụ thuộc thứ tự đầu vào', () => {
    const list = [msg({ id: 7, computerId: 1 }), teacher(3, 1, 'm-x'), teacher(9, 2, 'm-x')];
    expect(groupRoomMessages(list).map((x) => x.key)).toEqual(['tm-x', 's7']);
  });
});

describe('hàng chờ giơ tay', () => {
  it('orderHands sắp theo giờ giơ tay và đánh lại 1..n', () => {
    const h = orderHands([hand(3, '2026-11-29T09:05:00', 9), hand(1, '2026-11-29T09:01:00', 4), hand(2, '2026-11-29T09:03:00', 1)]);
    expect(h.map((x) => [x.computerId, x.position])).toEqual([
      [1, 1],
      [2, 2],
      [3, 3],
    ]);
  });
  it('RAISED thêm vào cuối; máy giơ lại → thay dòng cũ (không trùng)', () => {
    let q = [hand(1, '2026-11-29T09:01:00', 1)];
    q = applyHandEvent(q, { event: 'RAISED', hand: hand(2, '2026-11-29T09:02:00', 2) });
    q = applyHandEvent(q, { event: 'RAISED', hand: { ...hand(1, '2026-11-29T09:03:00', 2), note: 'Lỗi biên dịch' } });
    expect(q.map((x) => [x.computerId, x.position, x.note])).toEqual([
      [2, 1, null],
      [1, 2, 'Lỗi biên dịch'],
    ]);
  });
  it('LOWERED bỏ máy và dồn thứ tự; máy không có trong hàng → giữ nguyên mảng', () => {
    const q = orderHands([hand(1, '2026-11-29T09:01:00'), hand(2, '2026-11-29T09:02:00'), hand(3, '2026-11-29T09:03:00')]);
    const n = applyHandEvent(q, { event: 'LOWERED', computerId: 1, reason: 'TEACHER' });
    expect(n.map((x) => [x.computerId, x.position])).toEqual([
      [2, 1],
      [3, 2],
    ]);
    expect(applyHandEvent(n, { event: 'LOWERED', computerId: 99 })).toBe(n);
  });
  it('isNewHand / isNewStudentMessage – chỉ báo âm cho sự kiện mới thật', () => {
    const q = [hand(1, '2026-11-29T09:01:00', 1)];
    expect(isNewHand(q, { event: 'RAISED', hand: hand(2, '2026-11-29T09:02:00') })).toBe(true);
    expect(isNewHand(q, { event: 'RAISED', hand: hand(1, '2026-11-29T09:02:00') })).toBe(false);
    expect(isNewHand(q, { event: 'LOWERED', computerId: 1 })).toBe(false);
    const cur = [msg({ id: 1, computerId: 1 })];
    expect(isNewStudentMessage(cur, { event: 'NEW', message: msg({ id: 2, computerId: 1 }) })).toBe(true);
    expect(isNewStudentMessage(cur, { event: 'NEW', message: msg({ id: 1, computerId: 1 }) })).toBe(false);
    expect(isNewStudentMessage(cur, { event: 'NEW', message: teacher(3, 1, 'm-1') })).toBe(false);
  });
});

describe('định dạng thời gian chờ', () => {
  it('waitingSeconds không âm khi đồng hồ lệch', () => {
    const t = new Date(2026, 10, 29, 9, 0, 0).getTime();
    expect(waitingSeconds('2026-11-29T09:00:00', t + 95_400)).toBe(95);
    expect(waitingSeconds('2026-11-29T09:00:10', t)).toBe(0);
    expect(waitingSeconds('không phải ngày', t)).toBe(0);
  });
  it('fmtWaiting: giây → m:ss → h:mm:ss', () => {
    expect(fmtWaiting(0)).toBe('0 giây');
    expect(fmtWaiting(45)).toBe('45 giây');
    expect(fmtWaiting(65)).toBe('1:05');
    expect(fmtWaiting(3599)).toBe('59:59');
    expect(fmtWaiting(3723)).toBe('1:02:03');
  });
  it('fmtAvgWait cho báo cáo', () => {
    expect(fmtAvgWait(null)).toBe('—');
    expect(fmtAvgWait(42.4)).toBe('42 giây');
    expect(fmtAvgWait(95)).toBe('1 phút 35 giây');
    expect(fmtAvgWait(120)).toBe('2 phút');
  });
});
