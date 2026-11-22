import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import AppShell from './components/AppShell';
import { ToastHost } from './components/ui';
import Admin from './pages/Admin';
import Alerts from './pages/Alerts';
import AuditLog from './pages/AuditLog';
import Classes, { ClassDetail } from './pages/Classes';
import CommandHistory from './pages/CommandHistory';
import ComputerDetail from './pages/ComputerDetail';
import Dashboard from './pages/Dashboard';
import ExamDetail from './pages/ExamDetail';
import Exams from './pages/Exams';
import Login from './pages/Login';
import Overview from './pages/Overview';
import Schedules from './pages/Schedules';
import SessionReport from './pages/SessionReport';
import Sessions from './pages/Sessions';
import Settings from './pages/Settings';
import { isAdmin, useAuth } from './store/authStore';

export default function App() {
  const token = useAuth((s) => s.token);
  const user = useAuth((s) => s.user);

  // HashRouter: bản đóng gói chạy từ file:// nên không dùng BrowserRouter.
  return (
    <HashRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      {!token ? (
        <Login />
      ) : (
        <Routes>
          <Route element={<AppShell />}>
            <Route index element={<Navigate to="/overview" replace />} />
            <Route path="overview" element={<Overview />} />
            <Route path="monitor" element={<Dashboard />} />
            <Route path="computers/:id" element={<ComputerDetail />} />
            <Route path="alerts" element={<Alerts />} />
            <Route path="history" element={<CommandHistory />} />
            <Route path="exams" element={<Exams />} />
            <Route path="exams/:id" element={<ExamDetail />} />
            <Route path="sessions" element={<Sessions />} />
            <Route path="sessions/:id" element={<SessionReport />} />
            <Route path="schedules" element={<Schedules />} />
            <Route path="classes" element={<Classes />} />
            <Route path="classes/:id" element={<ClassDetail />} />
            <Route path="settings" element={<Settings />} />
            {isAdmin(user) && <Route path="audit" element={<AuditLog />} />}
            {isAdmin(user) && <Route path="admin" element={<Admin />} />}
            <Route path="*" element={<Navigate to="/overview" replace />} />
          </Route>
        </Routes>
      )}
      <ToastHost />
    </HashRouter>
  );
}
