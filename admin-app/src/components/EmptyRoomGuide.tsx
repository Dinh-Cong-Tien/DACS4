// Phòng chưa có máy (v1.3, docs/06 Mục 3): hướng dẫn kết nối Agent thật – Agent tự dò tìm máy chủ trong LAN.
import { Check, Copy, MonitorSmartphone, Radar, ShieldCheck, Terminal } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { loadSettings } from '../lib/settings';
import { useComputers } from '../store/computerStore';
import { useTerms } from '../store/termsStore';
import { Badge, IconTile, cx, toast } from './ui';

function CopyCode({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="group mt-2 flex items-center gap-2 rounded-lg border border-line bg-bg/60 py-1.5 pl-3 pr-1.5">
      <code className="selectable min-w-0 flex-1 overflow-x-auto whitespace-pre font-mono text-[11.5px] leading-5 text-ink">{text}</code>
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard
            ?.writeText(text)
            .then(() => {
              setDone(true);
              setTimeout(() => setDone(false), 1500);
            })
            .catch(() => toast('error', 'Không sao chép được', 'Hãy bôi đen dòng lệnh rồi nhấn Ctrl+C.'));
        }}
        className={cx('grid h-7 w-7 shrink-0 place-items-center rounded-md transition', done ? 'text-ok' : 'text-muted hover:bg-surface3 hover:text-ink')}
        title={done ? 'Đã sao chép' : 'Sao chép'}
        aria-label={done ? 'Đã sao chép' : `Sao chép lệnh: ${text}`}
      >
        {done ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      </button>
    </div>
  );
}

function Step({ n, icon, title, children }: { n: number; icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <li className="relative flex gap-4 rounded-xl border border-line bg-surface2/50 p-4">
      <div className="flex flex-col items-center gap-2">
        <IconTile tone="accent" size="sm">
          {icon}
        </IconTile>
        <span className="num text-2xs font-semibold text-muted">{n}</span>
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold">{title}</div>
        <div className="mt-1 text-xs leading-relaxed text-muted">{children}</div>
      </div>
    </li>
  );
}

export function EmptyRoomGuide({ roomName }: { roomName?: string }) {
  const t = useTerms();
  const roomId = useComputers((s) => s.roomId);
  let host = '';
  try {
    host = new URL(loadSettings().serverUrl).hostname;
  } catch {
    /* địa chỉ lỗi: không gợi ý --server */
  }
  const local = !host || host === 'localhost' || host === '127.0.0.1';
  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-start gap-4 border-b border-line px-5 py-4">
        <span className="relative grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-line bg-surface2 text-accent shadow-card">
          <MonitorSmartphone className="h-6 w-6" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold">{roomName ? `${roomName} chưa có máy trạm nào` : 'Phòng chưa có máy trạm nào'}</h2>
            <Badge tone="muted" size="sm">
              Mã phòng <span className="num ml-1 text-ink">{roomId ?? '—'}</span>
            </Badge>
          </div>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            Chạy LabAgent trên máy {t.user} – máy sẽ tự xuất hiện ở đây trong vài giây, không cần nhập địa chỉ máy chủ.
          </p>
        </div>
      </div>
      <ol className="grid gap-3 p-5 min-[1560px]:grid-cols-3">
        <Step n={1} icon={<Terminal className="h-4 w-4" />} title={`Chạy Agent trên máy ${t.user}`}>
          Chép thư mục dự án (hoặc bản đóng gói <span className="font-mono text-ink/85">release\Agent</span>) sang máy {t.user} rồi chạy:
          <CopyCode text={roomId != null ? `scripts\\run_agent.bat --room ${roomId}` : 'scripts\\run_agent.bat'} />
          <span className="mt-1.5 block">
            Cài cố định (tự chạy khi đăng nhập Windows): <span className="font-mono text-ink/85">release\Agent\install_agent.bat</span>
          </span>
        </Step>
        <Step n={2} icon={<Radar className="h-4 w-4" />} title="Agent tự dò tìm máy chủ">
          Agent phát gói dò tìm UDP <span className="num text-ink/85">8889</span> trong mạng LAN và chỉ nhận máy chủ ký đúng mã bí mật, rồi kết nối TCP{' '}
          <span className="num text-ink/85">8888</span>. Khác mạng con (không nhận broadcast) thì chỉ định thẳng:
          <CopyCode text={`scripts\\run_agent.bat --server ${local ? '<IP máy chủ>' : host}`} />
        </Step>
        <Step n={3} icon={<ShieldCheck className="h-4 w-4" />} title="Mở tường lửa máy chủ">
          Trên máy chạy Server, chạy một lần với quyền Administrator để mở TCP <span className="num text-ink/85">8888</span>, HTTP{' '}
          <span className="num text-ink/85">8080</span> và UDP <span className="num text-ink/85">8889</span>:
          <CopyCode text="scripts\setup_server_firewall.bat" />
          <span className="mt-1.5 block">Muốn bật máy từ xa (Wake-on-LAN): bật WoL trong BIOS/UEFI và card mạng của máy trạm.</span>
        </Step>
      </ol>
    </div>
  );
}
