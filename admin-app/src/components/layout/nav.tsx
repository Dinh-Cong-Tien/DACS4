import { AlarmClock, BellRing, CalendarCheck, ClipboardList, GraduationCap, History, LayoutDashboard, LayoutGrid, ScrollText, Settings, UserCog } from 'lucide-react';
import type { ReactNode } from 'react';
import { getTerms } from '../../store/termsStore';

export interface NavItem {
  to: string;
  label: string;
  icon: ReactNode;
  group: string;
  adminOnly?: boolean;
}

/** Điều hướng chính (docs/06 Mục 6): nhóm theo GIÁM SÁT / ĐIỀU HÀNH / QUẢN LÝ / HỆ THỐNG. */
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

export const navFor = (admin: boolean) => NAV.filter((n) => admin || !n.adminOnly);

/** Mục điều hướng khớp dài nhất với đường dẫn hiện tại (cho breadcrumb). */
export function currentNav(pathname: string): NavItem | undefined {
  // Chi tiết máy trạm (/computers/:id) nằm dưới "Giám sát phòng máy".
  if (pathname.startsWith('/computers/')) return NAV.find((n) => n.to === '/monitor');
  return [...NAV].filter((n) => pathname === n.to || pathname.startsWith(n.to + '/')).sort((a, b) => b.to.length - a.to.length)[0];
}

/** Trang chi tiết nằm dưới một mục điều hướng → nhãn cấp cuối của breadcrumb (null nếu là trang danh sách). */
export function detailLabel(pathname: string): string | null {
  if (/^\/computers\/[^/]+/.test(pathname)) return 'Chi tiết máy trạm';
  if (/^\/exams\/[^/]+/.test(pathname)) return `Chi tiết ${getTerms().exam}`;
  if (/^\/sessions\/[^/]+/.test(pathname)) return `Báo cáo ${getTerms().session}`;
  if (/^\/classes\/[^/]+/.test(pathname)) return 'Chi tiết lớp';
  return null;
}
