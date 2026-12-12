import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import AppShell from './components/AppShell';
import { ToastHost } from './components/ui';
import { TooltipHost } from './components/TooltipHost';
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
import QuestionBank from './pages/QuestionBank';
import Schedules from './pages/Schedules';
import SessionReport from './pages/SessionReport';
import Sessions from './pages/Sessions';
import Settings from './pages/Settings';
import Training from './pages/Training';
import WorkspaceDetail from './pages/WorkspaceDetail';
import Workspaces from './pages/Workspaces';
import { isAdmin, useAuth } from './store/authStore';
import { trainingPath, type TrainingTab } from './lib/training';
import type { ReactElement } from 'react';
import { startPage } from './lib/settings';
import { navFor } from './components/layout/nav';

export default function App() {
  const token = useAuth((s) => s.token);
  const user = useAuth((s) => s.user);
  const admin = isAdmin(user);
  // ADMIN không điều hành giảng dạy: trang danh sách theo phòng → "Giám sát đào tạo" (chi tiết vẫn xem được, chỉ đọc).
  const list = (el: ReactElement, tab: TrainingTab) => (admin ? <Navigate to={trainingPath(tab)} replace /> : el);

  // HashRouter: bản đóng gói chạy từ file:// nên không dùng BrowserRouter.
  return (
    <HashRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      {!token ? (
        <Login />
      ) : (
        <Routes>
          <Route element={<AppShell />}>
            <Route index element={<Navigate to={startPage(admin, navFor(admin).map((n) => n.to))} replace />} />
            <Route path="overview" element={<Overview />} />
            <Route path="monitor" element={<Dashboard />} />
            <Route path="computers/:id" element={<ComputerDetail />} />
            <Route path="alerts" element={<Alerts />} />
            <Route path="history" element={<CommandHistory />} />
            <Route path="exams" element={list(<Exams />, 'exams')} />
            <Route path="exams/:id" element={<ExamDetail />} />
            <Route path="question-bank" element={<QuestionBank />} />
            <Route path="workspaces" element={list(<Workspaces />, 'workspaces')} />
            <Route path="workspaces/:id" element={<WorkspaceDetail />} />
            <Route path="sessions" element={list(<Sessions />, 'sessions')} />
            <Route path="sessions/:id" element={<SessionReport />} />
            <Route path="schedules" element={<Schedules />} />
            <Route path="classes" element={list(<Classes />, 'classes')} />
            <Route path="classes/:id" element={<ClassDetail />} />
            <Route path="settings" element={<Settings />} />
            {admin && <Route path="audit" element={<AuditLog />} />}
            {admin && <Route path="admin" element={<Admin />} />}
            {admin && <Route path="training" element={<Training />} />}
            <Route path="*" element={<Navigate to="/overview" replace />} />
          </Route>
        </Routes>
      )}
      <ToastHost />
      <TooltipHost />
    </HashRouter>
  );
}
