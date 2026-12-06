// "Giám sát đào tạo" (ADMIN, chỉ xem): gộp / sắp xếp / lọc dữ liệu giảng dạy của mọi phòng – hàm thuần.
// Quy tắc nghiệp vụ: ADMIN quản trị toàn hệ thống; thao tác giảng dạy (ca thi, bài tập, buổi học, lớp, tin nhắn,
// kiểm soát ứng dụng, trình chiếu) do giảng viên phụ trách thực hiện – Server trả 403 nếu ADMIN gọi.
export type TrainingTab = 'sessions' | 'exams' | 'workspaces' | 'classes';
export const TRAINING_TABS: TrainingTab[] = ['sessions', 'exams', 'workspaces', 'classes'];

/** `?tab=` không hợp lệ → tab đầu tiên ("Phiên làm việc"). */
export function parseTrainingTab(v: string | null | undefined): TrainingTab {
  return TRAINING_TABS.includes(v as TrainingTab) ? (v as TrainingTab) : 'sessions';
}

export const trainingPath = (tab: TrainingTab) => `/training?tab=${tab}`;

/** Đường dẫn "danh sách" của trang chi tiết: ADMIN → tab tương ứng của Giám sát đào tạo; giảng viên → trang danh sách cũ. */
export function listPathFor(tab: TrainingTab, admin: boolean): string {
  return admin ? trainingPath(tab) : `/${tab}`;
}

/**
 * Gộp danh sách của nhiều phòng: bỏ trùng theo `id` (bản xuất hiện sau thắng), mới nhất trước theo `dateOf`
 * (ISO; thiếu ngày xếp cuối), cùng ngày → id lớn trước.
 */
export function mergeNewest<T extends { id: number }>(lists: T[][], dateOf: (x: T) => string | null | undefined): T[] {
  const byId = new Map<number, T>();
  for (const l of lists) for (const x of l) byId.set(x.id, x);
  const t = (x: T) => {
    const d = dateOf(x);
    const n = d ? Date.parse(d) : NaN;
    return Number.isFinite(n) ? n : -Infinity;
  };
  return [...byId.values()].sort((a, b) => t(b) - t(a) || b.id - a.id);
}

export interface TrainingFilter {
  /** null = mọi phòng. */
  roomId: number | null;
  /** null = mọi giảng viên. */
  teacher: string | null;
}

/**
 * Lọc theo phòng + người phụ trách. Dòng không có phòng (vd. lớp học) bỏ qua bộ lọc phòng.
 * `teacherOf` trả 1 tên hoặc danh sách tên (vd. giảng viên được phân công phòng khi bản ghi không có người tạo).
 */
export function filterTraining<T>(
  rows: T[],
  f: TrainingFilter,
  roomOf: (x: T) => number | null | undefined,
  teacherOf: (x: T) => string | readonly string[] | null | undefined,
): T[] {
  return rows.filter((x) => {
    if (f.roomId != null) {
      const r = roomOf(x);
      if (r != null && r !== f.roomId) return false;
    }
    if (f.teacher != null) {
      const t = teacherOf(x);
      const names = t == null ? [] : typeof t === 'string' ? [t] : t;
      if (!names.includes(f.teacher)) return false;
    }
    return true;
  });
}

/** Danh sách giảng viên (không trùng, bỏ rỗng, sắp theo tiếng Việt) để dựng bộ lọc. */
export function teacherOptions(names: readonly unknown[]): string[] {
  const s = new Set<string>();
  // Bỏ mọi giá trị không phải chuỗi (vd. id số) – trước đây `n.trim` làm sập trang Giám sát đào tạo.
  for (const n of names) if (typeof n === 'string' && n.trim()) s.add(n.trim());
  return [...s].sort((a, b) => a.localeCompare(b, 'vi'));
}

/** Số mục có `dateOf` trong `days` ngày gần nhất (tính từ `now`). */
export function countSince<T>(rows: T[], dateOf: (x: T) => string | null | undefined, days: number, now = Date.now()): number {
  const from = now - days * 86_400_000;
  return rows.filter((x) => {
    const d = dateOf(x);
    const n = d ? Date.parse(d) : NaN;
    return Number.isFinite(n) && n >= from && n <= now + 60_000;
  }).length;
}
