import type { User } from '../../types'
import { http } from './http'

export interface LoginResult {
  token: string
  expiresAt: string
  user: User
}

export const authApi = {
  login: (identifier: string, password: string) => http.post<LoginResult>('/auth/login', { identifier, password }),
  logout: () => http.post<{ ok: boolean }>('/auth/logout'),
  me: () => http.get<User>('/auth/me'),
  forgotPassword: (identifier: string) => http.post<{ message: string; resetToken?: string }>('/auth/forgot-password', { identifier }),
  resetPassword: (token: string, newPassword: string) => http.post<{ ok: boolean; message: string }>('/auth/reset-password', { token, newPassword }),
  changePassword: (currentPassword: string, newPassword: string) => http.post<{ ok: boolean }>('/auth/change-password', { currentPassword, newPassword }),
}
