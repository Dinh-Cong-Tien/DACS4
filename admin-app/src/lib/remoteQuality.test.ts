import { beforeEach, describe, expect, it } from 'vitest';
import {
  effectiveLevel,
  latencyTone,
  latencyTooltip,
  loadQualityMode,
  parseQualityEvent,
  qualityHint,
  qualitySummary,
  saveQualityMode,
} from './remoteQuality';

// localStorage tối giản cho môi trường node.
const mem = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
};

const ev = (o: Record<string, unknown> = {}) =>
  parseQualityEvent({
    type: 'QUALITY',
    computerId: 12,
    mode: 'AUTO',
    level: 2,
    agentLevel: 3,
    width: 1024,
    height: 576,
    rttMs: 86,
    queueMs: 31,
    deliveredFps: 11.5,
    droppedPct: 8,
    kbps: 640,
    window: 2,
    ...o,
  })!;

describe('parseQualityEvent', () => {
  it('đọc đủ trường', () => {
    const e = ev();
    expect(e).toMatchObject({ mode: 'AUTO', level: 2, agentLevel: 3, width: 1024, rttMs: 86, window: 2 });
  });
  it('không phải QUALITY / thiếu level → null', () => {
    expect(parseQualityEvent({ type: 'MONITORS' })).toBeNull();
    expect(parseQualityEvent({ type: 'QUALITY' })).toBeNull();
    expect(parseQualityEvent(null)).toBeNull();
    expect(parseQualityEvent('x')).toBeNull();
  });
  it('mode lạ → AUTO; level ngoài khoảng → kẹp 0–4', () => {
    expect(ev({ mode: 'TURBO' }).mode).toBe('AUTO');
    expect(ev({ level: 9 }).level).toBe(4);
    expect(ev({ level: -2 }).level).toBe(0);
  });
  it('Agent cũ / Admin cũ: trường null giữ null', () => {
    const e = ev({ agentLevel: null, width: null, height: null, rttMs: null, queueMs: null });
    expect(e.agentLevel).toBeNull();
    expect(e.rttMs).toBeNull();
    expect(e.width).toBeNull();
  });
});

describe('hiển thị', () => {
  it('mức hiệu lực: ưu tiên Agent báo', () => {
    expect(effectiveLevel({ level: 2, agentLevel: 3 })).toBe(3);
    expect(effectiveLevel({ level: 2, agentLevel: null })).toBe(2);
  });
  it('màu độ trễ', () => {
    expect(latencyTone(40)).toBe('ok');
    expect(latencyTone(119)).toBe('ok');
    expect(latencyTone(120)).toBe('warn');
    expect(latencyTone(299)).toBe('warn');
    expect(latencyTone(300)).toBe('crit');
  });
  it('tóm tắt mức: kích thước Agent báo, thiếu → khung thật → bảng mức', () => {
    expect(qualitySummary(ev())).toBe('Tự động · Tiết kiệm 1024×576');
    expect(qualitySummary(ev({ agentLevel: null, width: null, height: null }), { w: 1366, h: 768 })).toBe('Tự động · Cân bằng 1366×768');
    expect(qualitySummary(ev({ agentLevel: null, width: null, height: null, mode: 'HIGH', level: 0 }))).toBe('Nét nhất · Nét nhất 1920×1080');
  });
  it('tooltip độ trễ', () => {
    const t = latencyTooltip(ev());
    expect(t).toContain('86 ms (xếp hàng 31 ms)');
    expect(t).toContain('11,5 khung/giây');
    expect(t).toContain('bỏ 8%');
    expect(t).toContain('640 KB/s');
    expect(latencyTooltip(ev({ droppedPct: 0 }))).not.toContain('bỏ');
  });
  it('gợi ý: AUTO đã giảm / mức 0 / Agent cũ', () => {
    expect(qualityHint(ev(), 0)).toBe('Mạng chậm – đã tự giảm còn 1024×576 để hình mượt hơn');
    expect(qualityHint(ev({ level: 0, agentLevel: 0, width: 1920, height: 1080 }), 0)).toBeNull();
    expect(qualityHint(ev({ mode: 'LOW', level: 4, agentLevel: 4, width: 800, height: 450 }), 0)).toBeNull();
    expect(qualityHint(ev({ agentLevel: null }), 1000)).toContain('Mạng chậm');
    expect(qualityHint(ev({ agentLevel: null }), 5000)).toBe('Máy trạm bản cũ: chỉ giảm số khung hình, chưa tự giảm độ nét');
  });
});

describe('nhớ lựa chọn', () => {
  beforeEach(() => localStorage.clear());
  it('mặc định AUTO; lưu / đọc; AUTO xóa khóa; giá trị lạ → AUTO', () => {
    expect(loadQualityMode()).toBe('AUTO');
    saveQualityMode('LOW');
    expect(loadQualityMode()).toBe('LOW');
    saveQualityMode('AUTO');
    expect(localStorage.getItem('labmaster.remote.quality')).toBeNull();
    localStorage.setItem('labmaster.remote.quality', 'XYZ');
    expect(loadQualityMode()).toBe('AUTO');
  });
});
