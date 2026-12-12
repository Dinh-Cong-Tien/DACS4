import { AlertCircle, Eye, EyeOff, KeyRound, LogIn, Moon, Server, Sun, User } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../api/endpoints';
import { apiError, configureHttp } from '../api/http';
import { LogoMark } from '../components/Logo';
import { Button, Callout, IconButton } from '../components/ui';
import { loadSettings, normalizeServerUrl, saveSettings } from '../lib/settings';
import { useTheme } from '../lib/theme';
import { useAuth } from '../store/authStore';
import { useTerms } from '../store/termsStore';

export default function Login() {
  const t = useTerms();
  const reason = useAuth((s) => s.logoutReason);
  const theme = useTheme();
  const [settings, setSettings] = useState(loadSettings);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [caps, setCaps] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editServer, setEditServer] = useState(false);
  const [serverDraft, setServerDraft] = useState(settings.serverUrl);
  const [version, setVersion] = useState('1.3.0');
  const userRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    userRef.current?.focus();
    window.labmaster?.appVersion().then(setVersion).catch(() => {});
  }, []);

  const notice =
    reason === 'expired'
      ? 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'
      : reason === 'unauthorized'
        ? 'Máy chủ từ chối phiên làm việc hiện tại. Vui lòng đăng nhập lại.'
        : null;

  /** Trả về false nếu địa chỉ không hợp lệ (đã hiện lỗi). */
  function applyServer(): boolean {
    try {
      const url = normalizeServerUrl(serverDraft);
      setSettings(saveSettings({ serverUrl: url }));
      setServerDraft(url);
      setEditServer(false);
      return true;
    } catch {
      setError('Địa chỉ máy chủ không hợp lệ. Ví dụ: http://192.168.1.10:8080');
      return false;
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    // Địa chỉ mới sai → dừng, không âm thầm đăng nhập vào máy chủ cũ.
    if (editServer && !applyServer()) return;
    if (!username.trim() || !password) {
      setError(!username.trim() && !password ? 'Vui lòng nhập tên đăng nhập và mật khẩu.' : !username.trim() ? 'Vui lòng nhập tên đăng nhập.' : 'Vui lòng nhập mật khẩu.');
      (username.trim() ? document.getElementById('p') : userRef.current)?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    configureHttp();
    try {
      const r = await api.login(username.trim(), password);
      // Trang đầu tiên sau khi đăng nhập: Tổng quan.
      window.location.hash = '#/overview';
      useAuth.getState().setSession(r.accessToken, r.user, r.expiresInSeconds, r.mustChangePassword === true);
    } catch (err) {
      const a = apiError(err);
      setError(
        a.status === 401
          ? 'Sai tên đăng nhập hoặc mật khẩu.'
          : a.status === 0
            ? a.error === 'TIMEOUT'
              ? `Máy chủ ${loadSettings().serverUrl} không phản hồi. Kiểm tra máy chủ đã chạy và mạng LAN, rồi thử lại.`
              : `Không kết nối được tới máy chủ ${loadSettings().serverUrl}. Kiểm tra máy chủ đã chạy chưa, hoặc bấm "Thay đổi" bên dưới để sửa địa chỉ.`
            : a.status >= 500
              ? `Máy chủ gặp lỗi (HTTP ${a.status}). Thử lại sau ít phút.`
              : a.message,
      );
      setPassword('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="relative flex h-full flex-col overflow-y-auto">
      <div className="absolute right-5 top-5 z-10">
        <IconButton
          onClick={() => theme.setPref(theme.resolved === 'light' ? 'dark' : 'light')}
          title={theme.resolved === 'light' ? 'Chuyển giao diện tối' : 'Chuyển giao diện sáng'}
          aria-label={theme.resolved === 'light' ? 'Chuyển giao diện tối' : 'Chuyển giao diện sáng'}
        >
          {theme.resolved === 'light' ? <Moon className="h-[19px] w-[19px]" /> : <Sun className="h-[19px] w-[19px]" />}
        </IconButton>
      </div>

      <div className="relative flex flex-1 items-center justify-center px-4 py-10">
        <div className="w-full max-w-[380px] animate-fadeIn">
          <div className="mb-6 flex items-center justify-center gap-2.5">
            <LogoMark size={32} />
            <div className="text-left leading-tight">
              <div className="text-[15px] font-semibold tracking-tight">Hybrid LabMaster</div>
              <div className="text-xs text-muted">Quản lý, giám sát và coi thi phòng máy</div>
            </div>
          </div>

          <div className="card overflow-hidden shadow-raised">
            <form onSubmit={submit} className="p-6" noValidate>
              <h1 className="text-lg font-semibold">Đăng nhập</h1>
              <p className="mt-1 text-sm text-muted">Dành cho {t.manager} và quản trị viên phòng máy.</p>

              {notice && !error && (
                <Callout tone="warn" icon={<AlertCircle />} className="mt-5">
                  {notice}
                </Callout>
              )}
              {error && (
                <Callout tone="crit" icon={<AlertCircle />} className="mt-5">
                  {error}
                </Callout>
              )}

              <label className="label mt-5" htmlFor="u">
                Tên đăng nhập
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
                <input
                  id="u"
                  ref={userRef}
                  className="input pl-9"
                  autoComplete="username"
                  placeholder="vd. teacher"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                />
              </div>

              <label className="label mt-4" htmlFor="p">
                Mật khẩu
              </label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
                <input
                  id="p"
                  type={showPw ? 'text' : 'password'}
                  className="input px-9"
                  autoComplete="current-password"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyUp={(e) => setCaps(e.getModifierState('CapsLock'))}
                  onKeyDown={(e) => setCaps(e.getModifierState('CapsLock'))}
                  onBlur={() => setCaps(false)}
                />
                <button
                  type="button"
                  onClick={() => setShowPw((v) => !v)}
                  aria-pressed={showPw}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-muted transition hover:text-ink"
                  aria-label={showPw ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  title={showPw ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                >
                  {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {caps && (
                <p className="mt-1.5 flex items-center gap-1.5 text-xs text-warn" role="status">
                  <AlertCircle className="h-3.5 w-3.5" /> Caps Lock đang bật
                </p>
              )}

              <Button type="submit" variant="primary" size="lg" block className="mt-5" loading={busy} icon={<LogIn className="h-4 w-4" />}>
                Đăng nhập
              </Button>
            </form>

            <div className="border-t border-line bg-surface2/60 px-6 py-3 text-xs">
              <div className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2 font-medium text-muted">
                  <Server className="h-3.5 w-3.5" /> Máy chủ
                </span>
                {!editServer && (
                  <button type="button" className="link text-xs" onClick={() => setEditServer(true)}>
                    Thay đổi
                  </button>
                )}
              </div>
              {editServer ? (
                <div className="mt-2 flex gap-2">
                  <input
                    className="field h-8 font-mono text-xs"
                    value={serverDraft}
                    onChange={(e) => setServerDraft(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), applyServer())}
                    aria-label="Địa chỉ máy chủ"
                    placeholder="http://192.168.1.10:8080"
                    spellCheck={false}
                    autoFocus
                  />
                  <Button size="sm" type="button" onClick={applyServer}>
                    Lưu
                  </Button>
                  <Button
                    size="sm"
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      setServerDraft(settings.serverUrl);
                      setEditServer(false);
                      setError(null);
                    }}
                  >
                    Hủy
                  </Button>
                </div>
              ) : (
                <div className="mt-1 font-mono text-[12.5px] text-ink">{settings.serverUrl}</div>
              )}
            </div>
          </div>
        </div>
      </div>
      <div className="relative flex justify-between gap-4 px-6 py-4 text-2xs text-muted/80">
        <span>Đồ án cơ sở 4 · Trường Đại học Công nghệ Thông tin và Truyền thông Việt – Hàn (VKU)</span>
        <span className="num">Phiên bản {version}</span>
      </div>
    </div>
  );
}
