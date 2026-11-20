import { Lock, MessageSquareText, Power, RotateCcw, Unlock } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { api } from '../api/endpoints';
import { errorMessage } from '../api/http';
import { LOCK_DURATIONS, MESSAGE_DURATIONS, MESSAGE_MAX, POWER_DELAYS, type CommandType, type Computer } from '../api/types';
import { fmtClock, fmtDelay, nameLookup, summarize, summarizeMessage, summarizeWake } from '../lib/commandSummary';
import { useAuth } from '../store/authStore';
import { useTerms } from '../store/termsStore';
import { statusDot } from './StatusPill';
import { trackMessage, type MessageLevel } from '../store/messageReceiptStore';
import { startWakeWatch } from '../store/wakeTrackerStore';
import { Button, Modal, Segmented, cx, toast, type Tone } from './ui';

const TITLE: Record<CommandType, string> = {
  LOCK_SCREEN: 'Khóa màn hình',
  UNLOCK_SCREEN: 'Mở khóa màn hình',
  REBOOT: 'Khởi động lại máy',
  SHUTDOWN: 'Tắt máy',
};
const ICON: Record<CommandType, ReactNode> = {
  LOCK_SCREEN: <Lock />,
  UNLOCK_SCREEN: <Unlock />,
  REBOOT: <RotateCcw />,
  SHUTDOWN: <Power />,
};
const TONE: Record<CommandType, Tone> = { LOCK_SCREEN: 'warn', UNLOCK_SCREEN: 'ok', REBOOT: 'crit', SHUTDOWN: 'crit' };

/**
 * Wake-on-LAN (v1.3): không cần hộp xác nhận (vô hại) – gửi cho các máy OFFLINE trong `targets`
 * (Server tự bỏ qua máy đang bật → `skippedOnline`) và báo toast tóm tắt. Trả về true nếu gọi thành công.
 */
export async function wakeComputers(targets: Computer[]): Promise<boolean> {
  if (!targets.length) return false;
  try {
    const r = await api.wakeOnLan(targets.map((t) => t.id));
    const s = summarizeWake(r, nameLookup(targets));
    toast(s.tone, s.title, s.body);
    // v1.7: UDP không có xác nhận → theo dõi máy nào thật sự trực tuyến lại trong 4 phút
    if (r.dispatched.length) {
      const names = nameLookup(targets);
      startWakeWatch(Object.fromEntries(r.dispatched.map((id) => [id, names([id])])));
    }
    return true;
  } catch (e) {
    toast('error', 'Không gửi được lệnh bật máy (Wake-on-LAN)', errorMessage(e));
    return false;
  }
}

/** Danh sách máy nhận lệnh: tối đa 12 chip tên máy + "và N máy khác". */
function Recipients({ targets, note }: { targets: Computer[]; note?: ReactNode }) {
  const online = targets.filter((t) => t.status !== 'OFFLINE').length;
  return (
    <div className="rounded-xl border border-line bg-surface2/60 p-3">
      <div className="mb-2 flex items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-ink">
          Người nhận · <span className="num">{targets.length}</span> máy
        </span>
        <span className="text-muted" title="Máy đang kết nối gồm máy trực tuyến, đang khóa và đang thi">
          <span className={cx('num', online ? 'text-ok' : 'text-muted')}>{online}</span> đang kết nối
          {targets.length - online > 0 && (
            <>
              {' '}
              · <span className="num">{targets.length - online}</span> ngoại tuyến
            </>
          )}
        </span>
      </div>
      <div className="flex max-h-[76px] flex-wrap gap-1.5 overflow-hidden">
        {targets.slice(0, 12).map((t) => (
          <span key={t.id} className="inline-flex h-6 items-center gap-1.5 rounded-lg border border-line bg-surface px-2 font-mono text-2xs text-ink/90">
            <span className={cx('h-1.5 w-1.5 rounded-full', statusDot(t.status))} />
            {t.computerName}
          </span>
        ))}
        {targets.length > 12 && <span className="inline-flex h-6 items-center px-1 text-2xs text-muted">và {targets.length - 12} máy khác</span>}
      </div>
      {note && <div className="mt-2.5 border-t border-line pt-2.5 text-xs leading-relaxed text-muted">{note}</div>}
    </div>
  );
}

/** Hộp xác nhận gửi lệnh tới 1 hoặc nhiều máy (docs/03 Mục 2.3). */
export function CommandDialog({
  command,
  targets,
  onClose,
  onDone,
}: {
  command: CommandType | null;
  targets: Computer[];
  onClose: () => void;
  onDone?: () => void;
}) {
  const tm = useTerms();
  const [message, setMessage] = useState('Vui lòng tạm dừng sử dụng máy');
  const [busy, setBusy] = useState(false);
  // v1.7: khóa có thời hạn (0 = khóa tới khi mở tay) / đếm ngược trước khi tắt, khởi động lại
  const [lockMinutes, setLockMinutes] = useState(0);
  const [delay, setDelay] = useState<number>(60);
  useEffect(() => {
    if (command) setBusy(false);
  }, [command]);
  if (!command) return null;

  const offline = targets.filter((t) => t.status === 'OFFLINE');
  const inExam = targets.filter((t) => t.status === 'IN_EXAM');
  const power = command === 'REBOOT' || command === 'SHUTDOWN';

  const run = async () => {
    setBusy(true);
    try {
      const r = await api.command(
        targets.map((t) => t.id),
        command,
        command === 'LOCK_SCREEN' ? message.trim().slice(0, 200) : undefined,
        command === 'LOCK_SCREEN' && lockMinutes > 0 ? { durationMinutes: lockMinutes } : power ? { delaySeconds: delay } : undefined,
      );
      const base = summarize(r, nameLookup(targets));
      if (power && r.dispatched.length) {
        // v1.7: còn thời gian đếm ngược → cho hủy ngay trên thông báo
        const ids = r.dispatched;
        toast('success', TITLE[command], `${base} · ${command === 'REBOOT' ? 'khởi động lại' : 'tắt'} lúc ${fmtClock(r.executeAt)}`, {
          ms: Math.min(Math.max(delay, 8), 60) * 1000,
          action: {
            label: 'Hủy lệnh',
            onClick: () =>
              void api
                .cancelPower(ids)
                .then((c) => toast('success', 'Đã hủy lệnh', `${c.dispatched.length} máy đã hủy ${command === 'REBOOT' ? 'khởi động lại' : 'tắt máy'}`))
                .catch((e) => toast('error', 'Không hủy được lệnh', errorMessage(e))),
          },
        });
      } else {
        toast('success', TITLE[command], r.autoUnlockAt ? `${base} · tự mở khóa lúc ${fmtClock(r.autoUnlockAt)}` : base);
      }
      onDone?.();
      onClose();
    } catch (e) {
      toast('error', `${TITLE[command]} thất bại`, errorMessage(e));
      setBusy(false);
    }
  };

  const note =
    offline.length > 0 || inExam.length > 0 ? (
      <div className="space-y-1">
        {offline.length > 0 && (
          <div>
            <b className="text-ink">{offline.length}</b> máy đang ngoại tuyến
            {command === 'LOCK_SCREEN' || command === 'UNLOCK_SCREEN' ? ' – lệnh được ghi nhớ và áp dụng khi máy kết nối lại.' : ' – sẽ bị bỏ qua.'}
          </div>
        )}
        {inExam.length > 0 && (
          <div>
            <b className="text-ink">{inExam.length}</b> máy đang thi – {power ? 'sẽ bị bỏ qua.' : `không gửi ngay, áp dụng sau khi ${tm.exam} kết thúc.`}
          </div>
        )}
      </div>
    ) : undefined;

  return (
    <Modal
      open
      onClose={onClose}
      icon={ICON[command]}
      tone={TONE[command]}
      title={targets.length === 1 ? `${TITLE[command]} ${targets[0].computerName}` : `${TITLE[command]} – ${targets.length} máy`}
      subtitle={
        command === 'LOCK_SCREEN'
          ? `Màn hình ${tm.user} bị che và khóa bàn phím, chuột.`
          : command === 'UNLOCK_SCREEN'
            ? `${tm.User} sẽ dùng lại được bàn phím và chuột ngay lập tức.`
            : `${tm.User} thấy đồng hồ đếm ngược để lưu bài; quản trị viên có thể hủy trong lúc đếm ngược.`
      }
      width="max-w-lg"
      dismissable={!busy}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Hủy
          </Button>
          <Button variant={power ? 'danger' : 'primary'} loading={busy} onClick={run} icon={ICON[command] && <span className="[&>svg]:h-4 [&>svg]:w-4">{ICON[command]}</span>}>
            {TITLE[command]}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {command === 'LOCK_SCREEN' && (
          <div>
            <label className="label" htmlFor="lock-msg">
              Lời nhắn hiển thị trên màn hình khóa
            </label>
            <input
              id="lock-msg"
              className="input"
              maxLength={200}
              value={message}
              autoFocus
              onChange={(e) => setMessage(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && !busy && void run()}
            />
            <div className="mt-1.5 flex justify-between text-2xs text-muted">
              <span>Để trống sẽ dùng thông báo mặc định.</span>
              <span className="num">{message.length}/200</span>
            </div>
            <label className="label mt-3" htmlFor="lock-dur">
              Thời hạn khóa
            </label>
            <select id="lock-dur" className="input" value={lockMinutes} onChange={(e) => setLockMinutes(Number(e.target.value))}>
              <option value={0}>Khóa đến khi mở khóa thủ công</option>
              {LOCK_DURATIONS.map((m) => (
                <option key={m} value={m}>
                  Tự mở khóa sau {m} phút
                </option>
              ))}
            </select>
            {lockMinutes > 0 && (
              <div className="mt-1.5 text-2xs text-muted">
                Màn hình khóa hiện đồng hồ đếm ngược; máy chủ tự mở khóa lúc{' '}
                <b className="num text-ink">{fmtClock(new Date(Date.now() + lockMinutes * 60_000).toISOString())}</b>. Mở khóa thủ công trước hạn vẫn được.
              </div>
            )}
          </div>
        )}
        {power && (
          <div>
            <label className="label" htmlFor="power-delay">
              Đếm ngược trước khi {command === 'REBOOT' ? 'khởi động lại' : 'tắt máy'}
            </label>
            <select id="power-delay" className="input" value={delay} onChange={(e) => setDelay(Number(e.target.value))}>
              {POWER_DELAYS.map((d) => (
                <option key={d} value={d}>
                  {d === 5 ? 'Gần như ngay (5 giây)' : fmtDelay(d)}
                </option>
              ))}
            </select>
          </div>
        )}
        {power && (
          <div className="rounded-xl border border-crit/30 bg-crit/[0.07] px-3.5 py-2.5 text-sm text-ink/90">
            Bài làm chưa lưu trên máy {tm.user} sẽ bị mất. Hãy nhắc {tm.user} lưu bài trước.
          </div>
        )}
        <Recipients targets={targets} note={note} />
      </div>
    </Modal>
  );
}

export const MESSAGE_TEMPLATES = [
  'Còn 5 phút nữa hết giờ làm bài.',
  'Vui lòng lưu bài và chuẩn bị tắt máy.',
  'Vui lòng tập trung theo hướng dẫn.',
  'Không sử dụng điện thoại trong thời gian này.',
];

/** Gửi tin nhắn hiện trên màn hình sinh viên (SEND_MESSAGE, docs/03 Mục 2.3 – mọi vai trò). */
export function MessageDialog({
  targets,
  onClose,
  onDone,
}: {
  /** null = đóng. */
  targets: Computer[] | null;
  onClose: () => void;
  onDone?: () => void;
}) {
  const tm = useTerms();
  const me = useAuth((s) => s.user);
  const [text, setText] = useState('');
  const [duration, setDuration] = useState<number>(15);
  const [level, setLevel] = useState<MessageLevel>('INFO');
  const [busy, setBusy] = useState(false);
  const open = !!targets;
  useEffect(() => {
    if (open) {
      setBusy(false);
      setText('');
      setLevel('INFO');
    }
  }, [open]);
  if (!targets) return null;

  const trimmed = text.trim();
  const valid = trimmed.length >= 1 && trimmed.length <= MESSAGE_MAX;
  const offline = targets.filter((t) => t.status === 'OFFLINE').length;
  const inExam = targets.filter((t) => t.status === 'IN_EXAM').length;

  const send = async () => {
    if (!valid || busy) return;
    setBusy(true);
    try {
      const r = await api.sendMessage(
        targets.map((t) => t.id),
        trimmed,
        duration,
        level,
      );
      // v1.7: theo dõi "Đã hiểu" của các máy đã nhận
      if (r.messageId && r.dispatched.length) {
        const names = nameLookup(targets);
        trackMessage(r.messageId, trimmed, level, Object.fromEntries(r.dispatched.map((id) => [id, names([id])])));
      }
      toast(
        r.dispatched.length ? 'success' : 'info',
        r.dispatched.length ? 'Đã gửi tin nhắn' : 'Không có máy nào nhận tin nhắn',
        summarizeMessage(r, nameLookup(targets)),
      );
      onDone?.();
      onClose();
    } catch (e) {
      toast('error', 'Gửi tin nhắn thất bại', errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      icon={<MessageSquareText />}
      tone="info"
      title={targets.length === 1 ? `Gửi tin nhắn tới ${targets[0].computerName}` : `Gửi tin nhắn – ${targets.length} máy`}
      subtitle={`Tin nhắn hiện nổi trên màn hình ${tm.user} rồi tự ẩn, kể cả máy đang thi.`}
      width="max-w-xl"
      dismissable={!busy}
      footer={
        <>
          <span className="mr-auto text-xs text-muted">
            <span className="kbd">Ctrl</span> + <span className="kbd">Enter</span> để gửi
          </span>
          <Button onClick={onClose} disabled={busy}>
            Hủy
          </Button>
          <Button
            variant="primary"
            loading={busy}
            disabled={!valid}
            title={valid ? 'Gửi tin nhắn (Ctrl + Enter)' : 'Nhập nội dung tin nhắn trước khi gửi'}
            onClick={send}
            icon={<MessageSquareText className="h-4 w-4" />}
          >
            Gửi tin nhắn
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Recipients
          targets={targets}
          note={
            offline || inExam ? (
              <>
                {offline > 0 && (
                  <div>
                    <b className="text-ink">{offline}</b> máy ngoại tuyến sẽ không nhận được (tin nhắn không được lưu để gửi sau).
                  </div>
                )}
                {inExam > 0 && (
                  <div>
                    <b className="text-ink">{inExam}</b> máy đang thi vẫn nhận tin nhắn (dùng để nhắc giờ làm bài).
                  </div>
                )}
              </>
            ) : undefined
          }
        />

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label className="label mb-0" htmlFor="msg-text">
              Nội dung
            </label>
            <span className={cx('num text-2xs', text.length > MESSAGE_MAX ? 'text-crit' : 'text-muted')}>
              {text.length}/{MESSAGE_MAX}
            </span>
          </div>
          <textarea
            id="msg-text"
            className="input min-h-[104px] resize-y"
            maxLength={MESSAGE_MAX}
            rows={4}
            autoFocus
            placeholder={`Nhập nội dung cần nhắc ${tm.user}...`}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                void send();
              }
            }}
          />
          <div className="mt-2 flex flex-wrap gap-1.5">
            {MESSAGE_TEMPLATES.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setText(t)}
                className={cx(
                  'rounded-lg border px-2.5 py-1 text-xs transition',
                  text === t ? 'border-accent/50 bg-accent/10 text-accent' : 'border-line bg-surface2 text-muted hover:border-line-strong hover:text-ink',
                )}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="label">Mức độ</div>
          <Segmented
            label="Mức độ tin nhắn"
            value={level}
            onChange={setLevel}
            items={[
              { key: 'INFO', label: 'Thông báo', title: 'Tự ẩn sau thời gian hiển thị' },
              { key: 'WARNING', label: 'Nhắc nhở', tone: 'warn', title: 'Màu vàng, tự ẩn sau thời gian hiển thị' },
              { key: 'URGENT', label: 'Khẩn', tone: 'crit', title: `Màu đỏ, ở lại trên màn hình tới khi ${tm.user} bấm “Đã hiểu”` },
            ]}
          />
          <div className="mt-1.5 text-2xs text-muted">{tm.User} bấm “Đã hiểu” → bạn thấy ngay ai đã xem (bảng góc dưới trái).</div>
        </div>

        <div className="grid grid-cols-[1fr_auto] items-end gap-4">
          <div>
            <label className="label" htmlFor="msg-dur">
              Thời gian hiển thị
            </label>
            <select id="msg-dur" className="input" value={duration} disabled={level === 'URGENT'} onChange={(e) => setDuration(Number(e.target.value))}>
              {MESSAGE_DURATIONS.map((d) => (
                <option key={d} value={d}>
                  {d} giây
                </option>
              ))}
            </select>
          </div>
          <div className="pb-2.5 text-xs text-muted">
            Người gửi: <span className="font-semibold text-ink">{me?.fullName ?? '—'}</span>
          </div>
        </div>

        {/* Xem trước – mô phỏng hộp thông báo trên máy sinh viên */}
        <div className="rounded-xl border border-dashed border-line-strong p-3">
          <div className="eyebrow mb-2">Xem trước trên máy {tm.user}</div>
          <div
            className={cx(
              'rounded-xl border px-4 py-3',
              level === 'URGENT' ? 'border-crit/40 bg-crit/[0.08]' : level === 'WARNING' ? 'border-warn/40 bg-warn/[0.08]' : 'border-info/30 bg-info/[0.08]',
            )}
          >
            <div className={cx('flex items-center gap-2 text-xs font-semibold', level === 'URGENT' ? 'text-crit' : level === 'WARNING' ? 'text-warn' : 'text-info')}>
              <MessageSquareText className="h-3.5 w-3.5" />
              {level === 'URGENT' ? 'Thông báo khẩn' : level === 'WARNING' ? 'Nhắc nhở' : 'Thông báo'} từ {me?.fullName ?? tm.manager}
              <span className="num ml-auto font-normal text-muted">{level === 'URGENT' ? 'tới khi bấm Đã hiểu' : `${duration} giây`}</span>
            </div>
            <div className={cx('mt-1.5 whitespace-pre-wrap break-words text-sm', trimmed ? 'text-ink' : 'italic text-muted')}>
              {trimmed || 'Nội dung tin nhắn sẽ hiện ở đây.'}
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}
