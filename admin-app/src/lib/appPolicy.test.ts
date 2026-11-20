import { describe, expect, it } from 'vitest';
import type { AppBlockEvent } from '../api/types';
import { lastBlockMap, mergeBlocks } from '../store/roomExtrasStore';
import { APP_PRESETS, isRecentBlock, mergeApps, normalizeAppName, parseAppList, policyError, policyLabel, presetApplied, togglePreset } from './appPolicy';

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
