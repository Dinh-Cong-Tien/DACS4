import { describe, expect, it } from 'vitest';
import { ADMIN_NAV, crumbHref, currentNav, navFor, trainingTabOf } from './nav';

describe('role navigation separation (ADMIN vs TEACHER)', () => {
  it('ROLE_ADMIN sees system-wide administration & infrastructure routes, hiding classroom teaching routes', () => {
    const adminRoutes = navFor(true).map((n) => n.to);
    expect(adminRoutes).toEqual(['/overview', '/admin', '/alerts', '/audit', '/training', '/question-bank', '/monitor', '/schedules', '/history', '/settings']);
    expect(adminRoutes).not.toContain('/exams');
    expect(adminRoutes).not.toContain('/workspaces');
    expect(adminRoutes).not.toContain('/sessions');
    expect(adminRoutes).not.toContain('/classes');
  });

  it('ROLE_TEACHER sees classroom teaching routes, hiding adminOnly routes', () => {
    const teacherRoutes = navFor(false).map((n) => n.to);
    expect(teacherRoutes).toContain('/exams');
    expect(teacherRoutes).toContain('/workspaces');
    expect(teacherRoutes).toContain('/sessions');
    expect(teacherRoutes).toContain('/classes');
    expect(teacherRoutes).not.toContain('/admin');
    expect(teacherRoutes).not.toContain('/audit');
  });

  it('currentNav resolves role-specific labels and falls back for detail routes', () => {
    expect(currentNav('/overview', true)?.label).toBe('Tổng quan hệ thống');
    expect(currentNav('/overview', false)?.label).toBe('Tổng quan');
    expect(currentNav('/computers/12', true)?.to).toBe('/monitor');
    expect(currentNav('/exams/5', true)?.to).toBe('/training');
    expect(currentNav('/exams/5', false)?.to).toBe('/exams');
  });

  it('ADMIN_NAV has the read-only "Giám sát đào tạo" group right after "Toàn hệ thống"', () => {
    const training = ADMIN_NAV.find((n) => n.to === '/training');
    expect(training?.label).toBe('Giám sát đào tạo');
    expect(training?.group).toBe('Đào tạo');
    const groups = [...new Set(ADMIN_NAV.map((n) => n.group))];
    expect(groups.indexOf('Đào tạo')).toBe(groups.indexOf('Toàn hệ thống') + 1);
    expect(navFor(false).map((n) => n.to)).not.toContain('/training');
  });

  it('teaching detail pages sit under "Giám sát đào tạo" for ADMIN (breadcrumb links to the matching tab)', () => {
    for (const [path, tab] of [
      ['/exams/5', 'exams'],
      ['/workspaces/2', 'workspaces'],
      ['/sessions/9', 'sessions'],
      ['/classes/3', 'classes'],
    ] as const) {
      expect(trainingTabOf(path)).toBe(tab);
      expect(currentNav(path, true)?.label).toBe('Giám sát đào tạo');
      expect(crumbHref(path, true)).toBe(`/training?tab=${tab}`);
    }
    expect(trainingTabOf('/examsx/1')).toBeNull();
    expect(trainingTabOf('/monitor')).toBeNull();
    expect(crumbHref('/exams/5', false)).toBe('/exams');
    expect(crumbHref('/computers/1', true)).toBe('/monitor');
    expect(currentNav('/training', true)?.to).toBe('/training');
  });

  it('v1.17: "Ngân hàng câu hỏi" – TEACHER cạnh Bài kiểm tra (Điều hành), ADMIN nhóm Đào tạo; Server cũ → ẩn', () => {
    const t = navFor(false);
    const i = t.findIndex((n) => n.to === '/question-bank');
    expect(t[i - 1].to).toBe('/exams');
    expect(t[i].group).toBe('Điều hành');
    expect(ADMIN_NAV.find((n) => n.to === '/question-bank')?.group).toBe('Đào tạo');
    expect(navFor(false, false).map((n) => n.to)).not.toContain('/question-bank');
    expect(navFor(true, false).map((n) => n.to)).not.toContain('/question-bank');
    expect(currentNav('/question-bank', true)?.label).toBe('Ngân hàng câu hỏi');
  });
});
