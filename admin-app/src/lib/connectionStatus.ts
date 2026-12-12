// FT-13 – nội dung dòng trạng thái kết nối (tách riêng để test).

/** Ngưỡng coi là CSDL phản hồi chậm (Neon qua Internet thường 50–300 ms; LAN < 10 ms). */
export const DB_SLOW_MS = 1500;

export function dbHealthNotice(h: { db: string; dbLatencyMs?: number } | null): string | null {
  if (!h) return null;
  if (h.db === 'DOWN') return 'Máy chủ không kết nối được cơ sở dữ liệu – thao tác lưu có thể thất bại.';
  if (h.db === 'UP' && typeof h.dbLatencyMs === 'number' && h.dbLatencyMs >= DB_SLOW_MS)
    return `Cơ sở dữ liệu phản hồi chậm (${h.dbLatencyMs} ms) – trang có thể tải lâu hơn bình thường.`;
  return null;
}
