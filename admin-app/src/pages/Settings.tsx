import { CheckCircle2, Info, Monitor, Moon, Network, Palette, RefreshCw, Sun } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Button, IconTile, Page, PageHeader, Segmented, Toggle, cx } from '../components/ui';
import { ROLE_LABEL } from '../components/layout/Sidebar';
import { fmtDateTime } from '../lib/format';
import { clientId, loadSettings, saveSettings, type ThemePref } from '../lib/settings';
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
  const [nics, setNics] = useState<{ name: string; address: string }[] | null>(null);
  const [version, setVersion] = useState('1.3.0');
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
            <dt className="text-muted">Máy chủ</dt>
            <dd className="selectable break-all font-mono" title="Do phòng IT cấu hình khi cài đặt (LABMASTER_SERVER_URL)">{s.serverUrl}</dd>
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
