import type { AuditLog, DashboardData, Permission, Preferences, User } from '../../types'
import { http } from './http'

export interface CreateUserInput {
  username: string
  email: string
  password: string
  fullName: string
  role: 'ADMIN' | 'USER'
}

export const userApi = {
  // --- tự phục vụ (ADMIN + USER) ---
  profile: () => http.get<User>('/me/profile'),
  updateProfile: (body: { fullName?: string; email?: string; avatarUrl?: string }) => http.put<User>('/me/profile', body),
  preferences: () => http.get<Preferences>('/me/preferences'),
  setPreferences: (p: Preferences) => http.put<Preferences>('/me/preferences', p),
  activity: (limit = 50) => http.get<AuditLog[]>('/me/activity', { limit }),
  dashboard: () => http.get<DashboardData>('/dashboard'),

  // --- quản trị (ADMIN) ---
  adminDashboard: () => http.get<DashboardData>('/admin/dashboard'),
  list: (q?: { q?: string; role?: string; status?: string }) => http.get<User[]>('/admin/users', q),
  create: (b: CreateUserInput) => http.post<User>('/admin/users', b),
  update: (id: number, b: Partial<Pick<User, 'email' | 'fullName' | 'role' | 'status'>>) => http.put<User>(`/admin/users/${id}`, b),
  remove: (id: number) => http.del<{ ok: boolean }>(`/admin/users/${id}`),
  resetPassword: (id: number, newPassword: string) => http.post<{ ok: boolean }>(`/admin/users/${id}/reset-password`, { newPassword }),
  permissions: (id: number) => http.get<Permission[]>(`/admin/users/${id}/permissions`),
  setPermissions: (id: number, grants: { deviceId?: number; roomId?: number; canViewScreen: boolean }[]) =>
    http.put<Permission[]>(`/admin/users/${id}/permissions`, grants),
}
