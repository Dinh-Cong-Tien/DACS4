// v1.19 – ô tìm kiếm dạng "chứa chuỗi" trên các bảng (tài khoản, nhật ký thao tác, lịch sử lệnh): không phân biệt
// hoa thường / dấu tiếng Việt / dạng Unicode dựng sẵn – tổ hợp. Trước đây dùng toLowerCase().includes → gõ
// "nguyen" không ra "Nguyễn Văn A", bộ gõ Unicode tổ hợp gõ "Nguyễn" cũng không khớp dữ liệu dựng sẵn.
import { fold } from './roomSearch';

/** Truy vấn rỗng → true; ngược lại 1 trong các giá trị chứa truy vấn (sau khi bỏ dấu). */
export function matchesText(query: string, values: readonly (string | null | undefined)[]): boolean {
  const q = fold(query.trim());
  if (!q) return true;
  return values.some((v) => !!v && fold(v).includes(q));
}
