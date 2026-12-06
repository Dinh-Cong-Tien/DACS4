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

/** Điều hướng Giảng viên (theo phòng được phân công). */
export const NAV: NavItem[] = [
  { to: '/overview', label: 'Tổng quan', icon: <LayoutDashboard />, group: 'Giám sát' },
  { to: '/monitor', label: 'Giám sát phòng máy', icon: <LayoutGrid />, group: 'Giám sát' },
  { to: '/alerts', label: 'Cảnh báo', icon: <BellRing />, group: 'Giám sát' },
  {
    to: '/exams',
    get label() {
      return getTerms().Exam;
    },
    icon: <ClipboardList />,
    group: 'Điều hành',
  },
  // v1.17 – ngân hàng câu hỏi (kho riêng + dùng chung), cạnh "Bài kiểm tra".
  { to: '/question-bank', label: 'Ngân hàng câu hỏi', icon: <Library />, group: 'Điều hành' },
  { to: '/workspaces', label: 'Bài tập', icon: <FolderKanban />, group: 'Điều hành' },
  {
    to: '/sessions',
    get label() {
      return getTerms().Session;
    },
    icon: <CalendarCheck />,
    group: 'Điều hành',
  },
  { to: '/schedules', label: 'Hẹn giờ', icon: <AlarmClock />, group: 'Điều hành' },
  { to: '/history', label: 'Lịch sử lệnh', icon: <ScrollText />, group: 'Điều hành' },
  { to: '/classes', label: 'Lớp học', icon: <GraduationCap />, group: 'Quản lý' },
  { to: '/admin', label: 'Quản trị', icon: <UserCog />, group: 'Quản lý', adminOnly: true },
  { to: '/audit', label: 'Nhật ký hoạt động', icon: <History />, group: 'Hệ thống', adminOnly: true },
  { to: '/settings', label: 'Cài đặt', icon: <Settings />, group: 'Hệ thống' },
];

/** Điều hướng Quản trị viên hệ thống (ROLE_ADMIN): tập trung quản trị hạ tầng, tài khoản, bảo mật & vận hành toàn hệ thống. */
export const ADMIN_NAV: NavItem[] = [
  { to: '/overview', label: 'Tổng quan hệ thống', icon: <LayoutDashboard />, group: 'Toàn hệ thống' },
  { to: '/admin', label: 'Quản trị hệ thống', icon: <UserCog />, group: 'Toàn hệ thống', adminOnly: true },
  { to: '/alerts', label: 'Cảnh báo & Bảo mật', icon: <BellRing />, group: 'Toàn hệ thống' },
  { to: '/audit', label: 'Nhật ký hoạt động', icon: <History />, group: 'Toàn hệ thống', adminOnly: true },
  // Chỉ xem dữ liệu giảng dạy của mọi phòng (phiên, bài kiểm tra, bài tập, lớp) – thao tác do giảng viên thực hiện.
  { to: '/training', label: 'Giám sát đào tạo', icon: <GraduationCap />, group: 'Đào tạo', adminOnly: true },
  // v1.17: ADMIN xem mọi câu hỏi (chỉ đọc).
  { to: '/question-bank', label: 'Ngân hàng câu hỏi', icon: <Library />, group: 'Đào tạo' },
  { to: '/monitor', label: 'Giám sát máy trạm', icon: <LayoutGrid />, group: 'Hạ tầng & Vận hành' },
  { to: '/schedules', label: 'Hẹn giờ vận hành', icon: <AlarmClock />, group: 'Hạ tầng & Vận hành' },
  { to: '/history', label: 'Lịch sử lệnh', icon: <ScrollText />, group: 'Hạ tầng & Vận hành' },
  { to: '/settings', label: 'Cài đặt hệ thống', icon: <Settings />, group: 'Hệ thống' },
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
