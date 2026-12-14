// Bảng tính năng bổ sung FT-01..FT-15 – kiểm thử các hàm thuần.
import { describe, expect, it } from 'vitest';
import type { Computer, RaisedHand, ResourceAlert } from '../api/types';
import { groupAlerts, filterAlerts } from './alertGroups';
import { isSnoozed } from './alertSnooze';
import { buildAttention } from './attention';
import { unconfirmed, undoTargets } from './commandFollowup';
import { dbHealthNotice, DB_SLOW_MS } from './connectionStatus';
import { NOTIFY_GAP_MS, shouldNotify } from './desktopNotify';
import { columnsOf, nextIndex } from './gridNav';
import { afterHead, afterMore, appendPage, mergeHead, nextPage } from './paging';
import { mergeBlockPolicy, runSteps, summarizeSteps } from './sessionScript';
import { examPdfFileName, scoreBuckets } from '../components/ExamPrintView';
import { placeCard } from '../components/OnboardingTour';
import { filterCommands } from '../components/CommandPalette';

const pc = (id: number, status: Computer['status'], extra: Partial<Computer> = {}): Computer =>
  ({ id, computerName: `PC${id}`, ipAddress: '', macAddress: '', status, specs: null, lastHeartbeat: null, latestMetrics: null, ...extra }) as Computer;

describe('FT-03 hàng Cần chú ý', () => {
  const computers = { 1: pc(1, 'ONLINE'), 2: pc(2, 'ONLINE'), 3: pc(3, 'OFFLINE'), 9: pc(9, 'ONLINE') };
  const base = {
    computers,
    flashing: {},
    violations: [],
    hands: [] as RaisedHand[],
    usb: {},
    resource: [],
    unread: {},
    inSession: false,
    roomIds: new Set([1, 2, 3]),
  };

  it('sắp theo mức độ: vi phạm → giơ tay → ngoại tuyến (khi đang học) → tin chưa đọc', () => {
    const items = buildAttention({
      ...base,
      flashing: { 2: 1000 },
      violations: [{ computerId: 2, violationType: 'FOCUS_LOST', receivedAt: 1000 }],
      hands: [{ computerId: 1, computerName: 'PC1', studentCode: null, studentName: null, note: 'Lỗi', raisedAt: '2026-12-12T01:00:00Z', position: 1 }],
      unread: { 1: 2 },
      inSession: true,
    });
    expect(items.map((i) => i.kind)).toEqual(['violation', 'hand', 'offline', 'unread']);
    expect(items[0].detail).toContain('Vi phạm');
    expect(items[2].title).toBe('1 máy ngoại tuyến');
  });

  it('ngoài giờ học không báo máy tắt; bỏ máy phòng khác; tài nguyên đã xác nhận không vào hàng', () => {
    const res = (computerId: number, ack: string | null) =>
      ({ computerId, computerName: `PC${computerId}`, metric: 'CPU', peakPercent: 95, status: 'OPEN', acknowledgedAt: ack, startedAt: '2026-12-12T01:00:00Z' }) as const;
    const items = buildAttention({ ...base, flashing: { 9: 1 }, resource: [res(1, null), res(2, '2026-12-12T01:01:00Z')] });
    expect(items.map((i) => i.key)).toEqual(['r:1']);
  });
});

describe('FT-04 kiểm tra kết quả khóa', () => {
  it('máy đã nhận lệnh mà chưa đổi trạng thái → báo; bỏ máy ngoại tuyến / đang thi', () => {
    const cs = { 1: pc(1, 'LOCKED'), 2: pc(2, 'ONLINE'), 3: pc(3, 'OFFLINE'), 4: pc(4, 'IN_EXAM') };
    expect(unconfirmed(cs, [1, 2, 3, 4], true)).toEqual([2]);
    expect(unconfirmed(cs, [1, 2], false)).toEqual([1]);
  });
});

describe('FT-05 bảng lệnh', () => {
  const cmds = [
    { id: 'a', label: 'Khóa máy đang chọn', group: 'Phòng máy', run: () => {} },
    { id: 'b', label: 'Mở Cảnh báo', group: 'Chuyển trang', run: () => {} },
    { id: 'c', label: 'Khóa cả phòng', group: 'Phòng máy', disabled: true, run: () => {} },
  ];
  it('tìm không dấu; lệnh bị vô hiệu ẩn khi đang tìm', () => {
    expect(filterCommands(cmds, 'canh bao').map((c) => c.id)).toEqual(['b']);
    expect(filterCommands(cmds, 'khoa').map((c) => c.id)).toEqual(['a']);
    expect(filterCommands(cmds, '')).toHaveLength(3);
  });
});

describe('FT-06 kịch bản buổi học', () => {
  it('bước lỗi không chặn bước sau; tóm tắt nêu bước lỗi', async () => {
    const r = await runSteps([
      { label: 'Mở khóa cả phòng', run: async () => '14 máy' },
      { label: 'Bật chặn ứng dụng', run: async () => Promise.reject(new Error('Mất kết nối')) },
      { label: 'Khác', run: async () => undefined },
    ]);
    expect(r.map((x) => x.ok)).toEqual([true, false, true]);
    const s = summarizeSteps(r);
    expect(s.ok).toBe(false);
    expect(s.body).toContain('Bật chặn ứng dụng (Mất kết nối)');
    expect(summarizeSteps([r[0]]).body).toBe('Mở khóa cả phòng: 14 máy');
  });
});

describe('FT-07 cảnh báo', () => {
  const a = (id: number, computerId: number, metric: ResourceAlert['metric'], status: ResourceAlert['status'], ack: string | null = null): ResourceAlert => ({
    id,
    computerId,
    computerName: `PC${computerId}`,
    roomId: 1,
    metric,
    thresholdPercent: 90,
    peakPercent: 95,
    status,
    startedAt: '2026-12-12T01:00:00Z',
    resolvedAt: null,
    acknowledgedBy: ack,
    acknowledgedAt: ack,
  });
  const rows = [a(5, 1, 'CPU', 'RESOLVED'), a(4, 1, 'CPU', 'OPEN'), a(3, 1, 'CPU', 'OPEN'), a(2, 2, 'RAM', 'OPEN', 'gv')];

  it('gộp theo máy + chỉ số, dòng đại diện ưu tiên cảnh báo đang mở', () => {
    const g = groupAlerts(rows, true);
    expect(g).toHaveLength(2);
    expect(g[0].alert.id).toBe(4);
    expect(g[0].count).toBe(3);
    expect(g[0].unackedIds).toEqual([4, 3]);
    expect(groupAlerts(rows, false)).toHaveLength(4);
  });

  it('lọc theo chỉ số và tên máy', () => {
    expect(filterAlerts(rows, { metric: 'RAM', query: '' }).map((r) => r.id)).toEqual([2]);
    expect(filterAlerts(rows, { metric: 'ALL', query: 'pc1' })).toHaveLength(3);
  });

  it('tạm hoãn hết hạn đúng giờ', () => {
    expect(isSnoozed({ 7: 1000 }, 7, 999)).toBe(true);
    expect(isSnoozed({ 7: 1000 }, 7, 1000)).toBe(false);
    expect(isSnoozed({}, 7, 0)).toBe(false);
  });

  it('thông báo desktop chỉ khi app không ở phía trước, cách nhau ≥ 20 giây', () => {
    expect(shouldNotify({ enabled: true, hidden: false, focused: true, now: 0 })).toBe(false);
    expect(shouldNotify({ enabled: true, hidden: true, focused: false, now: 0 })).toBe(true);
    expect(shouldNotify({ enabled: true, hidden: false, focused: false, last: 0, now: NOTIFY_GAP_MS - 1 })).toBe(false);
    expect(shouldNotify({ enabled: false, hidden: true, focused: false, now: 0 })).toBe(false);
  });
});

describe('FT-08 báo cáo PDF bài kiểm tra', () => {
  it('phổ điểm 5 khoảng, điểm 10 vào khoảng cuối', () => {
    expect(scoreBuckets([0, 1.9, 2, 7.5, 10]).map((b) => b.count)).toEqual([2, 1, 0, 1, 1]);
  });
  it('tên file bỏ dấu, không ký tự lạ', () => {
    expect(examPdfFileName({ id: 41, title: 'Kiểm tra giữa kỳ – Cấu trúc dữ liệu' })).toBe('BaoCao_Kiem_tra_giua_ky_Cau_truc_du_lieu_41.pdf');
  });
});

describe('FT-10 di chuyển trong lưới bằng phím', () => {
  it('đếm cột theo hàng đầu, mũi tên lên/xuống nhảy 1 hàng', () => {
    const cols = columnsOf([10, 10, 10, 10, 200, 200]);
    expect(cols).toBe(4);
    expect(nextIndex('ArrowDown', 1, 6, cols)).toBe(5);
    expect(nextIndex('ArrowDown', 3, 6, cols)).toBe(3); // không có thẻ bên dưới
    expect(nextIndex('ArrowUp', 5, 6, cols)).toBe(1);
    expect(nextIndex('ArrowRight', 5, 6, cols)).toBe(5);
    expect(nextIndex('End', 0, 6, cols)).toBe(5);
    expect(nextIndex('x', 0, 6, cols)).toBeNull();
  });
});

describe('FT-12 tải thêm', () => {
  const r = (id: number) => ({ id });
  it('nối trang bỏ trùng; làm mới giữ trang cũ; hết dữ liệu khi trang thiếu', () => {
    expect(appendPage([r(5), r(4)], [r(4), r(3)]).map((x) => x.id)).toEqual([5, 4, 3]);
    expect(mergeHead([r(7), r(6)], [r(6), r(5), r(4)], 2).map((x) => x.id)).toEqual([7, 6, 5, 4]);
    expect(mergeHead([r(7)], [r(6)], 2).map((x) => x.id)).toEqual([7]);
    const head = afterHead(null, 100, 100);
    expect(nextPage(head)).toBe(1);
    const two = afterMore(head, 100, 100);
    expect(nextPage(two)).toBe(2);
    // tự làm mới trang đầu (có 5 dòng mới) không làm trang kế nhảy cóc, không làm hiện lại nút khi đã hết
    expect(nextPage(afterHead(two, 100, 100))).toBe(2);
    const end = afterMore(two, 40, 100);
    expect(nextPage(end)).toBeNull();
    expect(nextPage(afterHead(end, 100, 100))).toBeNull();
    expect(nextPage(afterHead(null, 30, 100))).toBeNull();
  });
});

describe('FT-13 trạng thái CSDL', () => {
  it('chỉ báo khi CSDL lỗi hoặc chậm', () => {
    expect(dbHealthNotice(null)).toBeNull();
    expect(dbHealthNotice({ db: 'UP', dbLatencyMs: 40 })).toBeNull();
    expect(dbHealthNotice({ db: 'UP', dbLatencyMs: DB_SLOW_MS })).toContain('chậm');
    expect(dbHealthNotice({ db: 'DOWN' })).toContain('không kết nối');
  });
});

describe('FT-15 hướng dẫn lần đầu', () => {
  it('hộp hướng dẫn nằm dưới phần tử, sát đáy thì lật lên trên, không tràn cửa sổ', () => {
    expect(placeCard({ top: 100, bottom: 140, left: 20 }, 1440, 900)).toEqual({ top: 152, left: 20 });
    expect(placeCard({ top: 800, bottom: 840, left: 1300 }, 1440, 900)).toEqual({ top: 598, left: 1088 });
  });
});

describe('FT-04 undoTargets', () => {
  const c = (id: number, status: Computer['status'], lockRequested = false) => ({ id, status, lockRequested });
  it('Hoàn tác Khóa không mở khóa máy đã khóa sẵn hoặc đang thi', () => {
    expect(undoTargets([c(1, 'ONLINE'), c(2, 'LOCKED'), c(3, 'IN_EXAM'), c(4, 'OFFLINE'), c(5, 'OFFLINE', true)], true)).toEqual([1, 4]);
  });
  it('Hoàn tác Mở khóa chỉ khóa lại máy trước đó đang khóa', () => {
    expect(undoTargets([c(1, 'ONLINE'), c(2, 'LOCKED'), c(5, 'OFFLINE', true)], false)).toEqual([2, 5]);
  });
});

describe('FT-06 mergeBlockPolicy', () => {
  it('gộp vào danh sách đen hiện có, giữ thông báo; bỏ qua khi đang danh sách trắng', () => {
    expect(mergeBlockPolicy({ mode: 'OFF', processes: ['x.exe'], message: 'm' }, ['zalo.exe'])).toEqual({ mode: 'BLACKLIST', processes: ['zalo.exe'], message: 'm' });
    expect(mergeBlockPolicy({ mode: 'BLACKLIST', processes: ['Steam.exe'], message: 'Tập trung' }, ['steam.exe', 'zalo.exe'])).toEqual({
      mode: 'BLACKLIST',
      processes: ['Steam.exe', 'zalo.exe'],
      message: 'Tập trung',
    });
    expect(mergeBlockPolicy({ mode: 'WHITELIST', processes: ['code.exe'], message: null }, ['zalo.exe'])).toBeNull();
  });
});

describe('FT-06 mergeBlockPolicy – biên', () => {
  it('đã chặn đủ → không gửi lại; không vượt 200 tiến trình', () => {
    expect(mergeBlockPolicy({ mode: 'BLACKLIST', processes: ['zalo.exe'], message: null }, ['Zalo.exe'])).toBeNull();
    const full = Array.from({ length: 199 }, (_, i) => `p${i}.exe`);
    expect(mergeBlockPolicy({ mode: 'BLACKLIST', processes: full, message: null }, ['a.exe', 'b.exe'])!.processes).toHaveLength(200);
  });
});
