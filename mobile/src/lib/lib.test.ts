import { describe, expect, it } from 'vitest';
import type { Computer } from '../api/types';
import { allSelected, applyEvent, applyMetrics, applyStatus, countByStatus, filterComputers, sortComputers, toggleSelectAll } from './computers';
import { countdown, formatScore, summarizeResult, timeAgo } from './format';
import { launchError, normalizeUrl } from './launch';
import { normalizeServerUrl, toWsUrl } from './serverUrl';
import { utf8Decode, utf8Encode } from './textCodec';

describe('serverUrl', () => {
  it('thêm http:// và cổng 8080 mặc định', () => {
    expect(normalizeServerUrl('192.168.1.10')).toBe('http://192.168.1.10:8080');
    expect(normalizeServerUrl(' 192.168.1.10:9000/abc ')).toBe('http://192.168.1.10:9000');
    expect(normalizeServerUrl('HTTP://Lab-Server:8080/')).toBe('http://Lab-Server:8080');
    expect(normalizeServerUrl('https://lab.vku.udn.vn')).toBe('https://lab.vku.udn.vn');
    expect(normalizeServerUrl('http://[::1]')).toBe('http://[::1]:8080');
  });
  it('báo lỗi tiếng Việt khi sai', () => {
    expect(() => normalizeServerUrl('')).toThrow('Chưa nhập');
    expect(() => normalizeServerUrl('10.0.0.1:99999')).toThrow('Cổng');
    expect(() => normalizeServerUrl('10.0.0.1:ab')).toThrow();
  });
  it('đổi sang địa chỉ WebSocket /ws-lab', () => {
    expect(toWsUrl('http://10.0.0.5:8080')).toBe('ws://10.0.0.5:8080/ws-lab');
    expect(toWsUrl('https://lab.vku.udn.vn')).toBe('wss://lab.vku.udn.vn/ws-lab');
  });
});

const pc = (id: number, name: string, status: Computer['status'] = 'ONLINE', extra: Partial<Computer> = {}): Computer => ({
  id,
  roomId: 1,
  computerName: name,
  ipAddress: `10.0.0.${id}`,
  macAddress: '',
  status,
  specs: null,
  lastHeartbeat: null,
  latestMetrics: status === 'OFFLINE' ? null : { cpuPercent: 10, ramPercent: 20, diskPercent: 30 },
  ...extra,
});

describe('computers', () => {
  it('sắp tên máy theo số tự nhiên', () => {
    expect(sortComputers([pc(1, 'PC10'), pc(2, 'PC2'), pc(3, 'PC1')]).map((c) => c.computerName)).toEqual(['PC1', 'PC2', 'PC10']);
  });
  it('cập nhật trạng thái, xóa chỉ số khi offline, thêm máy mới đúng phòng, bỏ máy chuyển phòng', () => {
    const list = [pc(1, 'PC1'), pc(2, 'PC2')];
    const ts = '2026-12-09T10:00:00';
    const off = applyStatus(list, { computerId: 1, roomId: 1, computerName: 'PC1', status: 'OFFLINE', ipAddress: '', timestamp: ts }, 1);
    expect(off[0].status).toBe('OFFLINE');
    expect(off[0].latestMetrics).toBeNull();
    expect(off[0].ipAddress).toBe('10.0.0.1');
    const added = applyStatus(list, { computerId: 9, roomId: 1, computerName: 'PC9', status: 'ONLINE', ipAddress: '10.0.0.9', timestamp: ts }, 1);
    expect(added.map((c) => c.id)).toEqual([1, 2, 9]);
    expect(applyStatus(list, { computerId: 9, roomId: 2, computerName: 'X', status: 'ONLINE', ipAddress: '', timestamp: ts }, 1)).toBe(list);
    const moved = applyStatus(list, { computerId: 2, roomId: 3, computerName: 'PC2', status: 'ONLINE', ipAddress: '', timestamp: ts }, 1);
    expect(moved.map((c) => c.id)).toEqual([1]);
    const lockedOffline = applyStatus(off, { computerId: 1, roomId: 1, computerName: 'PC1', status: 'OFFLINE', ipAddress: '', timestamp: ts, lockRequested: true }, 1);
    expect(lockedOffline[0].lockRequested).toBe(true);
  });
  it('gộp chỉ số + ứng dụng đang dùng; giữ giá trị cũ khi Server không gửi', () => {
    const list = [pc(1, 'PC1', 'ONLINE', { activeApp: { process: 'code.exe', title: 'main' }, idleSeconds: 5 })];
    const a = applyMetrics(list, { computerId: 1, cpuPercent: 90, ramPercent: 50, diskPercent: 40, timestamp: '' });
    expect(a[0].latestMetrics?.cpuPercent).toBe(90);
    expect(a[0].activeApp?.process).toBe('code.exe');
    const b = applyMetrics(a, { computerId: 1, cpuPercent: 1, ramPercent: 1, diskPercent: 1, timestamp: '', activeApp: null, idleSeconds: 300 });
    expect(b[0].activeApp).toBeNull();
    expect(b[0].idleSeconds).toBe(300);
    expect(applyMetrics(list, { computerId: 99, cpuPercent: 1, ramPercent: 1, diskPercent: 1, timestamp: '' })).toBe(list);
  });
  it('đặt / hủy lệnh nguồn đang đếm ngược', () => {
    const list = [pc(1, 'PC1')];
    const base = { computerId: 1, roomId: 1, computerName: 'PC1', timestamp: '' };
    const s = applyEvent(list, { ...base, type: 'POWER_SCHEDULED', action: 'LOGOFF', executeAt: '2026-12-09T10:01:00' });
    expect(s[0].pendingPower).toEqual({ action: 'LOGOFF', executeAt: '2026-12-09T10:01:00' });
    expect(applyEvent(s, { ...base, type: 'POWER_CANCELLED', action: 'LOGOFF' })[0].pendingPower).toBeNull();
    expect(applyEvent(list, { ...base, type: 'FAILSAFE' })).toBe(list);
  });
  it('đếm và lọc theo trạng thái / từ khóa', () => {
    const list = [pc(1, 'LAB-PC1'), pc(2, 'LAB-PC2', 'LOCKED'), pc(3, 'LAB-PC3', 'OFFLINE', { windowsUser: 'sv01' })];
    expect(countByStatus(list)).toEqual({ ALL: 3, ONLINE: 1, OFFLINE: 1, LOCKED: 1, IN_EXAM: 0 });
    expect(filterComputers(list, 'LOCKED', '').map((c) => c.id)).toEqual([2]);
    expect(filterComputers(list, 'ALL', 'SV01').map((c) => c.id)).toEqual([3]);
    expect(filterComputers(list, 'ALL', '10.0.0.2').map((c) => c.id)).toEqual([2]);
  });
  it('v1.19: tìm không phân biệt dấu tiếng Việt / dạng Unicode', () => {
    const list = [pc(1, 'PC1', 'ONLINE', { windowsUser: 'Nguyễn Văn Đức' }), pc(2, 'PC2')];
    expect(filterComputers(list, 'ALL', 'nguyen').map((c) => c.id)).toEqual([1]);
    expect(filterComputers(list, 'ALL', 'duc').map((c) => c.id)).toEqual([1]);
    expect(filterComputers(list, 'ALL', 'Nguyễn'.normalize('NFD')).map((c) => c.id)).toEqual([1]);
  });
  it('v1.19: Chọn tất cả / Bỏ chọn theo máy đang hiện, giữ máy đã chọn bị ẩn', () => {
    const sel = new Set([1, 2, 3]);
    // đổi bộ lọc: đang hiện 4,5,6 – chưa chọn máy nào → không phải "Bỏ chọn"
    expect(allSelected(sel, [4, 5, 6])).toBe(false);
    expect([...toggleSelectAll(sel, [4, 5, 6])].sort()).toEqual([1, 2, 3, 4, 5, 6]);
    // đã chọn hết máy đang hiện → bỏ chọn chỉ các máy đó
    expect([...toggleSelectAll(new Set([1, 2, 3, 4]), [3, 4])].sort()).toEqual([1, 2]);
    expect(allSelected(new Set([1]), [])).toBe(false);
  });
});

describe('format', () => {
  const now = Date.parse('2026-12-09T10:00:00');
  it('thời gian tương đối và đếm ngược', () => {
    expect(timeAgo('2026-12-09T09:59:50', now)).toBe('vừa xong');
    expect(timeAgo('2026-12-09T09:55:00', now)).toBe('5 phút trước');
    expect(timeAgo('2026-12-09T07:00:00', now)).toBe('3 giờ trước');
    expect(timeAgo(null, now)).toBe('—');
    expect(countdown('2026-12-09T10:01:05', now)).toBe('01:05');
    expect(countdown('2026-12-09T09:00:00', now)).toBe('00:00');
  });
  it('tóm tắt kết quả lệnh', () => {
    expect(summarizeResult({ dispatched: [1, 2], skippedOffline: [3], skippedInExam: [], skippedOnline: [] })).toBe('Đã gửi tới 2 máy · 1 máy ngoại tuyến');
    expect(summarizeResult({ dispatched: [3], skippedOffline: [], skippedInExam: [], skippedOnline: [1] }, true)).toBe(
      'Đã gửi tín hiệu bật tới 1 máy · 1 máy đang bật sẵn',
    );
    expect(summarizeResult({ dispatched: [], skippedOffline: [], skippedInExam: [4] })).toBe('Đã gửi tới 0 máy · 1 máy đang thi (bỏ qua)');
  });
  it('điểm 1 chữ số thập phân, dấu phẩy', () => {
    expect(formatScore(8)).toBe('8');
    expect(formatScore(7.25)).toBe('7,3');
    expect(formatScore(null)).toBe('—');
  });
});

describe('launch', () => {
  it('tự thêm giao thức', () => {
    expect(normalizeUrl('lms.vku.udn.vn')).toBe('https://lms.vku.udn.vn');
    expect(normalizeUrl('10.0.0.5:8080/de')).toBe('http://10.0.0.5:8080/de');
    expect(normalizeUrl('https://a.b')).toBe('https://a.b');
  });
  it('kiểm tra giống Server', () => {
    expect(launchError('URL', '')).toMatch('Nhập địa chỉ');
    expect(launchError('URL', 'ftp://x.y')).toMatch('http');
    expect(launchError('URL', 'https://lms.vku.udn.vn/de-thi')).toBeNull();
    expect(launchError('PROGRAM', 'C:\\a"b.exe')).toMatch('dấu "');
    expect(launchError('PROGRAM', 'notepad', 'a\nb')).toMatch('xuống dòng');
    expect(launchError('PROGRAM', 'notepad', 'C:\\BaiTap\\de.txt')).toBeNull();
  });
});

describe('textCodec (bù TextEncoder/TextDecoder cho STOMP)', () => {
  it('mã hóa / giải mã UTF-8 khớp chuẩn, kể cả tiếng Việt và emoji', () => {
    for (const s of ['MESSAGE\ndestination:/topic/x\n\n{"a":1}\u0000', 'Nguyễn Văn Ấn – đã hiểu ✓', '😀 ok', '']) {
      const mine = utf8Encode(s);
      expect(Array.from(mine)).toEqual(Array.from(new TextEncoder().encode(s)));
      expect(utf8Decode(mine)).toBe(s);
      expect(utf8Decode(mine.buffer as ArrayBuffer)).toBe(s);
    }
  });
});
