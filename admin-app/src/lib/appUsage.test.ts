import { describe, expect, it } from 'vitest';
import type { AppUsage } from '../api/types';
import { APP_USAGE_SHEET, appUsageSheet, computerAppsText, fmtUsage, topAppsLine, usageBars } from './appUsage';

const usage: AppUsage = {
  sessionId: 40,
  totalSeconds: 10_000,
  apps: [
    { process: 'chrome.exe', seconds: 2_000, computers: 20, policy: 'ALLOWED' },
    { process: 'Code.exe', seconds: 6_000, computers: 28, policy: 'ALLOWED' },
    { process: 'zalo.exe', seconds: 500, computers: 3, policy: 'BLOCKED' },
    { process: 'idle.exe', seconds: 0 },
  ],
  computers: [
    { computerId: 12, computerName: 'LAB01-PC12', totalSeconds: 3_600, apps: [{ process: 'chrome.exe', seconds: 600 }, { process: 'Code.exe', seconds: 3_000 }] },
    { computerId: 13, computerName: 'LAB01-PC13', totalSeconds: 0, apps: [] },
  ],
};

describe('thời gian dùng ứng dụng (18.5)', () => {
  it('fmtUsage làm tròn phút', () => {
    expect(fmtUsage(45)).toBe('45 giây');
    expect(fmtUsage(89)).toBe('1 phút');
    expect(fmtUsage(3_900)).toBe('1 giờ 05 phút');
    expect(fmtUsage(null)).toBe('—');
  });
  it('thanh ngang: giảm dần, bỏ 0 giây, % so với đầu bảng, tên thân thiện, nhãn Bị chặn', () => {
    const b = usageBars(usage.apps, usage.totalSeconds);
    expect(b.map((x) => x.process)).toEqual(['Code.exe', 'chrome.exe', 'zalo.exe']);
    expect(b[0]).toMatchObject({ name: 'VS Code', pct: 100, share: 60, computers: 28, blocked: false });
    expect(b[1].pct).toBe(33);
    expect(b[2].blocked).toBe(true);
    expect(usageBars(usage.apps, null, 1)).toHaveLength(1);
    expect(usageBars([], 0)).toEqual([]);
  });
  it('dòng tóm tắt cho thẻ tổng quan / bảng máy', () => {
    expect(topAppsLine(usage.apps, 2)).toBe('VS Code 1 giờ 40 phút · Chrome 33 phút');
    expect(topAppsLine(undefined)).toBe('');
    expect(computerAppsText(usage.computers[0].apps)).toBe('VS Code 50 phút, Chrome 10 phút');
  });
  it('sheet Excel "Ứng dụng": cả phòng rồi từng máy, số cột khớp tiêu đề', () => {
    const sh = appUsageSheet(usage);
    expect(sh.name).toBe(APP_USAGE_SHEET);
    for (const r of sh.rows) expect(r).toHaveLength(sh.headers.length);
    expect(sh.rows[0]).toEqual(['Cả phòng', '', 'VS Code', 'Code.exe', 100, 28, 'Được phép']);
    expect(sh.rows.find((r) => r[3] === 'zalo.exe')?.[6]).toBe('Bị chặn');
    expect(sh.rows.filter((r) => r[0] === 'Theo máy').map((r) => r[2])).toEqual(['VS Code', 'Chrome']);
  });
});
