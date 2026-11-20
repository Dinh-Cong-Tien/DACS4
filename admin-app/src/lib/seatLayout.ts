// Sơ đồ phòng máy (v1.6 F2): hàm thuần cho nhãn ô, kiểm tra, tự xếp chỗ, reducer kéo thả, thang màu lớp phủ.
import type { Computer, ComputerStatus, RoomLayout, Seat } from '../api/types';

export const LAYOUT_MIN = 1;
export const LAYOUT_MAX = 20;
export const DEFAULT_ROWS = 5;
export const DEFAULT_COLS = 8;

/** Hàng 0 → "A", 1 → "B"… (tối đa 20 hàng → "T"). */
export const rowLabel = (row: number) => String.fromCharCode(65 + row);
/** (1, 2) → "B3". */
export const seatLabel = (row: number, col: number) => `${rowLabel(row)}${col + 1}`;

const clampDim = (n: number, fallback: number) => {
  const v = Math.round(Number(n));
  if (!Number.isFinite(v)) return fallback;
  return Math.min(LAYOUT_MAX, Math.max(LAYOUT_MIN, v));
};

/**
 * Dựng sơ đồ từ dữ liệu sẵn có khi Server chưa trả /layout (hoặc làm giá trị khởi tạo):
 * kích thước từ RoomDto.layoutRows/Cols, chỗ ngồi từ ComputerDto.seatRow/seatCol.
 */
export function layoutFromComputers(rows: number | undefined, cols: number | undefined, computers: Computer[]): RoomLayout {
  const r = clampDim(rows ?? DEFAULT_ROWS, DEFAULT_ROWS);
  const c = clampDim(cols ?? DEFAULT_COLS, DEFAULT_COLS);
  const seats: Seat[] = [];
  for (const x of computers) {
    if (x.seatRow != null && x.seatCol != null) seats.push({ computerId: x.id, row: x.seatRow, col: x.seatCol });
  }
  return { rows: r, cols: c, seats };
}

/** Kiểm tra sơ đồ trước khi lưu – cùng quy tắc với Server (docs/03 v1.6). Trả về danh sách lỗi tiếng Việt. */
export function validateLayout(layout: RoomLayout, roomComputerIds: Iterable<number>): string[] {
  const errors: string[] = [];
  const { rows, cols, seats } = layout;
  if (!Number.isInteger(rows) || rows < LAYOUT_MIN || rows > LAYOUT_MAX) errors.push(`Số hàng phải từ ${LAYOUT_MIN} đến ${LAYOUT_MAX}.`);
  if (!Number.isInteger(cols) || cols < LAYOUT_MIN || cols > LAYOUT_MAX) errors.push(`Số cột phải từ ${LAYOUT_MIN} đến ${LAYOUT_MAX}.`);
  const valid = new Set(roomComputerIds);
  const cells = new Set<string>();
  const machines = new Set<number>();
  for (const s of seats) {
    if (!(s.row >= 0 && s.row < rows && s.col >= 0 && s.col < cols)) errors.push(`Máy #${s.computerId} nằm ngoài lưới.`);
    const key = `${s.row}:${s.col}`;
    if (cells.has(key)) errors.push(`Ô ${seatLabel(s.row, s.col)} có nhiều hơn một máy.`);
    cells.add(key);
    if (machines.has(s.computerId)) errors.push(`Máy #${s.computerId} được xếp vào nhiều ô.`);
    machines.add(s.computerId);
    if (!valid.has(s.computerId)) errors.push(`Máy #${s.computerId} không thuộc phòng này.`);
  }
  return errors;
}

const byName = (a: { computerName: string }, b: { computerName: string }) => a.computerName.localeCompare(b.computerName, 'vi', { numeric: true });

/**
 * "Tự xếp theo tên": xếp máy theo tên (PC1, PC2, … PC10 – so số tự nhiên) lần lượt từng hàng, trái → phải.
 * Thừa máy (lưới nhỏ hơn số máy) → máy dư để ở khay "Chưa xếp chỗ".
 */
export function autoArrange(computers: Pick<Computer, 'id' | 'computerName'>[], rows: number, cols: number): Seat[] {
  const sorted = [...computers].sort(byName);
  const seats: Seat[] = [];
  const cap = rows * cols;
  for (let i = 0; i < sorted.length && i < cap; i++) seats.push({ computerId: sorted[i].id, row: Math.floor(i / cols), col: i % cols });
  return seats;
}

/** Lưới vừa đủ cho n máy với số cột mặc định (dùng gợi ý khi tự xếp mà lưới quá nhỏ). */
export function suggestRows(n: number, cols: number): number {
  return Math.min(LAYOUT_MAX, Math.max(LAYOUT_MIN, Math.ceil(n / Math.max(1, cols))));
}

// ---------------- Reducer chế độ sửa (kéo thả) ----------------
export type LayoutAction =
  /** Thả máy vào ô: ô có máy khác → đổi chỗ (máy kia về ô cũ của máy được kéo, hoặc về khay nếu máy kéo từ khay). */
  | { type: 'place'; computerId: number; row: number; col: number }
  /** Thả máy về khay "Chưa xếp chỗ". */
  | { type: 'unplace'; computerId: number }
  /** Đổi số hàng/cột: máy nằm ngoài lưới mới về khay. */
  | { type: 'resize'; rows: number; cols: number }
  | { type: 'auto'; computers: Pick<Computer, 'id' | 'computerName'>[] }
  | { type: 'clear' }
  | { type: 'reset'; layout: RoomLayout };

export function layoutReducer(state: RoomLayout, a: LayoutAction): RoomLayout {
  switch (a.type) {
    case 'place': {
      if (a.row < 0 || a.col < 0 || a.row >= state.rows || a.col >= state.cols) return state;
      const from = state.seats.find((s) => s.computerId === a.computerId);
      if (from && from.row === a.row && from.col === a.col) return state;
      const occupant = state.seats.find((s) => s.row === a.row && s.col === a.col);
      const seats = state.seats.filter((s) => s.computerId !== a.computerId && s !== occupant);
      seats.push({ computerId: a.computerId, row: a.row, col: a.col });
      if (occupant && from) seats.push({ computerId: occupant.computerId, row: from.row, col: from.col });
      return { ...state, seats };
    }
    case 'unplace': {
      if (!state.seats.some((s) => s.computerId === a.computerId)) return state;
      return { ...state, seats: state.seats.filter((s) => s.computerId !== a.computerId) };
    }
    case 'resize': {
      const rows = clampDim(a.rows, state.rows);
      const cols = clampDim(a.cols, state.cols);
      if (rows === state.rows && cols === state.cols) return state;
      return { ...state, rows, cols, seats: state.seats.filter((s) => s.row < rows && s.col < cols) };
    }
    case 'auto':
      return { ...state, seats: autoArrange(a.computers, state.rows, state.cols) };
    case 'clear':
      return state.seats.length ? { ...state, seats: [] } : state;
    case 'reset':
      return { rows: a.layout.rows, cols: a.layout.cols, seats: [...a.layout.seats] };
  }
}

/** Sơ đồ có khác bản gốc không (bật nút Lưu / hỏi khi Hủy). */
export function layoutChanged(a: RoomLayout, b: RoomLayout): boolean {
  if (a.rows !== b.rows || a.cols !== b.cols || a.seats.length !== b.seats.length) return true;
  const key = (s: Seat) => `${s.computerId}@${s.row}:${s.col}`;
  const set = new Set(a.seats.map(key));
  return b.seats.some((s) => !set.has(key(s)));
}

/** Bản đồ "row:col" → computerId. */
export function seatIndex(seats: Seat[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const s of seats) m.set(`${s.row}:${s.col}`, s.computerId);
  return m;
}

// ---------------- Lớp phủ ----------------
export type Overlay = 'status' | 'cpu' | 'alerts';

/** Thang màu CPU xanh → vàng → đỏ (≥ 90% đỏ hẳn). Trả về màu CSS (hsl). null = không có số liệu. */
export function cpuColor(cpu: number | null | undefined): string | null {
  if (cpu == null || !Number.isFinite(cpu)) return null;
  const v = Math.max(0, Math.min(100, cpu));
  if (v >= 90) return 'hsl(350 85% 58%)';
  // 0% → hue 145 (xanh lá), 50% → 48 (vàng), 90% → 5 (đỏ)
  const hue = v <= 50 ? 145 - (v / 50) * 97 : 48 - ((v - 50) / 40) * 43;
  return `hsl(${Math.round(hue)} 80% 48%)`;
}

export type StatusOverlayKey = ComputerStatus | 'WATCHING';

/** Trạng thái hiển thị trên lớp phủ "Trạng thái": máy đang nhận bài giảng (không khóa/thi) → tím nhạt. */
export function statusOverlayKey(status: ComputerStatus, watchingBroadcast: boolean): StatusOverlayKey {
  if (status === 'ONLINE' && watchingBroadcast) return 'WATCHING';
  return status;
}

export type AlertOverlayKey = 'alert' | 'blocked' | 'none';

/** Lớp phủ "Cảnh báo": tím = cảnh báo tài nguyên đang mở / vi phạm thi; vàng = vừa bị chặn ứng dụng (10 phút). */
export function alertOverlayKey(hasAlert: boolean, recentlyBlocked: boolean): AlertOverlayKey {
  if (hasAlert) return 'alert';
  if (recentlyBlocked) return 'blocked';
  return 'none';
}

/** Tên máy rút gọn cho ô nhỏ: "LAB01-PC05" → "PC05". */
export function shortName(name: string): string {
  const parts = name.split(/[-_]/).filter(Boolean);
  const last = parts[parts.length - 1] ?? name;
  return last.length > 9 ? last.slice(-9) : last;
}

/** Máy có đang nhận buổi chiếu màn hình (`/topic/broadcast`) không – máy nguồn của Student Showcase thì không. */
export function isWatchingBroadcast(
  ev: { active: boolean; roomId: number; computerIds?: number[] | null; sourceComputerId?: number | null } | null,
  roomId: number | null,
  computerId: number,
): boolean {
  if (!ev || !ev.active || ev.roomId !== roomId) return false;
  if (ev.sourceComputerId === computerId) return false;
  return !ev.computerIds || ev.computerIds.includes(computerId);
}
