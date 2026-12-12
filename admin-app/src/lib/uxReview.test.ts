import { describe, expect, it } from 'vitest';
import { ADMIN_NAV, NAV } from '../components/layout/nav';
import { useAlerts } from '../store/alertStore';
import { FONT_SCALE_PX, loadSettings } from './settings';

/** Rà soát UX (12/12/2026): các quy tắc có thể kiểm bằng test thuần. */
describe('UX-06 – "Đã xem" dừng báo vi phạm trên thẻ', () => {
  it('acknowledge bỏ máy khỏi danh sách nhấp nháy, máy khác giữ nguyên; máy không báo → không đổi state', () => {
    useAlerts.setState({ flashing: { 3: Date.now(), 7: Date.now() } });
    const before = useAlerts.getState();
    useAlerts.getState().acknowledge(99);
    expect(useAlerts.getState()).toBe(before);
    useAlerts.getState().acknowledge(3);
    expect(Object.keys(useAlerts.getState().flashing)).toEqual(['7']);
  });
});

describe('UX-12 – điều hướng theo vòng đời buổi dạy', () => {
  it('Giảng viên: Trong buổi → Chuẩn bị → Sau buổi → Lớp & hệ thống, mỗi nhóm liền khối', () => {
    const groups = NAV.map((n) => n.group).filter((g, i, a) => a.indexOf(g) === i);
    expect(groups).toEqual(['Trong buổi', 'Chuẩn bị', 'Sau buổi', 'Lớp & hệ thống']);
    const order = NAV.map((n) => n.group);
    for (const g of groups) {
      const first = order.indexOf(g);
      const last = order.lastIndexOf(g);
      expect(order.slice(first, last + 1).every((x) => x === g)).toBe(true);
    }
  });
  it('cùng trang → cùng nhãn ở 2 vai trò (trừ trang chỉ Quản trị viên có)', () => {
    for (const a of ADMIN_NAV) {
      const t = NAV.find((n) => n.to === a.to);
      if (t && !t.adminOnly) expect(a.label).toBe(t.label);
    }
  });
  it('Quản trị viên: "Lịch sử lệnh" nằm cùng nhóm với "Nhật ký hoạt động"', () => {
    const g = (to: string) => ADMIN_NAV.find((n) => n.to === to)?.group;
    expect(g('/history')).toBe(g('/audit'));
  });
});

describe('UX-07 – cỡ chữ', () => {
  it('mặc định Vừa = 16px; Nhỏ < Vừa < Lớn', () => {
    expect(loadSettings().fontScale).toBe('md');
    expect(FONT_SCALE_PX.md).toBe(16);
    expect(FONT_SCALE_PX.sm).toBeLessThan(FONT_SCALE_PX.md);
    expect(FONT_SCALE_PX.lg).toBeGreaterThan(FONT_SCALE_PX.md);
  });
});
