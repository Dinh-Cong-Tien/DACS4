// v1.11 (docs/06 Mục 9.3): bút vẽ chú thích khi trình chiếu toàn màn hình – mô hình nét vẽ thuần (không DOM).
// Tọa độ lưu CHUẨN HÓA 0..1 theo kích thước lớp vẽ → đổi kích thước cửa sổ / DPI chỉ cần vẽ lại (`renderStrokes`),
// nét vẫn nằm đúng chỗ trên màn hình. Độ dày lưu theo px CSS (không chuẩn hóa: nét không phình khi màn hình to).

export type AnnotTool = 'pen' | 'highlighter' | 'arrow' | 'rect';
export type PenSize = 'thin' | 'thick';

/** Bút: đỏ / xanh / vàng (docs/06 Mục 9.3). */
export const PEN_COLORS = [
  { key: 'red', label: 'Đỏ', value: '#ef4444' },
  { key: 'blue', label: 'Xanh', value: '#2563eb' },
  { key: 'yellow', label: 'Vàng', value: '#facc15' },
] as const;
export type PenColorKey = (typeof PEN_COLORS)[number]['key'];

/** Độ dày (px CSS) của bút / mũi tên / khung theo cỡ. */
export const PEN_WIDTH: Record<PenSize, number> = { thin: 4, thick: 9 };
/** Bút dạ quang: nét rộng, nửa trong suốt. */
export const HIGHLIGHTER_WIDTH: Record<PenSize, number> = { thin: 18, thick: 32 };
export const HIGHLIGHTER_ALPHA = 0.35;

export interface ToolStyle {
  tool: AnnotTool;
  color: PenColorKey;
  size: PenSize;
}
export const DEFAULT_STYLE: ToolStyle = { tool: 'pen', color: 'red', size: 'thin' };

export type Pt = readonly [number, number];

export interface Stroke {
  tool: AnnotTool;
  /** Màu CSS (#rrggbb). */
  color: string;
  /** Độ dày px CSS. */
  width: number;
  /** 0..1 – độ mờ khi vẽ (dạ quang < 1). */
  alpha: number;
  /** pen / highlighter: mọi điểm; arrow / rect: [điểm đầu, điểm cuối]. */
  points: Pt[];
}

export interface AnnotState {
  strokes: Stroke[];
  /** Nét đang vẽ (chuột đang giữ) – chưa vào danh sách hoàn tác. */
  current: Stroke | null;
}

export const EMPTY_ANNOT: AnnotState = { strokes: [], current: null };
/** Giữ tối đa bấy nhiêu nét (nét cũ nhất bị bỏ) – tránh vẽ lại chậm sau cả buổi. */
export const MAX_STROKES = 500;
/** Điểm mới cách điểm trước < ngưỡng này (theo tỉ lệ cạnh) → bỏ, giảm số điểm khi rê chuột chậm. */
const MIN_STEP = 0.0008;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const norm = (p: Pt): Pt => [clamp01(p[0]), clamp01(p[1])];

export function colorValue(key: PenColorKey): string {
  return PEN_COLORS.find((c) => c.key === key)?.value ?? PEN_COLORS[0].value;
}

/** Thuộc tính nét theo kiểu công cụ đang chọn. */
export function strokeStyle(s: ToolStyle): Pick<Stroke, 'tool' | 'color' | 'width' | 'alpha'> {
  const color = colorValue(s.color);
  if (s.tool === 'highlighter') return { tool: s.tool, color, width: HIGHLIGHTER_WIDTH[s.size], alpha: HIGHLIGHTER_ALPHA };
  return { tool: s.tool, color, width: PEN_WIDTH[s.size], alpha: 1 };
}

/** Nhấn chuột: bắt đầu nét mới tại `p` (tọa độ chuẩn hóa). Nét dở trước đó (nếu có) được chốt. */
export function beginStroke(st: AnnotState, style: ToolStyle, p: Pt): AnnotState {
  const base = st.current ? endStroke(st) : st;
  const q = norm(p);
  const points: Pt[] = style.tool === 'arrow' || style.tool === 'rect' ? [q, q] : [q];
  return { strokes: base.strokes, current: { ...strokeStyle(style), points } };
}

/** Rê chuột khi đang giữ: bút thêm điểm, mũi tên / khung đổi điểm cuối. */
export function moveStroke(st: AnnotState, p: Pt): AnnotState {
  const cur = st.current;
  if (!cur) return st;
  const q = norm(p);
  if (cur.tool === 'arrow' || cur.tool === 'rect') return { ...st, current: { ...cur, points: [cur.points[0], q] } };
  const last = cur.points[cur.points.length - 1];
  if (Math.abs(last[0] - q[0]) < MIN_STEP && Math.abs(last[1] - q[1]) < MIN_STEP) return st;
  return { ...st, current: { ...cur, points: [...cur.points, q] } };
}

/** Thả chuột: chốt nét. Mũi tên / khung gần như không có kích thước (bấm nhầm) → bỏ. */
export function endStroke(st: AnnotState): AnnotState {
  const cur = st.current;
  if (!cur) return st;
  if ((cur.tool === 'arrow' || cur.tool === 'rect') && isDegenerate(cur)) return { ...st, current: null };
  const strokes = [...st.strokes, cur];
  return { strokes: strokes.length > MAX_STROKES ? strokes.slice(strokes.length - MAX_STROKES) : strokes, current: null };
}

function isDegenerate(s: Stroke): boolean {
  const [a, b] = s.points;
  return !b || (Math.abs(a[0] - b[0]) < 0.003 && Math.abs(a[1] - b[1]) < 0.003);
}

/** Hoàn tác nét cuối (đang vẽ dở → bỏ nét dở). */
export function undoStroke(st: AnnotState): AnnotState {
  if (st.current) return { ...st, current: null };
  if (!st.strokes.length) return st;
  return { strokes: st.strokes.slice(0, -1), current: null };
}

export function clearStrokes(): AnnotState {
  return EMPTY_ANNOT;
}

/** Hai cạnh đầu mũi tên tại `to` (px). Cạnh dài theo độ dày nét, tối thiểu 14 px. */
export function arrowHead(from: Pt, to: Pt, width: number): [Pt, Pt] {
  const ang = Math.atan2(to[1] - from[1], to[0] - from[0]);
  const len = Math.max(14, width * 4);
  const spread = Math.PI / 7;
  return [
    [to[0] - len * Math.cos(ang - spread), to[1] - len * Math.sin(ang - spread)],
    [to[0] - len * Math.cos(ang + spread), to[1] - len * Math.sin(ang + spread)],
  ];
}

/** Tập con CanvasRenderingContext2D dùng để vẽ (kiểm thử bằng ctx giả). */
export interface StrokeCtx {
  strokeStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  globalAlpha: number;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  stroke(): void;
  strokeRect(x: number, y: number, w: number, h: number): void;
  clearRect(x: number, y: number, w: number, h: number): void;
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void;
}

/** Kích thước canvas thật theo DPI: CSS w×h × devicePixelRatio (làm tròn, ≥ 1). */
export function canvasPixelSize(cssW: number, cssH: number, dpr: number): { w: number; h: number } {
  const r = dpr > 0 && Number.isFinite(dpr) ? dpr : 1;
  return { w: Math.max(1, Math.round(cssW * r)), h: Math.max(1, Math.round(cssH * r)) };
}

/**
 * Vẽ lại toàn bộ (gọi sau mỗi thay đổi, đổi kích thước hoặc đổi DPI). `w`,`h` = kích thước CSS; `dpr` = devicePixelRatio
 * (canvas thật = w·dpr × h·dpr, xem canvasPixelSize).
 */
export function renderStrokes(ctx: StrokeCtx, st: AnnotState, w: number, h: number, dpr = 1) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const px = canvasPixelSize(w, h, dpr);
  ctx.clearRect(0, 0, px.w, px.h);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const all = st.current ? [...st.strokes, st.current] : st.strokes;
  for (const s of all) drawStroke(ctx, s, w, h);
  ctx.globalAlpha = 1;
}

function drawStroke(ctx: StrokeCtx, s: Stroke, w: number, h: number) {
  const P = (p: Pt): [number, number] => [p[0] * w, p[1] * h];
  ctx.strokeStyle = s.color;
  ctx.lineWidth = s.width;
  ctx.globalAlpha = s.alpha;
  if (s.tool === 'rect') {
    const [a, b] = [P(s.points[0]), P(s.points[1] ?? s.points[0])];
    ctx.strokeRect(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]));
    return;
  }
  if (s.tool === 'arrow') {
    const a = P(s.points[0]);
    const b = P(s.points[1] ?? s.points[0]);
    const [l, r] = arrowHead(a, b, s.width);
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.moveTo(l[0], l[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.lineTo(r[0], r[1]);
    ctx.stroke();
    return;
  }
  const pts = s.points.map(P);
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  // 1 điểm (chấm) → đoạn rất ngắn để lineCap tròn vẽ ra chấm
  if (pts.length === 1) ctx.lineTo(pts[0][0] + 0.01, pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.stroke();
}

// ---------------- Tin nhắn giữa thanh công cụ ↔ lớp vẽ (IPC qua main) ----------------

export type OverlayMode = 'draw' | 'mouse';
export type OverlayCmd =
  | { type: 'style'; style: ToolStyle }
  | { type: 'mode'; mode: OverlayMode }
  | { type: 'undo' }
  | { type: 'clear' }
  | { type: 'close' }
  /** Lớp vẽ → thanh công cụ: số nét (bật/tắt nút Hoàn tác, Xóa hết). */
  | { type: 'status'; count: number };

const TOOLS: AnnotTool[] = ['pen', 'highlighter', 'arrow', 'rect'];

/** Kiểm tra tin nhắn IPC (main và 2 cửa sổ lớp vẽ dùng chung) – sai dạng → null. */
export function parseOverlayCmd(v: unknown): OverlayCmd | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  switch (o.type) {
    case 'undo':
    case 'clear':
    case 'close':
      return { type: o.type };
    case 'mode':
      return o.mode === 'draw' || o.mode === 'mouse' ? { type: 'mode', mode: o.mode } : null;
    case 'status':
      return typeof o.count === 'number' && Number.isFinite(o.count) ? { type: 'status', count: Math.max(0, Math.floor(o.count)) } : null;
    case 'style': {
      const s = o.style as Record<string, unknown> | undefined;
      if (!s || !TOOLS.includes(s.tool as AnnotTool) || !PEN_COLORS.some((c) => c.key === s.color) || (s.size !== 'thin' && s.size !== 'thick')) return null;
      return { type: 'style', style: { tool: s.tool as AnnotTool, color: s.color as PenColorKey, size: s.size } };
    }
    default:
      return null;
  }
}
