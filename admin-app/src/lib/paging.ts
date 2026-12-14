// FT-12 – "Tải thêm" cho danh sách lớn (nhật ký, lịch sử lệnh): Server trả theo trang (page, limit), app nối dần.

/** Nối trang cũ hơn vào cuối, bỏ bản ghi trùng id (có bản ghi mới chen vào giữa hai lần tải → trang bị lệch 1–2 dòng). */
export function appendPage<T extends { id: number }>(prev: T[], next: T[]): T[] {
  const seen = new Set(prev.map((r) => r.id));
  return [...prev, ...next.filter((r) => !seen.has(r.id))];
}

/** Làm mới trang đầu nhưng giữ các trang cũ đã tải thêm (không mất chỗ đang đọc khi tự làm mới). */
export function mergeHead<T extends { id: number }>(head: T[], prev: T[] | null, limit: number): T[] {
  if (!prev || prev.length <= limit) return head;
  const seen = new Set(head.map((r) => r.id));
  const oldestHead = head.length ? Math.min(...head.map((r) => r.id)) : Infinity;
  return [...head, ...prev.filter((r) => !seen.has(r.id) && r.id < oldestHead)];
}

/**
 * Số trang đã tải + đã hết dữ liệu chưa. Đếm trang riêng (không suy ra từ số dòng): tự làm mới trang đầu có thể chen
 * thêm dòng mới → số dòng không còn là bội của `limit`, suy ra trang kế sẽ nhảy cóc và bỏ sót dữ liệu.
 */
export interface PageState {
  pages: number;
  done: boolean;
}

/** Sau khi tải (lại) trang đầu. Đã "Tải thêm" (pages > 1) → giữ nguyên tiến độ, chỉ trang đầu được thay. */
export function afterHead(prev: PageState | null, size: number, limit: number): PageState {
  if (prev && prev.pages > 1) return prev;
  return { pages: 1, done: size < limit };
}

/** Sau khi "Tải thêm" được 1 trang `size` dòng. */
export function afterMore(prev: PageState, size: number, limit: number): PageState {
  return { pages: prev.pages + 1, done: size < limit };
}

/**
 * Trang kế tiếp cần tải; null = chưa tải gì hoặc đã hết dữ liệu (trang cuối trả về ít hơn `limit`). Bản ghi mới chen vào
 * đầu làm các trang trượt xuống → trang kế có thể trùng vài dòng đã có (appendPage bỏ trùng), không bao giờ sót.
 */
export function nextPage(state: PageState | null): number | null {
  return !state || state.done ? null : state.pages;
}
