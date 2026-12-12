import { AlarmClock, BellRing, CalendarCheck, ClipboardList, Library, FolderKanban, GraduationCap, History, LayoutDashboard, LayoutGrid, ScrollText, Settings, UserCog } from 'lucide-react';
import type { ReactNode } from 'react';
import { getTerms } from '../../store/termsStore';
import { trainingPath, type TrainingTab } from '../../lib/training';

export interface NavItem {
  to: string;
  label: string;
  icon: ReactNode;
  group: string;
  adminOnly?: boolean;
}

/**
 * Điều hướng Giảng viên – nhóm theo VÒNG ĐỜI BUỔI DẠY (UX-12): việc làm trong buổi → chuẩn bị trước buổi → xem lại sau
 * buổi → lớp & hệ thống. Trước đây "Điều hành" dồn 6 mục khác giai đoạn vào một nhóm.
 */
export const NAV: NavItem[] = [
  { to: '/overview', label: 'Tổng quan', icon: <LayoutDashboard />, group: 'Trong buổi' },
  { to: '/monitor', label: 'Giám sát phòng máy', icon: <LayoutGrid />, group: 'Trong buổi' },
  { to: '/alerts', label: 'Cảnh báo', icon: <BellRing />, group: 'Trong buổi' },
  {
    to: '/exams',
    get label() {
      return getTerms().Exam;
    },
    icon: <ClipboardList />,
    group: 'Chuẩn bị',
  },
  // v1.17 – ngân hàng câu hỏi (kho riêng + dùng chung), cạnh "Bài kiểm tra".
  { to: '/question-bank', label: 'Ngân hàng câu hỏi', icon: <Library />, group: 'Chuẩn bị' },
  { to: '/workspaces', label: 'Bài tập', icon: <FolderKanban />, group: 'Chuẩn bị' },
  { to: '/schedules', label: 'Hẹn giờ', icon: <AlarmClock />, group: 'Chuẩn bị' },
  {
    to: '/sessions',
    get label() {
      return getTerms().Session;
    },
    icon: <CalendarCheck />,
    group: 'Sau buổi',
  },
  { to: '/history', label: 'Lịch sử lệnh', icon: <ScrollText />, group: 'Sau buổi' },
  { to: '/classes', label: 'Lớp học', icon: <GraduationCap />, group: 'Lớp & hệ thống' },
  { to: '/admin', label: 'Quản trị', icon: <UserCog />, group: 'Lớp & hệ thống', adminOnly: true },
  { to: '/audit', label: 'Nhật ký hoạt động', icon: <History />, group: 'Lớp & hệ thống', adminOnly: true },
  { to: '/settings', label: 'Cài đặt', icon: <Settings />, group: 'Lớp & hệ thống' },
];

/**
 * Điều hướng Quản trị viên (ROLE_ADMIN). UX-12: cùng trang → cùng nhãn ở 2 vai trò; "Lịch sử lệnh" nằm cạnh "Nhật ký hoạt động".
 */
export const ADMIN_NAV: NavItem[] = [
  { to: '/overview', label: 'Tổng quan', icon: <LayoutDashboard />, group: 'Toàn hệ thống' },
  { to: '/admin', label: 'Quản trị', icon: <UserCog />, group: 'Toàn hệ thống', adminOnly: true },
  { to: '/alerts', label: 'Cảnh báo', icon: <BellRing />, group: 'Toàn hệ thống' },
  // Chỉ xem dữ liệu giảng dạy của mọi phòng (phiên, bài kiểm tra, bài tập, lớp) – thao tác do giảng viên thực hiện.
  { to: '/training', label: 'Giám sát đào tạo', icon: <GraduationCap />, group: 'Đào tạo', adminOnly: true },
  // v1.17: ADMIN xem mọi câu hỏi (chỉ đọc).
  { to: '/question-bank', label: 'Ngân hàng câu hỏi', icon: <Library />, group: 'Đào tạo' },
  { to: '/monitor', label: 'Giám sát phòng máy', icon: <LayoutGrid />, group: 'Vận hành' },
  { to: '/schedules', label: 'Hẹn giờ', icon: <AlarmClock />, group: 'Vận hành' },
  { to: '/audit', label: 'Nhật ký hoạt động', icon: <History />, group: 'Nhật ký', adminOnly: true },
  { to: '/history', label: 'Lịch sử lệnh', icon: <ScrollText />, group: 'Nhật ký' },
  { to: '/settings', label: 'Cài đặt', icon: <Settings />, group: 'Cài đặt' },
];

/** `qbank = false` (Server cũ, 404 /question-bank) → ẩn "Ngân hàng câu hỏi". */
export const navFor = (admin: boolean, qbank: boolean | null = null) =>
  (admin ? ADMIN_NAV : NAV.filter((n) => !n.adminOnly)).filter((n) => qbank !== false || n.to !== '/question-bank');

/** Trang chi tiết giảng dạy → tab tương ứng của "Giám sát đào tạo" (ADMIN). */
const TRAINING_DETAIL: [RegExp, TrainingTab][] = [
  [/^\/exams(\/|$)/, 'exams'],
  [/^\/workspaces(\/|$)/, 'workspaces'],
  [/^\/sessions(\/|$)/, 'sessions'],
  [/^\/classes(\/|$)/, 'classes'],
];
export function trainingTabOf(pathname: string): TrainingTab | null {
  return TRAINING_DETAIL.find(([re]) => re.test(pathname))?.[1] ?? null;
}

/** Mục điều hướng khớp dài nhất với đường dẫn hiện tại (cho breadcrumb). */
export function currentNav(pathname: string, admin = false): NavItem | undefined {
  const list = navFor(admin);
  // Chi tiết máy trạm (/computers/:id) nằm dưới "Giám sát phòng máy / Giám sát máy trạm".
  if (pathname.startsWith('/computers/')) return list.find((n) => n.to === '/monitor') ?? NAV.find((n) => n.to === '/monitor');
  // ADMIN: chi tiết ca thi / bài tập / buổi / lớp nằm dưới "Giám sát đào tạo".
  if (admin && trainingTabOf(pathname)) return ADMIN_NAV.find((n) => n.to === '/training');
  const match = (src: NavItem[]) =>
    [...src].filter((n) => pathname === n.to || pathname.startsWith(n.to + '/')).sort((a, b) => b.to.length - a.to.length)[0];
  return match(list) ?? match(NAV);
}

/** Trang chi tiết nằm dưới một mục điều hướng → nhãn cấp cuối của breadcrumb (null nếu là trang danh sách). */
export function detailLabel(pathname: string): string | null {
  if (/^\/computers\/[^/]+/.test(pathname)) return 'Chi tiết máy trạm';
  if (/^\/exams\/[^/]+/.test(pathname)) return `Chi tiết ${getTerms().exam}`;
  if (/^\/workspaces\/[^/]+/.test(pathname)) return 'Chi tiết bài tập';
  if (/^\/sessions\/[^/]+/.test(pathname)) return `Báo cáo ${getTerms().session}`;
  if (/^\/classes\/[^/]+/.test(pathname)) return 'Chi tiết lớp';
  return null;
}

/** Đích của mục breadcrumb cấp giữa (ADMIN ở trang chi tiết giảng dạy → đúng tab của Giám sát đào tạo). */
export function crumbHref(pathname: string, admin = false): string | undefined {
  const tab = admin ? trainingTabOf(pathname) : null;
  return tab ? trainingPath(tab) : currentNav(pathname, admin)?.to;
}
