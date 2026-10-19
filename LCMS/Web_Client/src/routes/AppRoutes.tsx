import { Link, Navigate, Route, Routes } from 'react-router-dom'
import { Icon } from '../components/common/Icon'
import { AdminLayout } from '../layouts/AdminLayout'
import { AuthLayout } from '../layouts/AuthLayout'
import { UserLayout } from '../layouts/UserLayout'
import { ForgotPasswordPage } from '../pages/auth/ForgotPasswordPage'
import { LoginPage } from '../pages/auth/LoginPage'
import { ResetPasswordPage } from '../pages/auth/ResetPasswordPage'
import { AdminAgentsPage } from '../pages/admin/agents/AdminAgentsPage'
import { AdminAlertDetailPage } from '../pages/admin/alerts/AdminAlertDetailPage'
import { AdminAlertsPage } from '../pages/admin/alerts/AdminAlertsPage'
import { AlertRulesPage } from '../pages/admin/alerts/AlertRulesPage'
import { AdminAuditPage } from '../pages/admin/audit/AdminAuditPage'
import { AdminBroadcastPage } from '../pages/admin/broadcasts/AdminBroadcastPage'
import { AdminDashboardPage } from '../pages/admin/dashboard/AdminDashboardPage'
import { AdminDevicesPage } from '../pages/admin/devices/AdminDevicesPage'
import { DeviceDetailLayout } from '../pages/admin/devices/detail/DeviceDetailLayout'
import { DeviceOverviewPage } from '../pages/admin/devices/detail/DeviceOverviewPage'
import { LockdownPage } from '../pages/admin/devices/detail/LockdownPage'
import { MonitoringPage } from '../pages/admin/devices/detail/MonitoringPage'
import { ProcessPage } from '../pages/admin/devices/detail/ProcessPage'
import { RemoteControlPage } from '../pages/admin/devices/detail/RemoteControlPage'
import { RemoteViewPage } from '../pages/admin/devices/detail/RemoteViewPage'
import { ScreenGridPage } from '../pages/admin/devices/ScreenGridPage'
import { AdminRoomsPage } from '../pages/admin/rooms/AdminRoomsPage'
import { AdminSessionsPage } from '../pages/admin/sessions/AdminSessionsPage'
import { AdminSettingsPage } from '../pages/admin/settings/AdminSettingsPage'
import { AdminUsersPage } from '../pages/admin/users/AdminUsersPage'
import { UserActivityPage } from '../pages/user/activity/UserActivityPage'
import { UserAlertDetailPage } from '../pages/user/alerts/UserAlertDetailPage'
import { UserAlertsPage } from '../pages/user/alerts/UserAlertsPage'
import { UserDashboardPage } from '../pages/user/dashboard/UserDashboardPage'
import { UserDeviceDetailPage } from '../pages/user/devices/UserDeviceDetailPage'
import { UserDevicesPage } from '../pages/user/devices/UserDevicesPage'
import { UserRemoteViewPage } from '../pages/user/devices/UserRemoteViewPage'
import { UserNotificationsPage } from '../pages/user/notifications/UserNotificationsPage'
import { ChangePasswordPage } from '../pages/user/profile/ChangePasswordPage'
import { PreferencesPage } from '../pages/user/profile/PreferencesPage'
import { UserProfilePage } from '../pages/user/profile/UserProfilePage'
import { TeacherLayout } from '../layouts/TeacherLayout'
import { StudentLayout } from '../layouts/StudentLayout'
import { TeacherPortalPage } from '../pages/teacher/TeacherPortalPage'
import { StudentPortalPage } from '../pages/student/StudentPortalPage'
import { StudentLessonsPage } from '../pages/student/StudentLessonsPage'
import { RedirectHome, RequireAuth, RequireRole } from './guards'

function NotFound() {
  return (
    <div className="grid min-h-[60vh] place-items-center text-center animate-fadeUp">
      <div className="max-w-sm">
        <div className="relative mx-auto mb-6 grid h-20 w-20 place-items-center rounded-3xl border border-line bg-surface shadow-card">
          <span className="absolute inset-0 rounded-3xl bg-gradient-to-br from-accent/15 to-transparent" />
          <Icon name="search" size={34} className="relative text-accent" />
        </div>
        <div className="num text-5xl font-extrabold tracking-tight text-ink">404</div>
        <h1 className="mt-2 text-lg font-semibold">Không tìm thấy trang này</h1>
        <p className="mt-1.5 text-sm text-muted">Đường dẫn có thể đã thay đổi hoặc bạn không có quyền truy cập.</p>
        <Link to="/" className="mt-6 inline-flex h-10 items-center gap-2 rounded-xl bg-accent px-4 text-sm font-semibold text-accent-ink shadow-btn transition hover:bg-accent-strong">
          <Icon name="home" size={16} /> Về trang chủ
        </Link>
      </div>
    </div>
  )
}

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AuthLayout />}>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
      </Route>

      {/* ADMIN */}
      <Route path="/admin" element={<RequireAuth><RequireRole role="ADMIN"><AdminLayout /></RequireRole></RequireAuth>}>
        <Route index element={<AdminDashboardPage />} />
        <Route path="devices" element={<AdminDevicesPage />} />
        <Route path="devices/:id" element={<DeviceDetailLayout />}>
          <Route index element={<DeviceOverviewPage />} />
          <Route path="monitoring" element={<MonitoringPage />} />
          <Route path="processes" element={<ProcessPage />} />
          <Route path="view" element={<RemoteViewPage />} />
          <Route path="control" element={<RemoteControlPage />} />
          <Route path="lockdown" element={<LockdownPage />} />
        </Route>
        <Route path="grid" element={<ScreenGridPage />} />
        <Route path="rooms" element={<AdminRoomsPage />} />
        <Route path="users" element={<AdminUsersPage />} />
        <Route path="agents" element={<AdminAgentsPage />} />
        <Route path="alerts" element={<AdminAlertsPage />} />
        <Route path="alerts/:id" element={<AdminAlertDetailPage />} />
        <Route path="alert-rules" element={<AlertRulesPage />} />
        <Route path="broadcast" element={<AdminBroadcastPage />} />
        <Route path="sessions" element={<AdminSessionsPage />} />
        <Route path="audit" element={<AdminAuditPage />} />
        <Route path="settings" element={<AdminSettingsPage />} />
        <Route path="notifications" element={<UserNotificationsPage />} />
        <Route path="profile" element={<UserProfilePage />} />
        <Route path="profile/password" element={<ChangePasswordPage />} />
        <Route path="profile/preferences" element={<PreferencesPage />} />
        <Route path="activity" element={<UserActivityPage />} />
        <Route path="*" element={<NotFound />} />
      </Route>

      {/* USER */}
      <Route element={<RequireAuth><RequireRole role="USER"><UserLayout /></RequireRole></RequireAuth>}>
        <Route path="/dashboard" element={<UserDashboardPage />} />
        <Route path="/devices" element={<UserDevicesPage />} />
        <Route path="/devices/:id" element={<UserDeviceDetailPage />} />
        <Route path="/devices/:id/view" element={<UserRemoteViewPage />} />
        <Route path="/alerts" element={<UserAlertsPage />} />
        <Route path="/alerts/:id" element={<UserAlertDetailPage />} />
        <Route path="/notifications" element={<UserNotificationsPage />} />
        <Route path="/activity" element={<UserActivityPage />} />
        <Route path="/profile" element={<UserProfilePage />} />
        <Route path="/profile/password" element={<ChangePasswordPage />} />
        <Route path="/profile/preferences" element={<PreferencesPage />} />
      </Route>

      {/* TEACHER (GIÁO VIÊN PHÒNG MÁY) */}
      <Route element={<RequireAuth><RequireRole role="TEACHER"><TeacherLayout /></RequireRole></RequireAuth>}>
        <Route path="/teacher" element={<TeacherPortalPage />} />
        <Route path="/teacher/devices" element={<Navigate to="/teacher" replace />} />
        <Route path="/teacher/devices/:id/view" element={<UserRemoteViewPage />} />
        <Route path="/teacher/grid" element={<ScreenGridPage />} />
        <Route path="/teacher/broadcast" element={<AdminBroadcastPage />} />
        <Route path="/teacher/activity" element={<UserActivityPage />} />
        <Route path="/teacher/profile" element={<UserProfilePage />} />
        <Route path="/teacher/profile/password" element={<ChangePasswordPage />} />
        <Route path="/teacher/profile/preferences" element={<PreferencesPage />} />
      </Route>

      {/* STUDENT (SINH VIÊN PHÒNG THỰC HÀNH) */}
      <Route element={<RequireAuth><RequireRole role="STUDENT"><StudentLayout /></RequireRole></RequireAuth>}>
        <Route path="/student" element={<StudentPortalPage />} />
        <Route path="/student/lessons" element={<StudentLessonsPage />} />
        <Route path="/student/notifications" element={<UserNotificationsPage />} />
        <Route path="/student/activity" element={<UserActivityPage />} />
        <Route path="/student/profile" element={<UserProfilePage />} />
        <Route path="/student/profile/password" element={<ChangePasswordPage />} />
        <Route path="/student/profile/preferences" element={<PreferencesPage />} />
      </Route>

      <Route path="/" element={<RedirectHome />} />
      <Route path="/admin-login" element={<Navigate to="/login" replace />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  )
}
