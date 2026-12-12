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

/** Trang kế tiếp cần tải; null = đã hết dữ liệu (trang cuối trả về ít hơn `limit`). */
export function nextPage(loaded: number, limit: number, lastPageSize: number): number | null {
  if (lastPageSize < limit) return null;
  return Math.ceil(loaded / limit);
}
