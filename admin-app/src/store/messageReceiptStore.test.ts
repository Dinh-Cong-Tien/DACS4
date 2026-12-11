import { describe, expect, it } from 'vitest';
import { useAuth } from './authStore';
import { applyRead, markRead, receiptSummary, trackMessage, useMessageReceipts, type TrackedMessage } from './messageReceiptStore';

const msg = (): TrackedMessage => ({ id: 'm-1', text: 'Lưu bài', level: 'WARNING', sentAt: 0, recipients: { 1: 'PC01', 2: 'PC02', 10: 'PC10' }, read: {} });

describe('theo dõi đã xem tin nhắn (v1.7)', () => {
  it('applyRead: chỉ người nhận, chỉ 1 lần, đúng tin', () => {
    const m = msg();
    const a = applyRead(m, 'm-1', 2, 100)!;
    expect(a.read).toEqual({ 2: 100 });
    expect(applyRead(a, 'm-1', 2, 200)).toBe(a); // trùng
    expect(applyRead(a, 'm-1', 99, 200)).toBe(a); // không phải người nhận
    expect(applyRead(a, 'm-2', 1, 200)).toBe(a); // tin khác
    expect(applyRead(null, 'm-1', 1, 0)).toBeNull();
  });
  it('receiptSummary: đếm và máy chưa xem sắp theo tên số', () => {
    const m = { ...msg(), read: { 2: 1 } };
    expect(receiptSummary(m)).toEqual({ read: 1, total: 3, unread: ['PC01', 'PC10'] });
  });
  it('trackMessage + markRead cập nhật store', () => {
    trackMessage('m-9', 'x', 'URGENT', { 5: 'PC05' });
    expect(useMessageReceipts.getState().open).toBe(true);
    markRead('m-9', 5);
    expect(receiptSummary(useMessageReceipts.getState().current!).read).toBe(1);
  });
  it('v1.19: đăng xuất xóa bảng theo dõi của phiên trước', () => {
    useAuth.getState().setSession('t', { id: 1, username: 'gv', role: 'ROLE_TEACHER' } as never, 3600);
    trackMessage('m-9', 'Nộp bài', 'INFO', { 1: 'PC01' });
    expect(useMessageReceipts.getState().open).toBe(true);
    useAuth.getState().logout('manual');
    expect(useMessageReceipts.getState()).toMatchObject({ current: null, open: false });
  });
});
