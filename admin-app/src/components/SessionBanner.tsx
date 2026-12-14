// Banner buổi học trên trang Giám sát (v1.6 F4, docs/06 Mục 3.3): chưa có buổi → "Bắt đầu buổi học";
// đang có buổi → tiêu đề · đồng hồ · số máy có mặt + "Kết thúc buổi" (xác nhận) → mở báo cáo.
// v1.8: chọn lớp khi bắt đầu; banner có mã phòng (K7M-2QX), số người đã vào / danh sách lớp và nút "Phòng chờ (n)".
import { CalendarCheck, CirclePlay, FileText, Square } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/endpoints';
import { errorMessage } from '../api/http';
import { suggestSessionTitle } from '../lib/attendance';
import { formatRoomCode } from '../lib/roster';
import { fmtCountdown } from '../lib/format';
import { useNow } from '../hooks/useNow';
import { useComputers } from '../store/computerStore';
import { applySessionEvent, useRoomExtras } from '../store/roomExtrasStore';
import { useTerms } from '../store/termsStore';
import type { ClassGroup } from '../api/types';
import { useAuth } from '../store/authStore';
import { END_LOCK_MESSAGE, loadScript, mergeBlockPolicy, runSteps, saveScript, summarizeSteps, type SessionScript } from '../lib/sessionScript';
import { Button, Modal, cx, toast } from './ui';

/** Lỗi API → Error có câu tiếng Việt (runSteps ghi lại message). */
const viaApi = async <T,>(p: Promise<T>): Promise<T> => {
  try {
    return await p;
  } catch (e) {
    throw new Error(errorMessage(e));
  }
};

function Check({ checked, onChange, children, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode; hint?: React.ReactNode; disabled?: boolean }) {
  return (
    <label className={cx('flex items-start gap-2.5 py-1 text-sm', disabled ? 'cursor-not-allowed opacity-55' : 'cursor-pointer')}>
      <input type="checkbox" className="mt-[3px]" disabled={disabled} checked={checked && !disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>
        {children}
        {hint && <span className="block text-xs text-muted">{hint}</span>}
      </span>
    </label>
  );
}
import { RoomCodeChip, WaitingRoomButton } from './WaitingRoom';

export function StartSessionDialog({ open, onClose, roomId }: { open: boolean; onClose: () => void; roomId: number }) {
  const tm = useTerms();
  const roomName = useComputers((s) => s.rooms.find((r) => r.id === roomId)?.roomName);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [seeded, setSeeded] = useState(false);
  /** v1.8: lớp của người đang đăng nhập; null = đang tải / Server chưa hỗ trợ (ẩn ô chọn lớp). */
  const [classes, setClasses] = useState<ClassGroup[] | null>(null);
  const [classId, setClassId] = useState<number | null>(null);
  const userId = useAuth((s) => s.user?.id);
  const [script, setScript] = useState<SessionScript>(() => loadScript(userId));
  const setStart = (p: Partial<SessionScript['start']>) => setScript((s) => ({ ...s, start: { ...s.start, ...p } }));
  if (open && !seeded) {
    setSeeded(true);
    setScript(loadScript(userId));
    setTitle(suggestSessionTitle(roomName));
    setErr(null);
    setClassId(null);
  } else if (!open && seeded) setSeeded(false);
  useEffect(() => {
    if (!open) return;
    let alive = true;
    api
      .classes()
      .then((l) => alive && setClasses(l))
      .catch(() => alive && setClasses(null));
    return () => {
      alive = false;
    };
  }, [open]);

  const submit = async () => {
    const t = title.trim();
    if (!t) return setErr(`Nhập tiêu đề ${tm.session}.`);
    if (t.length > 150) return setErr('Tiêu đề tối đa 150 ký tự.');
    setBusy(true);
    setErr(null);
    try {
      const s = await api.startSession(roomId, t, classId);
      applySessionEvent(roomId, { active: true, session: s, presentCount: s.presentCount ?? 0, totalComputers: s.totalComputers ?? undefined });
      saveScript(userId, script);
      // FT-06: các bước tự động sau khi mở buổi
      const ids = useComputers.getState().order;
      const steps = await runSteps([
        ...(script.start.unlockAll && ids.length
          ? [{ label: 'Mở khóa cả phòng', run: async () => `${(await viaApi(api.command(ids, 'UNLOCK_SCREEN'))).dispatched.length} máy` }]
          : []),
        ...(script.start.blockApps && script.start.blockList.length
          ? [
              {
                label: 'Bật chặn ứng dụng',
                run: async () => {
                  const next = mergeBlockPolicy(await viaApi(api.appPolicy(roomId)), script.start.blockList);
                  if (!next) return 'phòng đã có chính sách chặn phù hợp';
                  await viaApi(api.saveAppPolicy(roomId, next));
                },
              },
            ]
          : []),
      ]);
      const sum = summarizeSteps(steps);
      const base = s.roomCode ? `“${s.title}” – mã phòng ${formatRoomCode(s.roomCode)}. Các máy đang trực tuyến đã được điểm danh.` : `“${s.title}” – các máy đang trực tuyến đã được điểm danh.`;
      toast(sum.ok ? 'success' : 'warning', `Đã bắt đầu ${tm.session}`, sum.body ? `${base} ${sum.body}.` : base);
      onClose();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open={open}
      onClose={() => !busy && onClose()}
      dismissable={!busy}
      title={`Bắt đầu ${tm.session}`}
      subtitle={roomName}
      icon={<CalendarCheck />}
      width="max-w-md"
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Hủy
          </Button>
          <Button variant="primary" type="submit" form="start-session" loading={busy}>
            Bắt đầu
          </Button>
        </>
      }
    >
      <form
        id="start-session"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <label className="mb-1.5 block text-xs font-semibold" htmlFor="session-title">
          Tiêu đề {tm.session}
        </label>
        <input id="session-title" data-autofocus className="field" maxLength={150} value={title} onChange={(e) => setTitle(e.target.value)} />
        {classes && (
          <>
            <label className="mb-1.5 mt-4 block text-xs font-semibold" htmlFor="session-class">
              Lớp <span className="font-normal text-muted/70">(tùy chọn)</span>
            </label>
            <select id="session-class" className="field" value={classId ?? ''} onChange={(e) => setClassId(e.target.value ? Number(e.target.value) : null)}>
              <option value="">Không gắn lớp</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.studentCount} người)
                </option>
              ))}
            </select>
            <p className="mt-1.5 text-2xs leading-relaxed text-muted">
              {classId != null
                ? `Người trong danh sách lớp đăng nhập bằng ${tm.userCode} + PIN sẽ vào thẳng; người khác vào bằng mã phòng và chờ bạn duyệt.`
                : `Không gắn lớp: mọi người vào ${tm.session} bằng mã phòng đều chờ bạn duyệt.`}
              {!classes.length && (
                <>
                  {' '}
                  Chưa có lớp nào – tạo ở trang{' '}
                  <Link to="/classes" className="link" onClick={onClose}>
                    Lớp học
                  </Link>
                  .
                </>
              )}
            </p>
          </>
        )}
        <fieldset className="mt-4 rounded-xl border border-line px-3.5 py-2.5">
          <legend className="px-1 text-xs font-semibold">Làm luôn khi bắt đầu</legend>
          <Check checked={script.start.unlockAll} onChange={(v) => setStart({ unlockAll: v })}>
            Mở khóa cả phòng
          </Check>
          <Check
            checked={script.start.blockApps}
            onChange={(v) => setStart({ blockApps: v })}
            hint={script.start.blockList.length ? `Chặn: ${script.start.blockList.slice(0, 5).join(', ')}${script.start.blockList.length > 5 ? ` và ${script.start.blockList.length - 5} ứng dụng khác` : ''}` : 'Danh sách trống'}
          >
            Chặn mạng xã hội / game
          </Check>
          <p className="mt-1 text-xs text-muted">Lựa chọn được nhớ cho tài khoản của bạn.</p>
        </fieldset>
        {err && <p className="mt-2 text-sm text-crit">{err}</p>}
        <p className="mt-3 text-xs leading-relaxed text-muted">
          Hệ thống tự điểm danh theo máy và tài khoản Windows đang đăng nhập: máy vào sau 15 phút tính là <b className="text-ink">Trễ</b>, máy không
          kết nối trong {tm.session} là <b className="text-ink">Vắng</b>. Kết thúc {tm.session} để xem báo cáo (xuất Excel / PDF).
        </p>
      </form>
    </Modal>
  );
}

export function SessionBanner() {
  const tm = useTerms();
  const roomId = useComputers((s) => s.roomId);
  const gridTotal = useComputers((s) => s.order.length);
  const serverTotal = useRoomExtras((s) => s.totalComputers);
  const total = serverTotal ?? gridTotal;
  const session = useRoomExtras((s) => s.session);
  const present = useRoomExtras((s) => s.presentCount);
  const loaded = useRoomExtras((s) => s.sessionLoaded);
  const unsupported = useRoomExtras((s) => s.sessionUnsupported);
  const navigate = useNavigate();
  const now = useNow(1000, !!session);
  const [starting, setStarting] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [ending, setEnding] = useState(false);
  const userId = useAuth((s) => s.user?.id);
  const policy = useRoomExtras((s) => s.policy);
  const [script, setScript] = useState<SessionScript>(() => loadScript(userId));
  const setEnd = (p: Partial<SessionScript['end']>) => setScript((s) => ({ ...s, end: { ...s.end, ...p } }));
  useEffect(() => {
    if (confirmEnd) setScript(loadScript(userId));
  }, [confirmEnd, userId]);

  if (roomId == null || !loaded || unsupported) return null;

  const end = async () => {
    if (!session) return;
    setEnding(true);
    try {
      saveScript(userId, script);
      // FT-06: thu bài, khóa máy, tắt chặn ứng dụng TRƯỚC khi đóng buổi (lệnh khóa còn được ghi vào báo cáo buổi)
      const ids = useComputers.getState().order;
      const steps = await runSteps([
        ...(script.end.collectWorkspaces
          ? [
              {
                label: 'Thu bài tập',
                run: async () => {
                  const running = (await viaApi(api.workspaces(roomId))).filter((w) => w.status === 'RUNNING');
                  for (const w of running) await viaApi(api.collectWorkspace(w.id));
                  return running.length ? `${running.length} bài` : 'không có bài đang chạy';
                },
              },
            ]
          : []),
        ...(script.end.lockAll && ids.length
          ? [{ label: 'Khóa cả phòng', run: async () => `${(await viaApi(api.command(ids, 'LOCK_SCREEN', END_LOCK_MESSAGE))).dispatched.length} máy` }]
          : []),
        ...(script.end.policyOff && policy && policy.mode !== 'OFF'
          ? [{ label: 'Tắt chặn ứng dụng', run: async () => void (await viaApi(api.saveAppPolicy(roomId, { mode: 'OFF', processes: policy.processes, message: policy.message }))) }]
          : []),
      ]);
      await api.endSession(session.id);
      applySessionEvent(roomId, { active: false, session: null, presentCount: 0 });
      setConfirmEnd(false);
      const sum = summarizeSteps(steps);
      toast(sum.ok ? 'success' : 'warning', `Đã kết thúc ${tm.session}`, sum.body ? `${sum.body}. Đang mở báo cáo tổng kết.` : 'Đang mở báo cáo tổng kết.');
      navigate(`/sessions/${session.id}`);
    } catch (e) {
      // Các bước kịch bản (khóa, tắt chặn…) có thể đã chạy dù chưa đóng được buổi → nói rõ để không bất ngờ
      toast('error', `Không kết thúc được ${tm.session}`, `${errorMessage(e)}${script.end.lockAll || script.end.collectWorkspaces || script.end.policyOff ? '. Các bước đã chọn (thu bài / khóa / tắt chặn) có thể đã thực hiện – kiểm tra rồi bấm Kết thúc lại.' : ''}`);
    } finally {
      setEnding(false);
    }
  };

  if (!session) {
    return (
      <>
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-line-strong bg-surface2/50 px-4 py-2.5 text-sm">
          <CalendarCheck className="h-4 w-4 text-muted" />
          <span className="text-muted">
            Chưa có {tm.session} nào đang mở – bắt đầu {tm.session} để tự điểm danh và có báo cáo tổng kết.
          </span>
          <span className="ml-auto" />
          <Link to="/sessions" className="link text-xs" title={`Xem danh sách và báo cáo các ${tm.session} đã kết thúc`}>
            Các {tm.session} trước
          </Link>
          <Button size="sm" variant="soft" data-tour="session" icon={<CirclePlay className="h-3.5 w-3.5" />} onClick={() => setStarting(true)}>
            Bắt đầu {tm.session}
          </Button>
        </div>
        <StartSessionDialog open={starting} onClose={() => setStarting(false)} roomId={roomId} />
      </>
    );
  }

  const elapsed = (now - Date.parse(session.startedAt)) / 1000;
  return (
    <>
      <div className="relative mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-accent/30 bg-accent/[0.06] px-4 py-2.5 text-sm">
        <span className="relative flex h-2 w-2">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent opacity-60" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-accent" />
        </span>
        <span className="min-w-0 truncate">
          <span className="text-muted">{tm.Session}:</span> <b className="font-semibold text-ink">{session.title}</b>
          {session.className && <span className="text-muted"> · Lớp {session.className}</span>}
        </span>
        <span className="num rounded-md bg-accent/[0.12] px-2 py-0.5 text-xs font-semibold text-accent" title={`Thời gian từ lúc bắt đầu ${tm.session}`}>
          {fmtCountdown(Number.isFinite(elapsed) ? elapsed : 0)}
        </span>
        <span className="text-xs text-ink/85" title={`Số máy đã được điểm danh trong ${tm.session} trên tổng số máy của phòng`}>
          <b className="num">{present}</b>/<span className="num">{total}</span> máy có mặt
        </span>
        {session.roomCode !== undefined && (
          <>
            <span className="hidden h-4 w-px bg-line-strong/70 sm:block" aria-hidden />
            <RoomCodeChip session={session} roomId={roomId} />
            <WaitingRoomButton session={session} roomId={roomId} />
          </>
        )}
        <span className="ml-auto" />
        <Link to={`/sessions/${session.id}`} className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline" title={`Xem bảng điểm danh của ${tm.session} đang diễn ra`}>
          <FileText className="h-3.5 w-3.5" /> Điểm danh
        </Link>
        <Button size="sm" variant="danger-outline" icon={<Square className="h-3 w-3 fill-current" />} onClick={() => setConfirmEnd(true)}>
          Kết thúc {tm.session}
        </Button>
      </div>
      <Modal
        open={confirmEnd}
        onClose={() => !ending && setConfirmEnd(false)}
        dismissable={!ending}
        title={`Kết thúc ${tm.session}?`}
        subtitle={`“${session.title}”`}
        icon={<Square />}
        tone="crit"
        width="max-w-md"
        footer={
          <>
            <Button onClick={() => setConfirmEnd(false)} disabled={ending}>
              Hủy
            </Button>
            <Button variant="danger" loading={ending} onClick={() => void end()}>
              Kết thúc & xem báo cáo
            </Button>
          </>
        }
      >
        <p className="text-sm text-ink/90">
          Thời gian trực tuyến của các máy được chốt lại, sau đó báo cáo tổng kết mở ra để xuất Excel / PDF.
        </p>
        <fieldset className="mt-4 rounded-xl border border-line px-3.5 py-2.5">
          <legend className="px-1 text-xs font-semibold">Làm luôn trước khi kết thúc</legend>
          <Check checked={script.end.collectWorkspaces} onChange={(v) => setEnd({ collectWorkspaces: v })}>
            Thu các bài tập đang chạy
          </Check>
          <Check checked={script.end.lockAll} onChange={(v) => setEnd({ lockAll: v })} hint={`Màn hình hiện “${END_LOCK_MESSAGE}”`}>
            Khóa cả phòng
          </Check>
          <Check
            checked={script.end.policyOff}
            disabled={!policy || policy.mode === 'OFF'}
            onChange={(v) => setEnd({ policyOff: v })}
            hint={policy && policy.mode !== 'OFF' ? undefined : 'Phòng đang không chặn ứng dụng'}
          >
            Tắt chặn ứng dụng
          </Check>
          <p className="mt-1 text-xs text-muted">Lựa chọn được nhớ cho tài khoản của bạn.</p>
        </fieldset>
      </Modal>
    </>
  );
}
