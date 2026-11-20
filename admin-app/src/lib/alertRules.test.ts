import { describe, expect, it } from 'vitest';
import type { AlertRule } from '../api/types';
import { ruleError, ruleSummary, sameRule } from './alertRules';

const r = (over: Partial<AlertRule> = {}): AlertRule => ({ metric: 'CPU', thresholdPercent: 90, durationSeconds: 60, enabled: true, ...over });

describe('ruleError', () => {
  it('ngưỡng 50–100, thời gian 0–3600, ô trống (NaN) là lỗi', () => {
    expect(ruleError(r())).toBeNull();
    expect(ruleError(r({ thresholdPercent: 50 }))).toBeNull();
    expect(ruleError(r({ thresholdPercent: 100, durationSeconds: 3600 }))).toBeNull();
    expect(ruleError(r({ thresholdPercent: 49 }))).toMatch(/50% đến 100%/);
    expect(ruleError(r({ thresholdPercent: 101 }))).toMatch(/50% đến 100%/);
    expect(ruleError(r({ thresholdPercent: NaN }))).toMatch(/Nhập ngưỡng/);
    expect(ruleError(r({ durationSeconds: 3601 }))).toMatch(/1 giờ/);
    expect(ruleError(r({ durationSeconds: -1 }))).toMatch(/1 giờ/);
  });
});

describe('sameRule', () => {
  it('phát hiện thay đổi chưa lưu', () => {
    expect(sameRule(r(), r())).toBe(true);
    expect(sameRule(r({ thresholdPercent: 85 }), r())).toBe(false);
    expect(sameRule(r({ enabled: false }), r())).toBe(false);
    expect(sameRule(r({ durationSeconds: 0 }), r())).toBe(false);
    expect(sameRule(r({ thresholdPercent: NaN }), r({ thresholdPercent: NaN }))).toBe(true);
    expect(sameRule(r(), undefined)).toBe(true);
  });
});

describe('ruleSummary', () => {
  it('mô tả ngắn', () => {
    expect(ruleSummary(r())).toBe('≥ 90% liên tục 1 phút');
    expect(ruleSummary(r({ durationSeconds: 0, thresholdPercent: 95 }))).toBe('≥ 95% · báo ngay');
    expect(ruleSummary(r({ enabled: false }))).toBe('Đang tắt');
  });
});
