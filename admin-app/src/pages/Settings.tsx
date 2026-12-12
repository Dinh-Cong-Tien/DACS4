import { CheckCircle2, Info, Monitor, Moon, Network, Palette, RefreshCw, Server, Sun, XCircle } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import axios from 'axios';
import { useConnectionView } from '../components/layout/Header';
import { Badge, Button, ConfirmDialog, IconTile, Page, PageHeader, Segmented, Toggle, cx, toast } from '../components/ui';
import { ROLE_LABEL } from '../components/layout/Sidebar';
import { fmtDateTime } from '../lib/format';
import { clientId, loadSettings, normalizeServerUrl, saveSettings, toWsUrl, type ThemePref } from '../lib/settings';
import { THEME_LABEL, useTheme } from '../lib/theme';
import { useAuth } from '../store/authStore';
import { useBroadcast } from '../store/broadcastStore';
import { useTerms } from '../store/termsStore';

function Section({ icon, title, desc, children }: { icon: ReactNode; title: string; desc: ReactNode; children: ReactNode }) {
  return (
    <section className="card grid gap-6 p-6 lg:grid-cols-[300px_1fr]">
      <div className="flex gap-3">
        <IconTile tone="accent" size="sm">
          {icon}
        </IconTile>
        <div>
          <h2 className="text-sm font-semibold">{title}</h2>
          <p className="mt-1 text-xs leading-relaxed text-muted">{desc}</p>
        </div>
      </div>
      <div className="max-w-2xl">{children}</div>
    </section>
  );
}

const THEME_OPTIONS: { key: ThemePref; icon: ReactNode; desc: string }[] = [
  { key: 'dark', icon: <Moon className="h-5 w-5" />, desc: 'Dịu mắt khi trình chiếu, phòng tối' },
  { key: 'light', icon: <Sun className="h-5 w-5" />, desc: 'Rõ nét dưới ánh sáng phòng máy' },
  { key: 'system', icon: <Monitor className="h-5 w-5" />, desc: 'Đổi theo chế độ màu của Windows' },
];

export default function Settings() {
  const [s, setS] = useState(loadSettings);
  const [url, setUrl] = useState(s.serverUrl);
  const [test, setTest] = useState<{ ok: boolean; text: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const [nics, setNics] = useState<{ name: string; address: string }[] | null>(null);
  const [version, setVersion] = useState('1.3.0');
  const [confirmServer, setConfirmServer] = useState<string | null>(null);
  const conn = useConnectionView();
  const theme = useTheme();
  const user = useAuth((x) => x.user);
  const expiresAt = useAuth((x) => x.expiresAt);
  const live = useBroadcast((x) => x.phase === 'live');
  const terms = useTerms();
  const bridge = window.labmaster;
  // Danh sách đã quét xong mà không có địa chỉ đã lưu (đổi card, mất IP...) → cảnh báo.
  const nicMissing = !!s.nicAddress && nics != null && !nics.some((n) => n.address === s.nicAddress);

  const loadNics = () => {
    bridge
      ?.listNetworkInterfaces()
      .then(setNics)
      .catch(() => setNics([]));
  };
  useEffect(() => {
    loadNics();
    bridge?.appVersion().then(setVersion).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const testConnection = async () => {
    setTesting(true);
    setTest(null);
    try {
      const base = normalizeServerUrl(url);
      const t0 = performance.now();
      const r = await axios.get(`${base}/api/v1/auth/me`, {
        timeout: 5000,
        headers: { Authorization: `Bearer ${useAuth.getState().token}` },
        validateStatus: () => true,
      });
      const ms = Math.round(performance.now() - t0);
      setTest(
        r.status < 500
          ? { ok: true, text: `Máy chủ phản hồi sau ${ms} ms (HTTP ${r.status}).` }
          : { ok: false, text: `Máy chủ lỗi HTTP ${r.status}.` },
      );
    } catch (e) {
      setTest({ ok: false, text: (e as Error).message.includes('Invalid URL') ? 'Địa chỉ không hợp lệ.' : 'Không kết nối được tới địa chỉ này.' });
    } finally {
      setTesting(false);
    }
  };

  // Đổi máy chủ = đăng xuất (phiên JWT thuộc máy chủ cũ) → hỏi lại trước khi lưu.
  const saveServer = () => {
    try {
      const n = normalizeServerUrl(url);
      if (n === s.serverUrl) {
        setUrl(n);
        return;
      }
      setConfirmServer(n);
    } catch {
      setTest({ ok: false, text: 'Địa chỉ không hợp lệ. Ví dụ: http://192.168.1.10:8080' });
    }
  };
  const applyServer = () => {
    if (!confirmServer) return;
    setS(saveSettings({ serverUrl: confirmServer }));
    setConfirmServer(null);
    toast('info', 'Đã lưu địa chỉ máy chủ', 'Đăng nhập lại để dùng máy chủ mới.');
    useAuth.getState().logout('manual');
  };

  let wsUrl = '';
  try {
    wsUrl = toWsUrl(normalizeServerUrl(url));
  } catch {
    wsUrl = '—';
  }

  return (
    <Page className="max-w-[1200px]">
      <PageHeader title="Cài đặt" subtitle="Lưu trên máy này" />

      <div className="space-y-4">
        <Section icon={<Palette className="h-4 w-4" />} title="Giao diện" desc="Chọn giao diện tối, sáng hoặc tự đổi theo Windows. Áp dụng ngay, không cần đăng nhập lại.">
          <div className="grid gap-3 sm:grid-cols-3" role="radiogroup" aria-label="Giao diện">
            {THEME_OPTIONS.map((o) => {
              const active = theme.pref === o.key;
              return (
                <button
                  key={o.key}
                  role="radio"
                  aria-checked={active}
                  onClick={() => theme.setPref(o.key)}
                  className={cx(
                    'relative flex flex-col items-start gap-3 rounded-xl border p-4 text-left transition',
                    active ? 'border-accent bg-accent/[0.06] ring-1 ring-accent' : 'border-line bg-surface2/60 hover:border-line-strong',
                  )}
                >
                  <span className={cx('grid h-10 w-10 place-items-center rounded-xl', active ? 'bg-accent text-accent-ink' : 'bg-surface3 text-muted')}>{o.icon}</span>
                  <span>
                    <span className="block text-sm font-semibold">{THEME_LABEL[o.key]}</span>
                    <span className="mt-0.5 block text-xs text-muted">{o.desc}</span>
                  </span>
                  {active && <CheckCircle2 className="absolute right-3 top-3 h-4 w-4 text-accent" />}
                </button>
              );
            })}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <span className="text-sm font-medium">Cỡ chữ</span>
            <Segmented
              label="Cỡ chữ"
              value={theme.fontScale}
              onChange={theme.setFontScale}
              items={[
                { key: 'sm', label: 'Nhỏ', title: 'Hiện được nhiều máy hơn trên màn hình' },
                { key: 'md', label: 'Vừa', title: 'Mặc định' },
                { key: 'lg', label: 'Lớn', title: 'Dễ đọc trên máy chiếu / màn hình xa' },
              ]}
            />
          </div>
          <div className="mt-4 flex items-center gap-3">
            <Toggle checked={theme.highContrast} onChange={theme.setHighContrast}>
              <span className="text-sm font-medium">Tương phản cao</span>
            </Toggle>
            <span className="text-xs text-muted">Chữ phụ và đường viền đậm hơn, dễ đọc trên máy chiếu</span>
          </div>
          <DesktopNotifyToggle />
        </Section>

        <Section icon={<Server className="h-4 w-4" />} title="Máy chủ trung tâm" desc="Địa chỉ HTTP của LabMaster Server. Kết nối realtime dùng cùng địa chỉ với đường dẫn /ws-lab.">
          <label className="label" htmlFor="srv">
            Địa chỉ máy chủ
          </label>
          <div className="flex gap-2">
            <input
              id="srv"
              className="input font-mono text-[13px]"
              value={url}
              spellCheck={false}
              placeholder="http://192.168.1.10:8080"
              onChange={(e) => {
                setUrl(e.target.value);
                setTest(null);
              }}
              onKeyDown={(e) => e.key === 'Enter' && url !== s.serverUrl && saveServer()}
            />
            <Button size="lg" onClick={testConnection} loading={testing} disabled={!url.trim()} className="h-10" title="Thử gọi máy chủ ở địa chỉ đang nhập (chưa lưu)">
              Kiểm tra
            </Button>
            <Button
              size="lg"
              variant="primary"
              onClick={saveServer}
              disabled={url === s.serverUrl || !url.trim()}
              className="h-10"
              title={url === s.serverUrl ? 'Địa chỉ chưa thay đổi' : 'Lưu địa chỉ mới (sẽ đăng xuất)'}
            >
              Lưu
            </Button>
          </div>
          <div className="mt-2 text-xs text-muted">
            WebSocket: <span className="font-mono text-ink/85">{wsUrl}</span>
            {url !== s.serverUrl && <span className="ml-2 text-warn">· Chưa lưu – bấm Lưu để áp dụng (sẽ đăng xuất)</span>}
          </div>
          {test && (
            <div className={cx('mt-2.5 flex items-center gap-1.5 text-xs font-medium', test.ok ? 'text-ok' : 'text-crit')}>
              {test.ok ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
              {test.text}
            </div>
          )}
          <div className="mt-4 flex items-center gap-2 text-xs text-muted">
            Trạng thái hiện tại:
            <Badge size="sm" tone={conn.tone} dot pulse={conn.tone !== 'ok'}>
              {conn.label}
            </Badge>
          </div>
        </Section>

        <Section
          icon={<Network className="h-4 w-4" />}
          title="Card mạng trình chiếu"
          desc={`Gói UDP Multicast sẽ đi ra từ card này. Máy có VirtualBox, Hyper-V hoặc VPN phải chọn đúng card LAN của phòng máy, nếu không ${terms.user} sẽ không nhận được hình.`}
        >
          {!bridge ? (
            <p className="rounded-xl border border-dashed border-line px-4 py-3 text-xs text-muted">Chỉ chọn được khi chạy trong ứng dụng desktop.</p>
          ) : (
            <>
              <div className="flex gap-2">
                <select className="input" value={s.nicAddress} disabled={live} onChange={(e) => setS(saveSettings({ nicAddress: e.target.value }))}>
                  <option value="" disabled>
                    — Chọn card mạng —
                  </option>
                  {(nics ?? []).map((n) => (
                    <option key={n.address} value={n.address}>
                      {n.name} — {n.address}
                    </option>
                  ))}
                  {nicMissing && <option value={s.nicAddress}>{s.nicAddress} (không tìm thấy)</option>}
                </select>
                <Button size="lg" className="h-10" icon={<RefreshCw className="h-4 w-4" />} onClick={loadNics}>
                  Quét lại
                </Button>
              </div>
              {!s.nicAddress && <p className="mt-2 text-xs text-warn">Chưa chọn card mạng – chưa thể trình chiếu.</p>}
              {nicMissing && (
                <p className="mt-2 text-xs text-warn">
                  Card mạng đã lưu (<span className="font-mono">{s.nicAddress}</span>) không còn trên máy này – hãy chọn lại card LAN của phòng máy.
                </p>
              )}
              {live && <p className="mt-2 text-xs text-warn">Đang trình chiếu – dừng trình chiếu để đổi card mạng.</p>}
              <p className="mt-3 text-xs text-muted">
                Nhóm Multicast <span className="font-mono text-ink/85">239.255.42.99:5005</span> · TTL 2 · JPEG 1920×1080, tối đa 20 fps, ≤ 12 Mbps (màn hình đứng yên gần như không tốn).
              </p>
            </>
          )}
        </Section>

        <Section icon={<Info className="h-4 w-4" />} title="Thông tin" desc="Gửi kèm khi báo lỗi cho bộ phận kỹ thuật.">
          <dl className="grid grid-cols-[160px_1fr] gap-y-2.5 rounded-xl border border-line bg-surface2/50 px-4 py-3 text-xs">
            <dt className="text-muted">Phiên bản</dt>
            <dd className="font-mono">{version}</dd>
            <dt className="text-muted">Mã phiên làm việc (clientId)</dt>
            <dd className="selectable break-all font-mono">{clientId}</dd>
            <dt className="text-muted">Tài khoản</dt>
            <dd>
              {user?.fullName} <span className="font-mono text-muted">@{user?.username}</span> · {user ? ROLE_LABEL[user.role] : '—'}
            </dd>
            <dt className="text-muted">Phiên đăng nhập hết hạn</dt>
            <dd className="num">{expiresAt ? fmtDateTime(new Date(expiresAt).toISOString()) : '—'}</dd>
          </dl>
        </Section>
      </div>

      <ConfirmDialog open={!!confirmServer} title="Đổi máy chủ trung tâm?" confirmText="Lưu và đăng xuất" onCancel={() => setConfirmServer(null)} onConfirm={applyServer}>
        Ứng dụng sẽ chuyển sang <b className="font-mono">{confirmServer}</b> và <b>đăng xuất</b> ngay; bạn cần đăng nhập lại bằng tài khoản trên máy chủ mới.
        {live && ' Phiên trình chiếu đang phát cũng sẽ dừng.'}
      </ConfirmDialog>
    </Page>
  );
}

/** FT-07: thông báo Windows khi cửa sổ app đang thu nhỏ hoặc bị che. */
function DesktopNotifyToggle() {
  const [on, setOn] = useState(() => loadSettings().desktopNotify);
  return (
    <div className="mt-4 flex items-center gap-3">
      <Toggle
        checked={on}
        onChange={(v) => {
          setOn(v);
          saveSettings({ desktopNotify: v });
          if (v && typeof Notification !== 'undefined' && Notification.permission === 'default') void Notification.requestPermission();
        }}
      >
        <span className="text-sm font-medium">Thông báo Windows khi app đang thu nhỏ</span>
      </Toggle>
      <span className="text-xs text-muted">Vi phạm, giơ tay, cảnh báo tài nguyên</span>
    </div>
  );
}
