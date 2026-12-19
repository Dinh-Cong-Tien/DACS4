// v1.18 – Điều khiển từ xa thích ứng mạng (docs/03 Mục 17.4, docs/06): nhãn mức / chế độ, màu độ trễ, đọc sự kiện QUALITY.
import type { RemoteQualityEvent, RemoteQualityMode } from '../api/types';

export const QUALITY_MODES: RemoteQualityMode[] = ['AUTO', 'HIGH', 'BALANCED', 'LOW'];

export const MODE_LABEL: Record<RemoteQualityMode, string> = {
  AUTO: 'Tự động',
  HIGH: 'Nét nhất',
  BALANCED: 'Cân bằng',
  LOW: 'Tiết kiệm băng thông',
};

export const MODE_HINT: Record<RemoteQualityMode, string> = {
  AUTO: 'Tự giảm độ nét khi mạng chậm để hình mượt, tự nâng lại khi mạng khỏe',
  HIGH: 'Luôn 1920×1080 – mạng chậm thì ít khung hình hơn',
  BALANCED: 'Cố định 1280×720',
  LOW: 'Cố định 800×450 – cho mạng rất yếu',
};

/** Bảng mức (contract §1) – chỉ để hiển thị; Agent là nơi áp dụng. */
export const LEVELS = [
  { label: 'Nét nhất', w: 1920, h: 1080, fps: 30 },
  { label: 'Cao', w: 1600, h: 900, fps: 25 },
  { label: 'Cân bằng', w: 1280, h: 720, fps: 20 },
  { label: 'Tiết kiệm', w: 1024, h: 576, fps: 15 },
  { label: 'Mạng rất yếu', w: 800, h: 450, fps: 12 },
] as const;

const STORAGE_KEY = 'labmaster.remote.quality';

export function isQualityMode(v: unknown): v is RemoteQualityMode {
  return typeof v === 'string' && (QUALITY_MODES as string[]).includes(v);
}

export function loadQualityMode(): RemoteQualityMode {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return isQualityMode(v) ? v : 'AUTO';
  } catch {
    return 'AUTO';
  }
}

export function saveQualityMode(m: RemoteQualityMode): void {
  try {
    if (m === 'AUTO') localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, m);
  } catch {
    /* bỏ qua */
  }
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const lvl = (v: unknown): number | null => {
  const n = num(v);
  return n == null ? null : Math.max(0, Math.min(4, Math.round(n)));
};

/** Sự kiện /topic/remote/{id}/info type QUALITY → dạng đã kiểm; sai → null. */
export function parseQualityEvent(raw: unknown): RemoteQualityEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const e = raw as Record<string, unknown>;
  if (e.type !== 'QUALITY') return null;
  const level = lvl(e.level);
  if (level == null) return null;
  return {
    type: 'QUALITY',
    computerId: num(e.computerId) ?? 0,
    mode: isQualityMode(e.mode) ? e.mode : 'AUTO',
    level,
    agentLevel: lvl(e.agentLevel),
    width: num(e.width),
    height: num(e.height),
    rttMs: num(e.rttMs),
    queueMs: num(e.queueMs),
    deliveredFps: num(e.deliveredFps),
    droppedPct: num(e.droppedPct),
    kbps: num(e.kbps),
    window: num(e.window),
  };
}

/** Mức đang áp dụng thật: Agent báo (bản mới) → dùng; Agent cũ → mức Server yêu cầu (chỉ ảnh hưởng số khung). */
export function effectiveLevel(e: Pick<RemoteQualityEvent, 'level' | 'agentLevel'>): number {
  return e.agentLevel ?? e.level;
}

export type LatencyTone = 'ok' | 'warn' | 'crit';
export function latencyTone(ms: number): LatencyTone {
  return ms < 120 ? 'ok' : ms < 300 ? 'warn' : 'crit';
}

/** "Tự động · Cân bằng 1280×720" (kích thước: Agent báo → khung thật → bảng mức). */
export function qualitySummary(e: RemoteQualityEvent, frame?: { w: number; h: number } | null): string {
  const L = LEVELS[effectiveLevel(e)];
  const w = e.width ?? frame?.w ?? L.w;
  const h = e.height ?? frame?.h ?? L.h;
  return `${MODE_LABEL[e.mode]} · ${L.label} ${w}×${h}`;
}

const vi1 = (n: number) => n.toLocaleString('vi-VN', { maximumFractionDigits: 1 });

/** Tooltip chi tiết của huy hiệu độ trễ. */
export function latencyTooltip(e: RemoteQualityEvent): string {
  const parts: string[] = [];
  if (e.rttMs != null) parts.push(`Độ trễ khứ hồi Server ↔ máy này ${Math.round(e.rttMs)} ms${e.queueMs != null ? ` (xếp hàng ${Math.round(e.queueMs)} ms)` : ''}`);
  if (e.deliveredFps != null) parts.push(`${vi1(e.deliveredFps)} khung/giây tới nơi`);
  if (e.droppedPct) parts.push(`bỏ ${Math.round(e.droppedPct)}% khung để giữ độ trễ thấp`);
  if (e.kbps != null) parts.push(`${Math.round(e.kbps)} KB/s`);
  if (e.window != null) parts.push(`cửa sổ ${e.window}`);
  return parts.join(' · ');
}

/**
 * Gợi ý dưới ô chọn: AUTO đã tự giảm → "Mạng chậm – đã tự giảm còn 1280×720 để hình mượt hơn"; Agent cũ (không báo mức
 * sau ≥ 4 s) → nhắc chỉ giảm số khung hình. null = không cần gợi ý.
 */
export function qualityHint(e: RemoteQualityEvent, agentSilentMs: number, frame?: { w: number; h: number } | null): string | null {
  if (e.agentLevel == null && agentSilentMs >= 4000) return 'Máy trạm bản cũ: chỉ giảm số khung hình, chưa tự giảm độ nét';
  if (e.mode === 'AUTO' && effectiveLevel(e) > 0) {
    const L = LEVELS[effectiveLevel(e)];
    return `Mạng chậm – đã tự giảm còn ${e.width ?? frame?.w ?? L.w}×${e.height ?? frame?.h ?? L.h} để hình mượt hơn`;
  }
  return null;
}
