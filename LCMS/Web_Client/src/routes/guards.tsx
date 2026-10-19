import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { PageLoader } from '../components/common/Spinner'
import { useAuth } from '../hooks/useAuth'
import type { Role } from '../types'
export const homeFor = (role: Role) => {
  if (role === 'ADMIN') return '/admin'
  if (role === 'TEACHER') return '/teacher'
  if (role === 'STUDENT') return '/student'
  return '/teacher'
}

/** Chưa đăng nhập → /login (nhớ trang đang vào để quay lại sau khi đăng nhập). */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  const loc = useLocation()
  if (loading) return <PageLoader label="Đang kiểm tra phiên đăng nhập..." />
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname + loc.search }} />
  return <>{children}</>
}

/** Sai vai trò → chuyển về trang chủ của vai trò hiện tại. (Backend vẫn kiểm tra quyền độc lập.) */
export function RequireRole({ role, children }: { role: Role; children: ReactNode }) {
  const { user } = useAuth()
  if (!user) return null
  if (user.role !== role) return <Navigate to={homeFor(user.role)} replace />
  return <>{children}</>
}

export function RedirectHome() {
  const { user, loading } = useAuth()
  if (loading) return <PageLoader />
  return <Navigate to={user ? homeFor(user.role) : '/login'} replace />
}
