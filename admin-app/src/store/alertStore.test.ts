import { beforeEach, describe, expect, it } from 'vitest';
import type { ResourceAlert, ResourceAlertEvent } from '../api/types';
import { applyResourceEvent, mergeFeed, seedResourceAlerts, useAlerts, type ActiveAlert } from './alertStore';

const alert = (id: number, over: Partial<ResourceAlert> = {}): ResourceAlert => ({
  id,
  computerId: 1,
  computerName: 'LAB01-PC01',
  roomId: 1,
  metric: 'CPU',
  thresholdPercent: 90,
  peakPercent: 97.3,
  status: 'OPEN',
  startedAt: '2026-11-11T09:30:00',
  resolvedAt: null,
  acknowledgedBy: null,
  acknowledgedAt: null,
  ...over,
});
const ev = (event: ResourceAlertEvent['event'], a: ResourceAlert): ResourceAlertEvent => ({ event, alert: a });

describe('applyResourceEvent', () => {
  it('OPENED mới → thêm đầu danh sách và +1 chưa đọc', () => {
    const r1 = applyResourceEvent([], 0, ev('OPENED', alert(1)), 100);
    const r2 = applyResourceEvent(r1.list, r1.unread, ev('OPENED', alert(2)), 200);
    expect(r2.unread).toBe(2);
    expect(r2.list.map((x) => x.alert.id)).toEqual([2, 1]);
  });
  it('OPENED trùng id (kết nối lại) → không tăng chưa đọc', () => {
    const r1 = applyResourceEvent([], 0, ev('OPENED', alert(1)), 100);
    const r2 = applyResourceEvent(r1.list, r1.unread, ev('OPENED', alert(1, { peakPercent: 99 })), 200);
    expect(r2.unread).toBe(1);
    expect(r2.list).toHaveLength(1);
    expect(r2.list[0].alert.peakPercent).toBe(99);
    expect(r2.list[0].receivedAt).toBe(100);
  });
  it('RESOLVED / ACKED cập nhật mục đã có, không thêm, không tăng chưa đọc', () => {
    const r1 = applyResourceEvent([], 0, ev('OPENED', alert(1)), 100);
    const r2 = applyResourceEvent(r1.list, r1.unread, ev('ACKED', alert(1, { acknowledgedBy: 'teacher' })));
    expect(r2.unread).toBe(1);
    expect(r2.list[0].alert.acknowledgedBy).toBe('teacher');
    const r3 = applyResourceEvent(r2.list, r2.unread, ev('RESOLVED', alert(1, { status: 'RESOLVED' })));
    expect(r3.list[0].alert.status).toBe('RESOLVED');
    expect(r3.unread).toBe(1);
  });
  it('RESOLVED của cảnh báo chưa thấy → bỏ qua (giữ nguyên tham chiếu)', () => {
    const list = applyResourceEvent([], 0, ev('OPENED', alert(1))).list;
    const r = applyResourceEvent(list, 1, ev('RESOLVED', alert(9, { status: 'RESOLVED' })));
    expect(r.list).toBe(list);
    expect(r.unread).toBe(1);
  });
  it('giới hạn 50 mục', () => {
    let s = { list: [] as ReturnType<typeof applyResourceEvent>['list'], unread: 0 };
    for (let i = 1; i <= 60; i++) s = applyResourceEvent(s.list, s.unread, ev('OPENED', alert(i)), i);
    expect(s.list).toHaveLength(50);
    expect(s.list[0].alert.id).toBe(60);
    expect(s.unread).toBe(60);
  });
});

describe('mergeFeed', () => {
  it('gộp vi phạm ca thi + cảnh báo tài nguyên theo thời điểm nhận, mới nhất trước', () => {
    const exam: ActiveAlert[] = [
      { key: 'e2', receivedAt: 300, examId: 1, computerId: 2, computerName: 'PC02', violationType: 'FOCUS_LOST', details: null, detectedAt: '' },
      { key: 'e1', receivedAt: 100, examId: 1, computerId: 1, computerName: 'PC01', violationType: 'VM_DETECTED', details: null, detectedAt: '' },
    ];
    const res = [{ key: 'res:5', alert: alert(5), receivedAt: 200 }];
    const f = mergeFeed(exam, res);
    expect(f.map((x) => x.kind + ':' + x.key)).toEqual(['exam:e2', 'resource:res:5', 'exam:e1']);
    expect(mergeFeed(exam, res, 2)).toHaveLength(2);
  });
});

describe('useAlerts.pushResource / markRead', () => {
  beforeEach(() => useAlerts.setState({ alerts: [], history: [], resource: [], unread: 0, flashing: {} }));
  it('chuông đếm cảnh báo tài nguyên mới, markRead về 0', () => {
    useAlerts.getState().pushResource(ev('OPENED', alert(1)));
    useAlerts.getState().pushResource(ev('ACKED', alert(1, { acknowledgedBy: 'admin' })));
    useAlerts.getState().pushResource(ev('OPENED', alert(2, { metric: 'RAM' })));
    expect(useAlerts.getState().unread).toBe(2);
    expect(useAlerts.getState().resource).toHaveLength(2);
    useAlerts.getState().markRead();
    expect(useAlerts.getState().unread).toBe(0);
    expect(useAlerts.getState().resource).toHaveLength(2);
  });
});

describe('seedResourceAlerts (nạp cảnh báo đang mở khi đăng nhập / kết nối lại)', () => {
  it('thêm cảnh báo đang mở, chỉ tính chưa đọc với cảnh báo chưa ai xác nhận, sắp theo startedAt', () => {
    const r = seedResourceAlerts([], 0, [
      alert(3, { startedAt: '2026-11-11T09:40:00' }),
      alert(2, { startedAt: '2026-11-11T09:35:00', acknowledgedBy: 'teacher' }),
      alert(1, { startedAt: '2026-11-11T09:30:00' }),
    ]);
    expect(r.list.map((x) => x.alert.id)).toEqual([3, 2, 1]);
    expect(r.unread).toBe(2);
    expect(r.list[0].receivedAt).toBe(new Date('2026-11-11T09:40:00').getTime());
  });
  it('không trùng với sự kiện live đã nhận; nạp lại khi kết nối lại không đếm lại', () => {
    const live = applyResourceEvent([], 0, ev('OPENED', alert(5)), 100);
    const r1 = seedResourceAlerts(live.list, live.unread, [alert(5), alert(6)]);
    expect(r1.list.filter((x) => x.alert.id === 5)).toHaveLength(1);
    expect(r1.unread).toBe(2);
    const r2 = seedResourceAlerts(r1.list, 0, [alert(5), alert(6)]);
    expect(r2.list).toBe(r1.list);
    expect(r2.unread).toBe(0);
  });
  it('bỏ cảnh báo đã nhận RESOLVED trong lúc chờ REST (phản hồi đến muộn)', () => {
    const r = seedResourceAlerts([], 0, [alert(7), alert(8)], { closed: new Set([7]) });
    expect(r.list.map((x) => x.alert.id)).toEqual([8]);
    expect(r.unread).toBe(1);
  });
  it('danh sách đầy đủ: mục OPEN trong chuông không còn mở → đánh dấu đã đóng; danh sách bị cắt → giữ nguyên', () => {
    const live = applyResourceEvent([], 0, ev('OPENED', alert(9)), 100);
    expect(seedResourceAlerts(live.list, 1, [], { complete: false }).list).toBe(live.list);
    const r = seedResourceAlerts(live.list, 1, [], { complete: true });
    expect(r.list[0].alert.status).toBe('RESOLVED');
    expect(r.unread).toBe(1);
  });
  it('store: RESOLVED qua STOMP trước khi REST về → seedResource không mở lại', () => {
    useAlerts.setState({ alerts: [], history: [], resource: [], unread: 0, flashing: {} });
    useAlerts.getState().pushResource(ev('RESOLVED', alert(11, { status: 'RESOLVED' })));
    useAlerts.getState().seedResource([alert(11), alert(12)], true);
    expect(useAlerts.getState().resource.map((x) => x.alert.id)).toEqual([12]);
    expect(useAlerts.getState().unread).toBe(1);
  });
});
