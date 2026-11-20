import { create } from 'zustand';

// v1.7 – "Môi trường sử dụng": bộ từ hiển thị dùng chung toàn hệ thống (Server lưu, GET/PUT /api/v1/system/terminology).
// Hệ thống vận hành chung cho mọi nơi (trường học, doanh nghiệp, trung tâm…); chỉ cách GỌI vai trò / hoạt động thay đổi.
// Mã nguồn, API, CSDL giữ tên cũ (ROLE_TEACHER, sessions, exams…).

export type TermsPreset = 'GENERAL' | 'EDUCATION' | 'ENTERPRISE' | 'CUSTOM';

export interface Terms {
  preset: TermsPreset;
  /** Người điều khiển các máy (người quản lý / giảng viên / quản lý…). Chữ thường. */
  manager: string;
  /** Người dùng máy trạm (người dùng / sinh viên / nhân viên…). */
  user: string;
  /** Phiên có điểm danh (phiên làm việc / buổi học / ca làm việc…). */
  session: string;
  /** Bài trắc nghiệm có Kiosk (bài kiểm tra / ca thi…). */
  exam: string;
  /** Mã nhận dạng người làm bài (mã người dùng / mã sinh viên / mã nhân viên…). */
  userCode: string;
}

export const PRESETS: Record<Exclude<TermsPreset, 'CUSTOM'>, Terms> = {
  GENERAL: { preset: 'GENERAL', manager: 'người quản lý', user: 'người dùng', session: 'phiên làm việc', exam: 'bài kiểm tra', userCode: 'mã người dùng' },
  EDUCATION: { preset: 'EDUCATION', manager: 'giảng viên', user: 'sinh viên', session: 'buổi học', exam: 'ca thi', userCode: 'mã sinh viên' },
  ENTERPRISE: { preset: 'ENTERPRISE', manager: 'quản lý', user: 'nhân viên', session: 'ca làm việc', exam: 'bài kiểm tra', userCode: 'mã nhân viên' },
};

export const PRESET_LABEL: Record<TermsPreset, string> = {
  GENERAL: 'Chung',
  EDUCATION: 'Giáo dục',
  ENTERPRISE: 'Doanh nghiệp',
  CUSTOM: 'Tùy chỉnh',
};

export const TERM_MAX = 40;
const KEY = 'labmaster.terms';

/** Viết hoa chữ cái đầu ("buổi học" → "Buổi học"). */
export const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/** Bộ từ kèm dạng viết hoa đầu câu: t.manager / t.Manager, t.user / t.User… */
export interface TermsView extends Terms {
  Manager: string;
  User: string;
  Session: string;
  Exam: string;
  UserCode: string;
}

export function view(t: Terms): TermsView {
  return { ...t, Manager: cap(t.manager), User: cap(t.user), Session: cap(t.session), Exam: cap(t.exam), UserCode: cap(t.userCode) };
}

/** Kiểm tra bộ từ nhận về (mỗi trường 1–40 ký tự); sai → null. */
export function validTerms(x: unknown): Terms | null {
  const o = x as Partial<Terms> | null;
  if (!o || typeof o !== 'object') return null;
  const fields = [o.manager, o.user, o.session, o.exam, o.userCode];
  if (!fields.every((f) => typeof f === 'string' && f.trim().length > 0 && f.trim().length <= TERM_MAX)) return null;
  const preset = (['GENERAL', 'EDUCATION', 'ENTERPRISE', 'CUSTOM'] as const).includes(o.preset as TermsPreset) ? (o.preset as TermsPreset) : 'CUSTOM';
  return { preset, manager: o.manager!.trim(), user: o.user!.trim(), session: o.session!.trim(), exam: o.exam!.trim(), userCode: o.userCode!.trim() };
}

function loadCached(): Terms {
  try {
    return validTerms(JSON.parse(localStorage.getItem(KEY) ?? 'null')) ?? PRESETS.GENERAL;
  } catch {
    return PRESETS.GENERAL;
  }
}

export const useTermsStore = create<{ terms: TermsView }>(() => ({ terms: view(loadCached()) }));

/** Áp bộ từ từ Server (lưu localStorage để lần mở sau hiện đúng ngay). */
export function setTerms(t: Terms) {
  const v = validTerms(t);
  if (!v) return;
  try {
    localStorage.setItem(KEY, JSON.stringify(v));
  } catch {
    /* chế độ riêng tư – vẫn dùng trong phiên */
  }
  useTermsStore.setState({ terms: view(v) });
}

/** Hook cho component: const t = useTerms(); `${t.Manager} đang trình chiếu`. */
export const useTerms = () => useTermsStore((s) => s.terms);

/** Dùng ngoài React (nhãn nhật ký, Excel/PDF, thông báo). */
export const getTerms = () => useTermsStore.getState().terms;
