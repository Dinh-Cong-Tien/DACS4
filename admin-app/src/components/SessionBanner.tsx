// Banner buổi học trên trang Giám sát (v1.6 F4, docs/06 Mục 3.3): chưa có buổi → "Bắt đầu buổi học";
// đang có buổi → tiêu đề · đồng hồ · số máy có mặt + "Kết thúc buổi" (xác nhận) → mở báo cáo.
import { CalendarCheck, CirclePlay, FileText, Square } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/endpoints';
import { errorMessage } from '../api/http';
import { suggestSessionTitle } from '../lib/attendance';
import { fmtCountdown } from '../lib/format';
import { useNow } from '../hooks/useNow';
import { useComputers } from '../store/computerStore';
import { applySessionEvent, useRoomExtras } from '../store/roomExtrasStore';
import { useTerms } from '../store/termsStore';
import { Button, ConfirmDialog, Modal, toast } from './ui';

export function StartSessionDialog({ open, onClose, roomId }: { open: boolean; onClose: () => void; roomId: number }) {
  const tm = useTerms();
  const roomName = useComputers((s) => s.rooms.find((r) => r.id === roomId)?.roomName);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [seeded, setSeeded] = useState(false);
  if (open && !seeded) {
    setSeeded(true);
    setTitle(suggestSessionTitle(roomName));
    setErr(null);
  } else if (!open && seeded) setSeeded(false);

  const submit = async () => {
    const t = title.trim();
    if (!t) return setErr(`Nhập tiêu đề ${tm.session}.`);
    if (t.length > 150) return setErr('Tiêu đề tối đa 150 ký tự.');
    setBusy(true);
    setErr(null);
    try {
      const s = await api.startSession(roomId, t);
      applySessionEvent(roomId, { active: true, session: s, presentCount: s.presentCount ?? 0, totalComputers: s.totalComputers ?? undefined });
      toast('success', `Đã bắt đầu ${tm.session}`, `“${s.title}” – các máy đang trực tuyến đã được điểm danh.`);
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

  if (roomId == null || !loaded || unsupported) return null;

  const end = async () => {
    if (!session) return;
    setEnding(true);
    try {
      await api.endSession(session.id);
      applySessionEvent(roomId, { active: false, session: null, presentCount: 0 });
      setConfirmEnd(false);
      toast('success', `Đã kết thúc ${tm.session}`, 'Đang mở báo cáo tổng kết.');
      navigate(`/sessions/${session.id}`);
    } catch (e) {
      toast('error', `Không kết thúc được ${tm.session}`, errorMessage(e));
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
          <Button size="sm" variant="soft" icon={<CirclePlay className="h-3.5 w-3.5" />} onClick={() => setStarting(true)}>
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
        </span>
        <span className="num rounded-md bg-accent/[0.12] px-2 py-0.5 text-xs font-semibold text-accent" title={`Thời gian từ lúc bắt đầu ${tm.session}`}>
          {fmtCountdown(Number.isFinite(elapsed) ? elapsed : 0)}
        </span>
        <span className="text-xs text-ink/85" title={`Số máy đã được điểm danh trong ${tm.session} trên tổng số máy của phòng`}>
          <b className="num">{present}</b>/<span className="num">{total}</span> máy có mặt
        </span>
        <span className="ml-auto" />
        <Link to={`/sessions/${session.id}`} className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline" title={`Xem bảng điểm danh của ${tm.session} đang diễn ra`}>
          <FileText className="h-3.5 w-3.5" /> Điểm danh
        </Link>
        <Button size="sm" variant="danger-outline" icon={<Square className="h-3 w-3 fill-current" />} onClick={() => setConfirmEnd(true)}>
          Kết thúc {tm.session}
        </Button>
      </div>
      <ConfirmDialog
        open={confirmEnd}
        title={`Kết thúc ${tm.session}?`}
        confirmText="Kết thúc & xem báo cáo"
        loading={ending}
        onCancel={() => setConfirmEnd(false)}
        onConfirm={() => void end()}
      >
        {tm.Session} <b>“{session.title}”</b> sẽ được đóng và thời gian trực tuyến của các máy được chốt lại. Sau đó báo cáo tổng kết (điểm danh, cảnh báo,
        vi phạm, ứng dụng bị chặn, lệnh đã gửi) sẽ mở để bạn xuất Excel / PDF.
      </ConfirmDialog>
    </>
  );
}
