// Kiểm tra đổi mật khẩu phía client (v1.3, docs/03 Mục 1.3) – hàm thuần, có test.

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 72;

export type PasswordField = 'current' | 'next' | 'confirm';
export type PasswordErrors = Partial<Record<PasswordField, string>>;

/** Kiểm tra phía client (Server kiểm tra lại); trả về lỗi theo từng ô (rỗng = hợp lệ). */
export function validatePasswordChange(current: string, next: string, confirm: string): PasswordErrors {
  const e: PasswordErrors = {};
  if (!current) e.current = 'Nhập mật khẩu hiện tại.';
  if (!next) e.next = 'Nhập mật khẩu mới.';
  else if (next.length < PASSWORD_MIN || next.length > PASSWORD_MAX) e.next = `Mật khẩu mới phải dài ${PASSWORD_MIN}–${PASSWORD_MAX} ký tự.`;
  else if (current && next === current) e.next = 'Mật khẩu mới phải khác mật khẩu hiện tại.';
  if (!confirm) e.confirm = 'Nhập lại mật khẩu mới.';
  else if (next !== confirm) e.confirm = 'Mật khẩu nhập lại không khớp.';
  return e;
}

/**
 * Lỗi Server → ô cần báo lỗi. 400 "Mật khẩu hiện tại không đúng" → ô hiện tại; 400 khác (độ dài, trùng mật khẩu cũ) → ô mới;
 * 429 / lỗi mạng → thông báo chung.
 */
export function mapPasswordError(status: number, message: string): { field: PasswordField | null; message: string } {
  if (status === 429) return { field: null, message: 'Bạn đã nhập sai mật khẩu hiện tại quá nhiều lần. Vui lòng đợi khoảng 5 phút rồi thử lại.' };
  if (status === 400) {
    if (/hiện tại|current/i.test(message)) return { field: 'current', message: message || 'Mật khẩu hiện tại không đúng.' };
    return { field: 'next', message: message || 'Mật khẩu mới không hợp lệ.' };
  }
  return { field: null, message };
}

/** Độ mạnh gợi ý: 0 trống, 1 quá ngắn, 2 đạt, 3 mạnh (≥ 10 ký tự, có số và ký tự đặc biệt). */
export function passwordStrength(pw: string): 0 | 1 | 2 | 3 {
  if (!pw) return 0;
  if (pw.length < PASSWORD_MIN) return 1;
  return pw.length >= 10 && /\d/.test(pw) && /[^A-Za-z0-9]/.test(pw) ? 3 : 2;
}
