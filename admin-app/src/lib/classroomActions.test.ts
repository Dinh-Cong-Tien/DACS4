import { describe, expect, it } from 'vitest';
import { applyResult, launchError, markNoReply, normalizeUrl, tally, type ResultRow } from './classroomActions';
import { powerText } from './format';

describe('normalizeUrl', () => {
  it('giữ địa chỉ đã có giao thức', () => {
    expect(normalizeUrl(' https://lms.vku.udn.vn/de ')).toBe('https://lms.vku.udn.vn/de');
    expect(normalizeUrl('http://a.b')).toBe('http://a.b');
  });
  it('thêm https cho tên miền, http cho IP / localhost', () => {
    expect(normalizeUrl('lms.vku.udn.vn')).toBe('https://lms.vku.udn.vn');
    expect(normalizeUrl('10.0.0.5:8080/de')).toBe('http://10.0.0.5:8080/de');
    expect(normalizeUrl('localhost:3000')).toBe('http://localhost:3000');
  });
  it('không đoán bừa', () => {
    expect(normalizeUrl('abc')).toBe('abc');
    expect(normalizeUrl('')).toBe('');
  });
});

describe('launchError', () => {
  it('URL hợp lệ / không hợp lệ', () => {
    expect(launchError('URL', 'https://a.b')).toBeNull();
    expect(launchError('URL', '')).toContain('Nhập');
    expect(launchError('URL', 'javascript:alert(1)')).toContain('http');
    expect(launchError('URL', 'file:///C:/x')).toContain('http');
    expect(launchError('URL', 'ftp://a.b')).toContain('http');
    expect(launchError('URL', 'https://a.b/' + 'x'.repeat(2000))).toContain('2000');
  });
  it('chương trình', () => {
    expect(launchError('PROGRAM', 'notepad')).toBeNull();
    expect(launchError('PROGRAM', '%USERPROFILE%\\Desktop\\BaiTap', 'a.txt')).toBeNull();
    expect(launchError('PROGRAM', '  ')).toContain('Nhập');
    expect(launchError('PROGRAM', 'a"b')).toContain('"');
    expect(launchError('PROGRAM', 'x'.repeat(261))).toContain('260');
    expect(launchError('PROGRAM', 'a', 'x'.repeat(501))).toContain('500');
    expect(launchError('PROGRAM', 'a', 'x\ny')).toContain('xuống dòng');
  });
});

describe('bảng kết quả', () => {
  const rows: ResultRow[] = [
    { computerId: 1, name: 'PC01', state: 'PENDING', detail: null },
    { computerId: 2, name: 'PC02', state: 'PENDING', detail: null },
    { computerId: 3, name: 'PC03', state: 'PENDING', detail: null },
  ];
  it('áp kết quả, bỏ máy lạ, không đổi kết quả đã có', () => {
    let r = applyResult(rows, 1, true, null);
    r = applyResult(r, 2, false, 'Không tìm thấy chương trình');
    expect(applyResult(r, 9, true, null)).toBe(r);
    expect(applyResult(r, 1, false, 'x')).toBe(r);
    expect(tally(r)).toEqual({ ok: 1, failed: 1, pending: 1, noReply: 0, total: 3 });
    expect(r[1].detail).toBe('Không tìm thấy chương trình');
  });
  it('hết giờ → chưa phản hồi, kết quả muộn vẫn nhận', () => {
    let r = markNoReply(applyResult(rows, 1, true, null));
    expect(tally(r)).toEqual({ ok: 1, failed: 0, pending: 0, noReply: 2, total: 3 });
    expect(markNoReply(r)).toBe(r);
    r = applyResult(r, 3, true, null);
    expect(tally(r).ok).toBe(2);
  });
});

describe('powerText', () => {
  it('chữ theo loại lệnh nguồn', () => {
    expect(powerText('REBOOT').short).toBe('Khởi động lại');
    expect(powerText('LOGOFF')).toEqual({ short: 'Đăng xuất', verb: 'đăng xuất', noun: 'đăng xuất' });
    expect(powerText('SHUTDOWN').noun).toBe('tắt máy');
    expect(powerText(undefined).short).toBe('Tắt');
  });
});

describe('sự kiện đến sớm (v1.19)', () => {
  it('recentComputerEvents giữ 60 s rồi bỏ', async () => {
    const { emitComputerEvent, recentComputerEvents } = await import('./computerEvents');
    const ev = { type: 'LAUNCH_RESULT', launchId: 'l-x', ok: true, error: null, computerId: 1, roomId: 1, computerName: 'PC01', timestamp: '' } as const;
    emitComputerEvent(ev, 1_000);
    expect(recentComputerEvents((e) => e.type === 'LAUNCH_RESULT', 30_000)).toHaveLength(1);
    expect(recentComputerEvents(() => true, 70_000)).toHaveLength(0);
    emitComputerEvent({ ...ev, launchId: 'l-y' }, 200_000); // dọn mục cũ
    expect(recentComputerEvents(() => true, 200_000).map((e) => (e as { launchId: string }).launchId)).toEqual(['l-y']);
  });
});

describe('gửi nhiều file (v1.19+)', () => {
  const names = new Map([
    [1, 'PC01'],
    [2, 'PC02'],
  ]);
  const sends = [
    { transferId: 'f-a', fileName: 'a.pdf', dispatched: [1, 2] },
    { transferId: 'f-b', fileName: 'b.zip', dispatched: [1] },
  ];
  it('gộp kết quả theo máy', async () => {
    const { fileRows, setFileState } = await import('./classroomActions');
    let st = setFileState({}, 'f-a', 1, true, null);
    let rows = fileRows(sends, st, names, false);
    expect(rows.map((r) => [r.name, r.state, r.detail])).toEqual([
      ['PC01', 'PENDING', 'Đã nhận 1/2 file'],
      ['PC02', 'PENDING', null],
    ]);
    st = setFileState(st, 'f-b', 1, true, null);
    st = setFileState(st, 'f-a', 2, false, 'Hết dung lượng');
    expect(setFileState(st, 'f-a', 2, true, null)).toBe(st); // kết quả đầu tiên giữ nguyên
    rows = fileRows(sends, st, names, false);
    expect(rows[0]).toMatchObject({ state: 'OK', detail: '2 file' });
    expect(rows[1]).toMatchObject({ state: 'FAILED', detail: 'Hết dung lượng' });
    // máy nhận 2 file, 1 lỗi → ghi tên file
    const r2 = fileRows(sends, setFileState(setFileState({}, 'f-a', 1, true, null), 'f-b', 1, false, 'x'), names, true);
    expect(r2[0]).toMatchObject({ state: 'FAILED', detail: 'b.zip: x' });
    expect(r2[1]).toMatchObject({ state: 'NO_REPLY' });
  });
  it('kiểm tra file chọn + bỏ trùng', async () => {
    const { filesError, mergeFiles, SEND_FILE_MAX_COUNT } = await import('./classroomActions');
    const f = (name: string, size: number, lastModified = 1) => ({ name, size, lastModified });
    expect(filesError([], 50)).toBeNull();
    expect(filesError([f('a', 10)], 50)).toBeNull();
    expect(filesError([f('a', 51)], 50)).toContain('“a”');
    expect(filesError([f('a', 0)], 50)).toContain('rỗng');
    expect(filesError(Array.from({ length: SEND_FILE_MAX_COUNT + 1 }, (_, i) => f(`f${i}`, 1)), 50)).toContain(`${SEND_FILE_MAX_COUNT}`);
    expect(mergeFiles([f('a', 1)], [f('a', 1), f('a', 2), f('b', 1)]).map((x) => `${x.name}${x.size}`)).toEqual(['a1', 'a2', 'b1']);
  });
});

describe('lệnh mở hay dùng (v1.19+)', () => {
  it('ghi nhận, ghim, xóa, giới hạn', async () => {
    const m = await import('./classroomActions');
    let l = m.recordLaunch([], { kind: 'URL', target: 'https://a.vn', args: '' }, 1);
    l = m.recordLaunch(l, { kind: 'PROGRAM', target: 'notepad', args: '' }, 2);
    l = m.recordLaunch(l, { kind: 'URL', target: 'HTTPS://A.VN', args: '' }, 3); // trùng (không phân biệt hoa thường)
    expect(l.map((x) => x.target)).toEqual(['HTTPS://A.VN', 'notepad']);
    l = m.togglePin(l, l[1]);
    expect(l[0]).toMatchObject({ target: 'notepad', pinned: true });
    for (let i = 0; i < 10; i++) l = m.recordLaunch(l, { kind: 'URL', target: `https://x${i}.vn`, args: '' }, 10 + i);
    expect(l.filter((x) => !x.pinned)).toHaveLength(m.SAVED_LAUNCH_MAX_RECENT);
    expect(l[0].target).toBe('notepad'); // ghim không bị đẩy ra
    l = m.recordLaunch(l, { kind: 'PROGRAM', target: 'notepad', args: '' }, 99);
    expect(l[0].pinned).toBe(true); // dùng lại giữ ghim
    l = m.removeSaved(l, l[0]);
    expect(l.some((x) => x.target === 'notepad')).toBe(false);
  });
  it('lưu theo tài khoản, bỏ dữ liệu hỏng', async () => {
    const m = await import('./classroomActions');
    const mem = new Map<string, string>();
    const st = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    const l = m.recordLaunch([], { kind: 'PROGRAM', target: 'code', args: '.' }, 5);
    m.storeSaved('gv.nam', l, st);
    expect(m.loadSaved('gv.nam', st)).toEqual(l);
    expect(m.loadSaved('teacher', st)).toEqual([]);
    expect(m.loadSaved(undefined, st)).toEqual([]);
    mem.set('labmaster.launch.saved.x', '{bad');
    expect(m.loadSaved('x', st)).toEqual([]);
    mem.set('labmaster.launch.saved.y', JSON.stringify([{ kind: 'SCRIPT', target: 'a' }, { kind: 'URL', target: '' }, { kind: 'URL', target: 'https://b.vn' }]));
    expect(m.loadSaved('y', st).map((x) => x.target)).toEqual(['https://b.vn']);
  });
  it('nhãn chip', async () => {
    const { savedLabel } = await import('./classroomActions');
    expect(savedLabel({ kind: 'URL', target: 'https://lms.vku.udn.vn/', args: '' })).toBe('lms.vku.udn.vn');
    expect(savedLabel({ kind: 'URL', target: 'https://lms.vku.udn.vn/course/view', args: '' })).toBe('lms.vku.udn.vn/course/view');
    expect(savedLabel({ kind: 'PROGRAM', target: 'C:\\Program Files\\App\\app.exe', args: 'x.txt' })).toBe('app.exe x.txt');
    expect(savedLabel({ kind: 'PROGRAM', target: '%USERPROFILE%/Desktop/BaiTap', args: '' })).toBe('BaiTap');
  });
});
