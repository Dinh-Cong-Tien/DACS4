import { describe, expect, it } from 'vitest';
import {
  DEFAULT_STYLE,
  EMPTY_ANNOT,
  HIGHLIGHTER_ALPHA,
  MAX_STROKES,
  PEN_WIDTH,
  arrowHead,
  beginStroke,
  canvasPixelSize,
  clearStrokes,
  endStroke,
  moveStroke,
  parseOverlayCmd,
  renderStrokes,
  strokeStyle,
  undoStroke,
  type AnnotState,
  type StrokeCtx,
  type ToolStyle,
} from './strokes';

const draw = (st: AnnotState, style: ToolStyle, pts: [number, number][]) => {
  let s = beginStroke(st, style, pts[0]);
  for (const p of pts.slice(1)) s = moveStroke(s, p);
  return endStroke(s);
};

function fakeCtx() {
  const calls: string[] = [];
  const ctx: StrokeCtx & { calls: string[] } = {
    calls,
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
    beginPath: () => calls.push('begin'),
    moveTo: (x, y) => calls.push(`M${x},${y}`),
    lineTo: (x, y) => calls.push(`L${x},${y}`),
    stroke: () => calls.push(`stroke:${ctx.strokeStyle}:${ctx.lineWidth}:${ctx.globalAlpha}`),
    strokeRect: (x, y, w, h) => calls.push(`rect${x},${y},${w},${h}`),
    clearRect: (x, y, w, h) => calls.push(`clear${x},${y},${w},${h}`),
    setTransform: (a, _b, _c, d) => calls.push(`T${a},${d}`),
  };
  return ctx;
}

describe('strokes – kiểu công cụ', () => {
  it('bút: 3 màu × 2 cỡ, không trong suốt', () => {
    expect(strokeStyle({ tool: 'pen', color: 'red', size: 'thin' })).toEqual({ tool: 'pen', color: '#ef4444', width: PEN_WIDTH.thin, alpha: 1 });
    expect(strokeStyle({ tool: 'pen', color: 'blue', size: 'thick' }).width).toBe(PEN_WIDTH.thick);
    expect(strokeStyle({ tool: 'pen', color: 'yellow', size: 'thin' }).color).toBe('#facc15');
  });
  it('dạ quang: nửa trong suốt, nét rộng hơn bút', () => {
    const s = strokeStyle({ tool: 'highlighter', color: 'yellow', size: 'thin' });
    expect(s.alpha).toBe(HIGHLIGHTER_ALPHA);
    expect(s.alpha).toBeLessThan(1);
    expect(s.width).toBeGreaterThan(PEN_WIDTH.thick);
  });
});

describe('strokes – vẽ, hoàn tác, xóa', () => {
  it('bút thêm điểm khi rê, bỏ điểm quá sát nhau', () => {
    let s = beginStroke(EMPTY_ANNOT, DEFAULT_STYLE, [0.1, 0.1]);
    s = moveStroke(s, [0.2, 0.2]);
    s = moveStroke(s, [0.2001, 0.2001]);
    s = moveStroke(s, [0.3, 0.3]);
    expect(s.current?.points).toEqual([
      [0.1, 0.1],
      [0.2, 0.2],
      [0.3, 0.3],
    ]);
    expect(s.strokes).toHaveLength(0);
    s = endStroke(s);
    expect(s.current).toBeNull();
    expect(s.strokes).toHaveLength(1);
  });
  it('tọa độ ngoài lớp vẽ bị kẹp về 0..1', () => {
    const s = beginStroke(EMPTY_ANNOT, DEFAULT_STYLE, [-0.5, 1.7]);
    expect(s.current?.points[0]).toEqual([0, 1]);
  });
  it('mũi tên / khung chỉ giữ điểm đầu + điểm cuối', () => {
    const s = draw(EMPTY_ANNOT, { ...DEFAULT_STYLE, tool: 'arrow' }, [
      [0.1, 0.1],
      [0.3, 0.2],
      [0.5, 0.6],
    ]);
    expect(s.strokes[0].points).toEqual([
      [0.1, 0.1],
      [0.5, 0.6],
    ]);
  });
  it('bấm nhầm (khung không có kích thước) → không thêm nét', () => {
    const s = draw(EMPTY_ANNOT, { ...DEFAULT_STYLE, tool: 'rect' }, [[0.4, 0.4]]);
    expect(s.strokes).toHaveLength(0);
  });
  it('hoàn tác bỏ nét cuối; đang vẽ dở → bỏ nét dở trước', () => {
    let s = draw(EMPTY_ANNOT, DEFAULT_STYLE, [
      [0.1, 0.1],
      [0.2, 0.2],
    ]);
    s = draw(s, { ...DEFAULT_STYLE, color: 'blue' }, [
      [0.5, 0.5],
      [0.6, 0.6],
    ]);
    s = beginStroke(s, DEFAULT_STYLE, [0.9, 0.9]);
    s = undoStroke(s);
    expect(s.current).toBeNull();
    expect(s.strokes).toHaveLength(2);
    s = undoStroke(s);
    expect(s.strokes).toHaveLength(1);
    expect(s.strokes[0].color).toBe('#ef4444');
    expect(undoStroke(undoStroke(s))).toEqual(EMPTY_ANNOT);
  });
  it('xóa hết', () => {
    const s = draw(EMPTY_ANNOT, DEFAULT_STYLE, [
      [0.1, 0.1],
      [0.2, 0.2],
    ]);
    expect(clearStrokes()).toEqual(EMPTY_ANNOT);
    expect(s.strokes).toHaveLength(1); // không đổi trạng thái cũ (bất biến)
  });
  it('bắt đầu nét mới khi nét cũ chưa thả → chốt nét cũ', () => {
    let s = beginStroke(EMPTY_ANNOT, DEFAULT_STYLE, [0.1, 0.1]);
    s = moveStroke(s, [0.2, 0.2]);
    s = beginStroke(s, DEFAULT_STYLE, [0.5, 0.5]);
    expect(s.strokes).toHaveLength(1);
    expect(s.current?.points).toEqual([[0.5, 0.5]]);
  });
  it(`giữ tối đa ${MAX_STROKES} nét`, () => {
    let s: AnnotState = EMPTY_ANNOT;
    for (let i = 0; i < MAX_STROKES + 5; i++) s = draw(s, DEFAULT_STYLE, [[i / 1000, 0.5]]);
    expect(s.strokes).toHaveLength(MAX_STROKES);
    expect(s.strokes[0].points[0][0]).toBeCloseTo(5 / 1000);
  });
});

describe('strokes – vẽ lại khi đổi kích thước / DPI', () => {
  const st = draw(EMPTY_ANNOT, DEFAULT_STYLE, [
    [0.5, 0.5],
    [1, 1],
  ]);
  it('tọa độ chuẩn hóa → px theo kích thước CSS hiện tại', () => {
    const a = fakeCtx();
    renderStrokes(a, st, 1920, 1080);
    expect(a.calls).toContain('M960,540');
    expect(a.calls).toContain('L1920,1080');
    const b = fakeCtx();
    renderStrokes(b, st, 1280, 720);
    expect(b.calls).toContain('M640,360');
    expect(b.calls).toContain('L1280,720');
  });
  it('DPI 150%: xóa toàn bộ canvas thật rồi vẽ với hệ số 1.5', () => {
    const c = fakeCtx();
    renderStrokes(c, st, 1280, 720, 1.5);
    expect(c.calls).toContain('clear0,0,1920,1080');
    expect(c.calls).toContain('T1.5,1.5');
  });
  it('khung chữ nhật chuẩn hóa góc (kéo ngược)', () => {
    const r = draw(EMPTY_ANNOT, { ...DEFAULT_STYLE, tool: 'rect' }, [
      [0.5, 0.5],
      [0.25, 0.25],
    ]);
    const c = fakeCtx();
    renderStrokes(c, r, 100, 100);
    expect(c.calls).toContain('rect25,25,25,25');
  });
  it('dạ quang vẽ với globalAlpha < 1 rồi trả về 1', () => {
    const h = draw(EMPTY_ANNOT, { tool: 'highlighter', color: 'yellow', size: 'thin' }, [
      [0, 0],
      [0.5, 0],
    ]);
    const c = fakeCtx();
    renderStrokes(c, h, 100, 100);
    expect(c.calls.some((x) => x.endsWith(`:${HIGHLIGHTER_ALPHA}`))).toBe(true);
    expect(c.globalAlpha).toBe(1);
  });
  it('canvasPixelSize làm tròn và chịu DPI lạ', () => {
    expect(canvasPixelSize(1366, 768, 1.25)).toEqual({ w: 1708, h: 960 });
    expect(canvasPixelSize(800, 600, 0)).toEqual({ w: 800, h: 600 });
    expect(canvasPixelSize(0, 0, 2)).toEqual({ w: 1, h: 1 });
  });
});

describe('arrowHead', () => {
  it('mũi tên sang phải: 2 cạnh lùi về bên trái, đối xứng qua trục', () => {
    const [l, r] = arrowHead([0, 0], [100, 0], 4);
    expect(l[0]).toBeLessThan(100);
    expect(r[0]).toBeLessThan(100);
    expect(l[1]).toBeCloseTo(-r[1]);
    expect(Math.hypot(100 - l[0], l[1])).toBeCloseTo(16);
  });
  it('cạnh tối thiểu 14 px với nét mảnh', () => {
    const [l] = arrowHead([0, 0], [0, 100], 1);
    expect(Math.hypot(l[0], 100 - l[1])).toBeCloseTo(14);
  });
});

describe('parseOverlayCmd', () => {
  it('nhận đúng dạng', () => {
    expect(parseOverlayCmd({ type: 'undo' })).toEqual({ type: 'undo' });
    expect(parseOverlayCmd({ type: 'mode', mode: 'mouse' })).toEqual({ type: 'mode', mode: 'mouse' });
    expect(parseOverlayCmd({ type: 'status', count: 3.7 })).toEqual({ type: 'status', count: 3 });
    expect(parseOverlayCmd({ type: 'style', style: { tool: 'arrow', color: 'blue', size: 'thick', extra: 1 } })).toEqual({
      type: 'style',
      style: { tool: 'arrow', color: 'blue', size: 'thick' },
    });
  });
  it('từ chối sai dạng', () => {
    expect(parseOverlayCmd(null)).toBeNull();
    expect(parseOverlayCmd('undo')).toBeNull();
    expect(parseOverlayCmd({ type: 'mode', mode: 'fly' })).toBeNull();
    expect(parseOverlayCmd({ type: 'style', style: { tool: 'pen', color: 'pink', size: 'thin' } })).toBeNull();
    expect(parseOverlayCmd({ type: 'exec' })).toBeNull();
  });
});
