// Chế độ giám sát (ADMIN): trang chi tiết giảng dạy (ca thi, bài tập, buổi học, lớp) chỉ xem – ẩn mọi thao tác ghi.
import { Eye } from 'lucide-react';
import { isAdmin, useAuth } from '../store/authStore';
import { Callout } from './ui';

/** true = người dùng là ADMIN → trang giảng dạy ở chế độ chỉ xem. */
export const useOversight = () => useAuth((s) => isAdmin(s.user));

export const OVERSIGHT_TEXT = 'Chế độ giám sát – chỉ xem. Thao tác giảng dạy do giảng viên phụ trách thực hiện.';

export function OversightCallout({ className = 'mb-4' }: { className?: string }) {
  return (
    <Callout tone="info" icon={<Eye />} className={className}>
      {OVERSIGHT_TEXT}
    </Callout>
  );
}
