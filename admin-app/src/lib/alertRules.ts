// Ngưỡng cảnh báo tài nguyên (v1.3, docs/03 Mục 8.4) – kiểm tra & mô tả phía client, hàm thuần có test.
import type { AlertRule } from '../api/types';
import { fmtDuration } from './format';

export const RULE_LIMITS = { thresholdMin: 50, thresholdMax: 100, durationMin: 0, durationMax: 3600 } as const;

/** Lỗi nhập liệu của 1 quy tắc (Server cũng kiểm tra và trả 400), null = hợp lệ. */
export function ruleError(r: AlertRule): string | null {
  const t = r.thresholdPercent;
  if (typeof t !== 'number' || !Number.isFinite(t)) return 'Nhập ngưỡng từ 50% đến 100%.';
  if (t < RULE_LIMITS.thresholdMin || t > RULE_LIMITS.thresholdMax) return 'Ngưỡng phải từ 50% đến 100%.';
  const d = r.durationSeconds;
  if (!Number.isInteger(d) || d < RULE_LIMITS.durationMin || d > RULE_LIMITS.durationMax) return 'Thời gian kéo dài phải từ 0 giây đến 1 giờ.';
  return null;
}

/** Bản nháp có khác bản đã lưu không (dirty). Không có bản đã lưu → coi như không đổi. */
export function sameRule(a: AlertRule, b: AlertRule | undefined): boolean {
  if (!b) return true;
  return a.enabled === b.enabled && a.durationSeconds === b.durationSeconds && Object.is(a.thresholdPercent, b.thresholdPercent);
}

/** "≥ 90% liên tục 1 phút" / "≥ 95% · báo ngay" / "Đang tắt". */
export function ruleSummary(r: AlertRule): string {
  if (!r.enabled) return 'Đang tắt';
  const t = `≥ ${r.thresholdPercent}%`;
  return r.durationSeconds ? `${t} liên tục ${fmtDuration(r.durationSeconds)}` : `${t} · báo ngay`;
}
