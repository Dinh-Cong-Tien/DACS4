// Kiểm soát ứng dụng (v1.6 F5, docs/06 Mục 3.4): nút trên header trang Giám sát, hộp thoại chính sách (form dùng chung
// với lịch hẹn giờ FOCUS_ON), ngăn "Ứng dụng bị chặn" cập nhật trực tiếp từ /topic/app-blocks.
import { AlertTriangle, Ban, Check, Focus, Plus, ShieldOff, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { api } from '../api/endpoints';
import { errorMessage } from '../api/http';
import type { AppPolicy, AppPolicyMode } from '../api/types';
import {
  APP_PRESETS,
  MODE_LABEL,
  POLICY_MESSAGE_MAX,
  mergeApps,
  parseAppList,
  policyError,
  policyLabel,
  presetApplied,
  removeApps,
  togglePreset,
} from '../lib/appPolicy';
import { fmtAgo, fmtTime } from '../lib/format';
import { useNow } from '../hooks/useNow';
import { useComputers } from '../store/computerStore';
import { useTerms } from '../store/termsStore';
import { setPolicy, useRoomExtras } from '../store/roomExtrasStore';
import { Badge, Button, Callout, Empty, IconButton, Modal, Segmented, cx, toast } from './ui';

export type PolicyValue = Pick<AppPolicy, 'mode' | 'processes' | 'message'>;

/** Form chính sách – dùng trong hộp thoại Kiểm soát ứng dụng và trong form lịch FOCUS_ON (`allowOff=false`). */
export function FocusPolicyForm({ value, onChange, allowOff = true }: { value: PolicyValue; onChange: (v: PolicyValue) => void; allowOff?: boolean }) {
  const t = useTerms();
  const [text, setText] = useState('');
  const [invalid, setInvalid] = useState<string[]>([]);
  const off = value.mode === 'OFF';
  const modes: AppPolicyMode[] = allowOff ? ['OFF', 'BLACKLIST', 'WHITELIST'] : ['BLACKLIST', 'WHITELIST'];
  const addText = () => {
    const r = parseAppList(text);
    setInvalid(r.invalid);
    if (r.valid.length) onChange({ ...value, processes: mergeApps(value.processes, r.valid) });
    if (!r.invalid.length) setText('');
  };
  return (
    <div className="space-y-4">
      <div>
        <div className="mb-1.5 text-xs font-semibold text-ink">Chế độ</div>
        <Segmented
          label="Chế độ chặn ứng dụng"
          value={value.mode}
          onChange={(mode) => onChange({ ...value, mode })}
          items={modes.map((m) => ({ key: m, label: MODE_LABEL[m], tone: m === 'OFF' ? 'muted' : m === 'WHITELIST' ? 'warn' : 'accent' }))}
        />
        <p className="mt-1.5 text-xs text-muted">
          {value.mode === 'OFF' && `Không chặn ứng dụng nào. ${t.User} dùng máy bình thường.`}
          {value.mode === 'BLACKLIST' && 'Các ứng dụng trong danh sách bị tắt ngay khi mở (kiểm tra mỗi 2 giây).'}
          {value.mode === 'WHITELIST' && 'Chỉ các ứng dụng trong danh sách được chạy có cửa sổ; ứng dụng chạy nền không bị đụng tới.'}
        </p>
      </div>

      {value.mode === 'WHITELIST' && (
        <Callout tone="warn" icon={<AlertTriangle />}>
          Mọi ứng dụng có cửa sổ khác sẽ bị tắt – nhớ thêm trình duyệt/IDE cần dùng trong {t.session}.
        </Callout>
      )}

      <fieldset disabled={off} className={cx('space-y-4', off && 'opacity-50')}>
        <div>
          <div className="mb-1.5 text-xs font-semibold text-ink">Bộ mẫu (bấm để thêm / bỏ)</div>
          <div className="flex flex-wrap gap-1.5">
            {APP_PRESETS.map((p) => {
              const on = presetApplied(value.processes, p);
              return (
                <button
                  key={p.key}
                  type="button"
                  aria-pressed={on}
                  onClick={() => onChange({ ...value, processes: togglePreset(value.processes, p) })}
                  title={p.apps.join(', ')}
                  className={cx(
                    'inline-flex h-7 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition',
                    on ? 'border-accent/50 bg-accent/[0.12] text-accent' : 'border-line bg-surface2 text-muted hover:border-line-strong hover:text-ink',
                  )}
                >
                  {on ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                  {p.label}
                  <span className="num text-2xs opacity-70">{p.apps.length}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between text-xs">
            <span className="font-semibold text-ink">
              {value.mode === 'WHITELIST' ? 'Ứng dụng được phép' : 'Ứng dụng bị chặn'} · <span className="num">{value.processes.length}</span>
            </span>
            {value.processes.length > 0 && (
              <button type="button" className="link text-xs" onClick={() => onChange({ ...value, processes: [] })}>
                Xóa hết
              </button>
            )}
          </div>
          <div className="flex min-h-[44px] flex-wrap gap-1.5 rounded-xl border border-line bg-surface2/60 p-2">
            {value.processes.map((a) => (
              <span key={a} className="inline-flex h-6 items-center gap-1 rounded-md bg-surface px-2 font-mono text-xs ring-1 ring-inset ring-line">
                {a}
                <button
                  type="button"
                  className="rounded p-0.5 text-muted hover:bg-crit/10 hover:text-crit"
                  aria-label={`Bỏ ${a}`}
                  onClick={() => onChange({ ...value, processes: removeApps(value.processes, [a]) })}
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
            {!value.processes.length && <span className="self-center px-1 text-xs text-muted">Chưa có ứng dụng nào – chọn bộ mẫu hoặc nhập bên dưới.</span>}
          </div>
          <div className="mt-2 flex items-start gap-2">
            <textarea
              className="field min-h-[38px] flex-1 font-mono text-xs"
              rows={2}
              placeholder="Nhập tên ứng dụng, cách nhau bởi dấu phẩy hoặc xuống dòng (vd. zalo, tiktok.exe)"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  addText();
                }
              }}
              aria-label="Thêm ứng dụng"
            />
            <Button size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={addText} disabled={!text.trim()}>
              Thêm
            </Button>
          </div>
          {invalid.length > 0 && (
            <p className="mt-1 text-xs text-crit">
              Tên không hợp lệ: {invalid.slice(0, 5).join(', ')} – chỉ dùng chữ thường không dấu, số, dấu chấm, gạch, cách, “+”, đuôi .exe.
            </p>
          )}
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-semibold text-ink" htmlFor="focus-msg">
            Lời nhắn cho {t.user} (hiện khi ứng dụng bị tắt)
          </label>
          <input
            id="focus-msg"
            className="field"
            maxLength={POLICY_MESSAGE_MAX}
            placeholder="vd. Giờ thực hành: không dùng ứng dụng chat, game."
            value={value.message ?? ''}
            onChange={(e) => onChange({ ...value, message: e.target.value })}
          />
          <div className="num mt-1 text-right text-2xs text-muted">
            {(value.message ?? '').length}/{POLICY_MESSAGE_MAX}
          </div>
        </div>
      </fieldset>
    </div>
  );
}

function FocusDialog({ open, onClose, roomId }: { open: boolean; onClose: () => void; roomId: number }) {
  const t = useTerms();
  const policy = useRoomExtras((s) => s.policy);
  const roomName = useComputers((s) => s.rooms.find((r) => r.id === roomId)?.roomName);
  const [v, setV] = useState<PolicyValue>({ mode: 'OFF', processes: [], message: '' });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // Mở hộp thoại → nạp chính sách hiện tại.
  const [openedFor, setOpenedFor] = useState(false);
  if (open && !openedFor) {
    setOpenedFor(true);
    setV({ mode: policy?.mode ?? 'OFF', processes: policy?.processes ?? [], message: policy?.message ?? '' });
    setErr(null);
  } else if (!open && openedFor) setOpenedFor(false);

  const error = v.mode === 'OFF' ? null : policyError(v);
  const save = async () => {
    if (error) return setErr(error);
    setSaving(true);
    setErr(null);
    try {
      const body = { mode: v.mode, processes: v.mode === 'OFF' ? [] : v.processes, message: v.message?.trim() || null };
      const p = await api.saveAppPolicy(roomId, body);
      setPolicy(roomId, p ?? body);
      toast(
        'success',
        v.mode === 'OFF' ? 'Đã tắt kiểm soát ứng dụng' : 'Đã bật kiểm soát ứng dụng',
        v.mode === 'OFF' ? `${roomName ?? 'Phòng'}: ${t.user} dùng ứng dụng bình thường.` : `${roomName ?? 'Phòng'}: ${policyLabel(body)?.replace('Kiểm soát ứng dụng: ', '')}. Áp ngay cho máy đang trực tuyến.`,
      );
      onClose();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal
      open={open}
      onClose={() => !saving && onClose()}
      dismissable={!saving}
      title="Kiểm soát ứng dụng"
      subtitle={`${roomName ? `${roomName} · ` : ''}Chặn ứng dụng không liên quan trong ${t.session}`}
      icon={<Focus />}
      width="max-w-2xl"
      footer={
        <>
          <Button onClick={onClose} disabled={saving}>
            Hủy
          </Button>
          <Button variant="primary" loading={saving} onClick={() => void save()} disabled={!!error} title={error ?? undefined}>
            {v.mode === 'OFF' ? 'Lưu (tắt chặn)' : 'Lưu & áp dụng'}
          </Button>
        </>
      }
    >
      <FocusPolicyForm value={v} onChange={setV} />
      {(err || (error && v.mode !== 'OFF')) && <p className="mt-3 text-sm text-crit">{err ?? error}</p>}
      <p className="mt-3 text-2xs text-muted">
        Máy trạm không bao giờ tắt tiến trình hệ thống (explorer, svchost…) và chính LabAgent. Máy chủ mất kết nối quá 15 giây → máy trạm tạm ngưng chặn.
      </p>
    </Modal>
  );
}

/** Nút "Kiểm soát ứng dụng" trên header trang Giám sát (đang bật → đổi màu + nhãn). */
export function FocusModeButton() {
  const roomId = useComputers((s) => s.roomId);
  const policy = useRoomExtras((s) => s.policy);
  const [open, setOpen] = useState(false);
  const label = policyLabel(policy);
  return (
    <>
      <Button
        icon={<Focus className={label ? 'h-4 w-4 text-warn' : 'h-4 w-4'} />}
        disabled={roomId == null}
        onClick={() => setOpen(true)}
        title={roomId == null ? 'Chọn phòng máy trước' : label ? `${label} – bấm để xem hoặc thay đổi` : 'Chặn ứng dụng chat, game… trên các máy trong phòng'}
      >
        {label ?? 'Kiểm soát ứng dụng'}
      </Button>
      {roomId != null && <FocusDialog open={open} onClose={() => setOpen(false)} roomId={roomId} />}
    </>
  );
}

/** Ngăn bên phải "Ứng dụng bị chặn" (live, lọc phòng hiện tại). */
export function AppBlocksDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useTerms();
  const blocks = useRoomExtras((s) => s.blocks);
  const policy = useRoomExtras((s) => s.policy);
  const roomName = useComputers((s) => s.rooms.find((r) => r.id === s.roomId)?.roomName);
  const now = useNow(15_000, open);
  const failed = useMemo(() => blocks.filter((b) => b.action === 'FAILED').length, [blocks]);
  // Esc đóng ngăn (như các hộp thoại khác).
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-40" role="dialog" aria-modal="false" aria-label="Nhật ký chặn ứng dụng">
      <div className="absolute inset-0 bg-black/30" onMouseDown={onClose} />
      <aside className="card absolute bottom-0 right-0 top-0 flex w-[380px] max-w-[92vw] animate-slideRight flex-col rounded-none border-y-0 border-r-0 shadow-pop">
        <header className="flex items-center gap-3 border-b border-line px-4 py-3">
          <span className="grid h-7 w-7 place-items-center rounded-lg border border-line bg-surface2 text-warn">
            <Ban className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold">Nhật ký chặn ứng dụng</h2>
            <p className="truncate text-xs text-muted">
              {[roomName, policyLabel(policy) ?? 'Kiểm soát ứng dụng đang tắt'].filter(Boolean).join(' · ')}
            </p>
          </div>
          <IconButton onClick={onClose} aria-label="Đóng">
            <X className="h-4 w-4" />
          </IconButton>
        </header>
        <div className="flex items-center gap-2 border-b border-line px-5 py-2 text-xs text-muted">
          <Badge tone="muted" size="sm" title="Tổng số lượt chặn được ghi nhận trong phòng">
            <span className="num">{blocks.length}</span> lượt chặn
          </Badge>
          {failed > 0 && (
            <Badge tone="crit" size="sm">
              <span className="num">{failed}</span> không tắt được
            </Badge>
          )}
          <span className="ml-auto inline-flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-ok" /> Cập nhật trực tiếp
          </span>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {!blocks.length ? (
            <Empty icon={<ShieldOff />} title="Chưa có ứng dụng nào bị chặn" compact>
              Khi hệ thống tắt một ứng dụng trên máy {t.user}, sự kiện sẽ hiện ở đây ngay lập tức.
            </Empty>
          ) : (
            <ul className="divide-y divide-line">
              {blocks.map((b) => (
                <li key={b.id} className="flex items-start gap-3 px-5 py-3">
                  <span className={cx('mt-1 h-2 w-2 shrink-0 rounded-full', b.action === 'KILLED' ? 'bg-warn' : 'bg-crit')} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <Link to={`/computers/${b.computerId}`} className="text-sm font-medium hover:text-accent hover:underline" onClick={onClose}>
                        {b.computerName}
                      </Link>
                      <span className="truncate font-mono text-xs text-ink/85">{b.processName}</span>
                    </div>
                    {b.windowTitle && <div className="truncate text-2xs text-muted">“{b.windowTitle}”</div>}
                    {b.action === 'FAILED' && <div className="text-2xs text-crit">Không tắt được{b.error ? `: ${b.error}` : ''}</div>}
                  </div>
                  <span className="num shrink-0 text-2xs text-muted" title={b.createdAt}>
                    {now - Date.parse(b.createdAt) < 3600_000 ? fmtAgo(b.createdAt, now) : fmtTime(b.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>
    </div>,
    document.body,
  );
}

/** Nút mở ngăn "Ứng dụng bị chặn" + số lượt trong 10 phút gần nhất. */
export function AppBlocksButton() {
  const [open, setOpen] = useState(false);
  const blocks = useRoomExtras((s) => s.blocks);
  const now = useNow(30_000);
  const recent = blocks.filter((b) => now - Date.parse(b.createdAt) < 10 * 60_000).length;
  return (
    <>
      <Button
        icon={<Ban className="h-4 w-4" />}
        onClick={() => setOpen(true)}
        title={recent > 0 ? `${recent} lượt chặn ứng dụng trong 10 phút gần đây – bấm để xem` : 'Các lần chặn ứng dụng gần đây trong phòng (cập nhật trực tiếp)'}
      >
        Nhật ký chặn
        {recent > 0 && <span className="num ml-0.5 rounded-md bg-warn/[0.16] px-1.5 text-2xs text-warn">{recent}</span>}
      </Button>
      <AppBlocksDrawer open={open} onClose={() => setOpen(false)} />
    </>
  );
}
