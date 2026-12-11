// v1.19 (docs/03 Mục 22.1): mở trang web / chạy chương trình trên máy trạm – cùng quy tắc với Admin App và Server.
import type { LaunchKind } from '../api/types';

export const LAUNCH_MAX_URL = 2000;
export const LAUNCH_MAX_PROGRAM = 260;
export const LAUNCH_MAX_ARGS = 500;

export const PROGRAM_PRESETS: { label: string; target: string }[] = [
  { label: 'Notepad', target: 'notepad' },
  { label: 'Máy tính', target: 'calc' },
  { label: 'Paint', target: 'mspaint' },
  { label: 'Word', target: 'winword' },
  { label: 'Excel', target: 'excel' },
  { label: 'PowerPoint', target: 'powerpnt' },
  { label: 'VS Code', target: 'code' },
  { label: 'Thư mục Bài tập', target: '%USERPROFILE%\\Desktop\\BaiTap' },
  { label: 'Thư mục Tài liệu', target: '%USERPROFILE%\\Desktop\\TaiLieu' },
];

/** "lms.vku.udn.vn" → "https://lms.vku.udn.vn"; IP / localhost → "http://". */
export function normalizeUrl(raw: string): string {
  const s = raw.trim();
  if (!s || /^[a-z][a-z0-9+.-]*:\/\//i.test(s)) return s;
  if (/^(localhost|\d{1,3}(\.\d{1,3}){3})(:\d+)?(\/|$)/i.test(s)) return `http://${s}`;
  if (/^[^\s/:]+\.[^\s/:]+/.test(s)) return `https://${s}`;
  return s;
}

const CONTROL = /[\u0000-\u001f\u007f]/;

/** Trả câu lỗi tiếng Việt hoặc null (giống ClassroomActionService.validateLaunch của Server). */
export function launchError(kind: LaunchKind, target: string, args = ''): string | null {
  const t = target.trim();
  if (!t) return kind === 'URL' ? 'Nhập địa chỉ trang web' : 'Nhập tên hoặc đường dẫn chương trình';
  if (CONTROL.test(t)) return 'Có ký tự không hợp lệ';
  if (kind === 'URL') {
    if (t.length > LAUNCH_MAX_URL) return `Địa chỉ tối đa ${LAUNCH_MAX_URL} ký tự`;
    if (!/^https?:\/\/[^\s/?#]+/i.test(t)) return 'Địa chỉ phải bắt đầu bằng http:// hoặc https://';
    return null;
  }
  if (t.length > LAUNCH_MAX_PROGRAM) return `Đường dẫn tối đa ${LAUNCH_MAX_PROGRAM} ký tự`;
  if (t.includes('"')) return 'Đường dẫn không được chứa dấu "';
  if (args.trim().length > LAUNCH_MAX_ARGS) return `Tham số tối đa ${LAUNCH_MAX_ARGS} ký tự`;
  if (CONTROL.test(args)) return 'Tham số không được xuống dòng';
  return null;
}
