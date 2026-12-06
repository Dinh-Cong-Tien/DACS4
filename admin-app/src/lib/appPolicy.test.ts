import { describe, expect, it } from 'vitest';
import type { AppBlockEvent } from '../api/types';
import { lastBlockMap, mergeBlocks } from '../store/roomExtrasStore';
import {
  APP_PRESETS,
  effectivePolicy,
  exceptionError,
  exceptionLabel,
  exceptionsEqual,
  exceptionsPayload,
  isRecentBlock,
  mergeApps,
  normalizeAppName,
  parseAppList,
  policyError,
  policyLabel,
  presetApplied,
  removeException,
  togglePreset,
  upsertException,
} from './appPolicy';

describe('normalizeAppName – cùng quy tắc Server / docs/01', () => {
  it('trim, chữ thường, thêm .exe, bỏ đường dẫn / ngoặc kép', () => {
    expect(normalizeAppName('  Zalo ')).toBe('zalo.exe');
    expect(normalizeAppName('Discord.EXE')).toBe('discord.exe');
    expect(normalizeAppName('C:\\Program Files\\Steam\\steam.exe')).toBe('steam.exe');
    expect(normalizeAppName('"chrome"')).toBe('chrome.exe');
  });
  it('cho phép dấu + (notepad++.exe), dấu cách, gạch', () => {
    expect(normalizeAppName('notepad++')).toBe('notepad++.exe');
    expect(normalizeAppName('my app-2.exe')).toBe('my app-2.exe');
  });
  it('sai định dạng → null', () => {
    expect(normalizeAppName('')).toBeNull();
    expect(normalizeAppName('zálo')).toBeNull();
    expect(normalizeAppName('a*b')).toBeNull();
    expect(normalizeAppName('x'.repeat(61))).toBeNull();
  });
});

describe('parseAppList / mergeApps / bộ mẫu', () => {
  it('tách dấu phẩy, xuống dòng; bỏ trùng; báo mục sai', () => {
    expect(parseAppList('zalo, Zalo.exe\ndiscord;; tiếng việt')).toEqual({ valid: ['zalo.exe', 'discord.exe'], invalid: ['tiếng việt'] });
  });
  it('gộp giữ thứ tự, bỏ trùng, tối đa 200', () => {
    expect(mergeApps(['a.exe'], ['b', 'a.exe'])).toEqual(['a.exe', 'b.exe']);
    expect(mergeApps([], Array.from({ length: 250 }, (_, i) => `app${i}`))).toHaveLength(200);
  });
  it('bộ mẫu: hợp lệ, không có javaw.exe; bấm để thêm / bỏ', () => {
    expect(APP_PRESETS.flatMap((p) => p.apps)).not.toContain('javaw.exe');
    for (const p of APP_PRESETS) for (const a of p.apps) expect(normalizeAppName(a)).toBe(a);
    const social = APP_PRESETS.find((p) => p.key === 'social')!;
    const on = togglePreset(['zalo.exe', 'x.exe'], social);
    expect(presetApplied(on, social)).toBe(true);
    expect(on.filter((a) => a === 'zalo.exe')).toHaveLength(1);
    expect(togglePreset(on, social)).toEqual(['x.exe']);
  });
});

describe('nhãn / kiểm tra chính sách', () => {
  it('nhãn nút header', () => {
    expect(policyLabel({ mode: 'OFF', processes: ['a.exe'] })).toBeNull();
    expect(policyLabel({ mode: 'BLACKLIST', processes: ['a', 'b', 'c', 'd', 'e', 'f'] })).toBe('Đang chặn 6 ứng dụng');
    expect(policyLabel({ mode: 'WHITELIST', processes: ['code.exe'] })).toBe('Chỉ cho phép 1 ứng dụng');
  });
  it('WHITELIST rỗng → lỗi; lời nhắn > 200', () => {
    expect(policyError({ mode: 'WHITELIST', processes: [], message: null })).toBeTruthy();
    expect(policyError({ mode: 'BLACKLIST', processes: ['a.exe'], message: 'x'.repeat(201) })).toBeTruthy();
    expect(policyError({ mode: 'BLACKLIST', processes: ['a.exe'], message: 'ok' })).toBeNull();
  });
  it('badge 10 phút', () => {
    expect(isRecentBlock(undefined, 1000)).toBe(false);
    expect(isRecentBlock(0, 9 * 60_000)).toBe(true);
    expect(isRecentBlock(0, 10 * 60_000)).toBe(false);
  });
});

describe('sự kiện chặn ứng dụng (roomExtrasStore)', () => {
  const ev = (id: number, computerId: number, createdAt: string): AppBlockEvent => ({
    id,
    computerId,
    computerName: `PC${computerId}`,
    roomId: 1,
    processName: 'zalo.exe',
    windowTitle: null,
    action: 'KILLED',
    error: null,
    createdAt,
  });
  it('khử trùng theo id, mới nhất trước, lần chặn gần nhất theo máy', () => {
    const a = mergeBlocks([], [ev(1, 5, '2026-11-13T08:00:00'), ev(2, 6, '2026-11-13T08:05:00')]);
    expect(a.map((b) => b.id)).toEqual([2, 1]);
    expect(mergeBlocks(a, [ev(2, 6, '2026-11-13T08:05:00')])).toBe(a);
    const c = mergeBlocks(a, [ev(3, 5, '2026-11-13T08:10:00')]);
    expect(c[0].id).toBe(3);
    expect(lastBlockMap(c)[5]).toBe(Date.parse('2026-11-13T08:10:00'));
  });
});

describe('v1.13: mẫu soạn sẵn & ngoại lệ theo máy (docs/03 Mục 18.6)', () => {
  it('mẫu đúng danh sách docs/06 Mục 11 (chuẩn hóa chữ thường)', () => {
    const by = (k: string) => APP_PRESETS.find((p) => p.key === k)?.apps;
    expect(APP_PRESETS.map((p) => p.key)).toEqual(['dev', 'browsers', 'office', 'social']);
    expect(by('dev')).toHaveLength(13);
    expect(by('dev')).toContain('sublime_text.exe');
    expect(by('browsers')).toEqual(['chrome.exe', 'msedge.exe', 'firefox.exe']);
    expect(by('office')).toEqual(['winword.exe', 'excel.exe', 'powerpnt.exe', 'acrord32.exe']);
    expect(by('social')).toContain('riotclientservices.exe');
  });
  it('nhãn, thêm / thay / xóa, so sánh, payload', () => {
    expect(exceptionLabel({ extraProcesses: [] })).toBe('Miễn hoàn toàn');
    expect(exceptionLabel({ extraProcesses: ['a.exe', 'b.exe'] }, 'WHITELIST')).toBe('Cho phép thêm 2 ứng dụng');
    expect(exceptionLabel({ extraProcesses: ['a.exe'] }, 'BLACKLIST')).toBe('Không chặn 1 ứng dụng');
    const a = upsertException([], { computerId: 12, extraProcesses: [], note: 'Máy giảng viên' });
    const b = upsertException(a, { computerId: 15, extraProcesses: ['photoshop.exe'], note: '  ' });
    const c = upsertException(b, { computerId: 12, extraProcesses: ['x.exe'], note: null });
    expect(c.map((e) => e.computerId)).toEqual([12, 15]);
    expect(c[0].extraProcesses).toEqual(['x.exe']);
    expect(removeException(c, 12).map((e) => e.computerId)).toEqual([15]);
    expect(exceptionsPayload(b)[1]).toEqual({ computerId: 15, extraProcesses: ['photoshop.exe'], note: null });
    expect(exceptionsEqual(b, [...b].reverse())).toBe(true);
    expect(exceptionsEqual(b, c)).toBe(false);
  });
  it('kiểm tra: "Cho phép thêm" rỗng, > 50 ứng dụng', () => {
    expect(exceptionError({ computerId: 1, extraProcesses: [], note: null }, true)).toBeNull();
    expect(exceptionError({ computerId: 1, extraProcesses: [], note: null }, false)).toBeTruthy();
    expect(exceptionError({ computerId: 1, extraProcesses: Array.from({ length: 51 }, (_, i) => `a${i}.exe`), note: null }, false)).toBeTruthy();
  });
  it('chính sách hiệu lực của 1 máy giống Server', () => {
    const black = { mode: 'BLACKLIST' as const, processes: ['zalo.exe', 'steam.exe'] };
    const white = { mode: 'WHITELIST' as const, processes: ['code.exe'] };
    expect(effectivePolicy({ mode: 'OFF', processes: ['a.exe'] }, null)).toEqual({ mode: 'OFF', processes: [] });
    expect(effectivePolicy(black, { extraProcesses: [] })).toEqual({ mode: 'OFF', processes: [] });
    expect(effectivePolicy(black, { extraProcesses: ['steam.exe'] })).toEqual({ mode: 'BLACKLIST', processes: ['zalo.exe'] });
    expect(effectivePolicy(white, { extraProcesses: ['photoshop.exe'] })).toEqual({ mode: 'WHITELIST', processes: ['code.exe', 'photoshop.exe'] });
    expect(effectivePolicy(white, null)).toEqual(white);
  });
});
