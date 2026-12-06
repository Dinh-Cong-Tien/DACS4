// v1.13 (docs/03 Mục 18.1–18.3, docs/06 Mục 11): tab "Chuyên cần" của chi tiết lớp – ma trận người × buổi (ô màu, ô sửa tay
// có chấm), cột tổng + "Cần chú ý", lọc / tìm, bấm ô → đổi trạng thái (lạc quan + hoàn tác khi lỗi), bấm tên → hồ sơ (ngăn phải),
// xuất Excel (sheet "Chuyên cần" + "Tổng hợp").
import { AlertTriangle, CalendarCheck, Check, FileSpreadsheet, Search, UserRound, X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api/endpoints';
import { apiError } from '../api/http';
import type { ClassAttendance, ClassAttendanceCell, ClassAttendanceStatus, ClassAttendanceStudent, StudentProfile } from '../api/types';
import {
  CLASS_CELL_CLASS,
  CLASS_STATUSES,
  CLASS_STATUS_LABEL,
  CLASS_STATUS_SHORT,
  ROSTER_NOTE_MAX,
  applyCell,
  cellOf,
  cellText,
  classAttendanceFileName,
  classAttendanceSheets,
  filterStudents,
  fmtRate,
  shortDate,
} from '../lib/classAttendance';
import { fmtDateTime, fmtTime } from '../lib/format';
import { downloadSheetsXlsx } from '../lib/reportXlsx';
import { useTerms } from '../store/termsStore';
import { Badge, Button, Empty, ErrorState, IconButton, Loading, cx, toast, useDismiss } from './ui';

export function StatusChip({ status, overridden }: { status: ClassAttendanceStatus; overridden?: boolean }) {
  return (
    <span className={cx('inline-flex h-[18px] items-center gap-1 whitespace-nowrap rounded-md px-1.5 text-2xs font-semibold', CLASS_CELL_CLASS[status])}>
      {CLASS_STATUS_LABEL[status]}
      {overridden && <span className="h-1 w-1 rounded-full bg-current opacity-80" title="Sửa tay" />}
    </span>
  );
}

function AtRiskBadge() {
  return (
    <Badge tone="crit" size="sm" icon={<AlertTriangle className="h-3 w-3" />} title="Đã có ≥ 3 buổi và vắng ≥ 3 buổi hoặc tỉ lệ chuyên cần dưới 80%">
      Cần chú ý
    </Badge>
  );
}

// ------------------------------------------------------------------ menu đổi trạng thái 1 ô

interface CellTarget {
  student: ClassAttendanceStudent;
  sessionId: number;
  sessionLabel: string;
  anchor: DOMRect;
}

function CellMenu({ target, onClose, onSave }: { target: CellTarget; onClose: () => void; onSave: (status: ClassAttendanceStatus | null, note: string | null) => void }) {
  const cell = cellOf(target.student, target.sessionId);
  const [choice, setChoice] = useState<ClassAttendanceStatus | 'AUTO'>(cell?.overridden ? cell.status : 'AUTO');
  const [note, setNote] = useState(cell?.note ?? '');
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: target.anchor.left, top: target.anchor.bottom + 4 });
  useDismiss(ref, true, onClose);
  // Giữ menu trong màn hình (lật lên trên / dịch trái khi sát mép).
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const left = Math.max(8, Math.min(target.anchor.left, window.innerWidth - w - 8));
    const below = target.anchor.bottom + 4;
    const top = below + h > window.innerHeight - 8 ? Math.max(8, target.anchor.top - h - 4) : below;
    setPos({ left, top });
  }, [target]);
  const options: { key: ClassAttendanceStatus | 'AUTO'; label: string }[] = [
    { key: 'AUTO', label: cell && !cell.overridden ? `Tự động (${CLASS_STATUS_LABEL[cell.status]})` : 'Tự động' },
    ...CLASS_STATUSES.map((s) => ({ key: s, label: CLASS_STATUS_LABEL[s] })),
  ];
  const save = () => onSave(choice === 'AUTO' ? null : choice, choice === 'AUTO' ? null : note.trim() || null);
  return createPortal(
    <div ref={ref} className="card fixed z-50 w-64 animate-fadeIn p-2 shadow-pop" style={pos} role="dialog" aria-label="Đổi trạng thái chuyên cần">
      <div className="px-1.5 pb-1.5">
        <div className="truncate text-xs font-semibold">{target.student.fullName}</div>
        <div className="truncate text-2xs text-muted">
          {target.student.studentCode} · {target.sessionLabel}
        </div>
      </div>
      <div className="grid gap-0.5" role="radiogroup">
        {options.map((o) => (
          <button
            key={o.key}
            type="button"
            role="radio"
            aria-checked={choice === o.key}
            onClick={() => setChoice(o.key)}
            className={cx('flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm transition', choice === o.key ? 'bg-accent/[0.1] text-ink' : 'text-ink/85 hover:bg-surface3/70')}
          >
            <span className={cx('h-3 w-3 shrink-0 rounded-sm', o.key === 'AUTO' ? 'border border-line-strong' : CLASS_CELL_CLASS[o.key])} />
            <span className="flex-1">{o.label}</span>
            {choice === o.key && <Check className="h-3.5 w-3.5 text-accent" />}
          </button>
        ))}
      </div>
      {choice !== 'AUTO' && (
        <input
          className="field mt-2 h-8 text-xs"
          maxLength={ROSTER_NOTE_MAX}
          placeholder="Ghi chú (vd. Ốm, có giấy)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && save()}
          aria-label="Ghi chú"
          autoFocus
        />
      )}
      <div className="mt-2 flex justify-end gap-1.5">
        <Button size="xs" onClick={onClose}>
          Hủy
        </Button>
        <Button size="xs" variant="primary" onClick={save}>
          Lưu
        </Button>
      </div>
    </div>,
    document.body,
  );
}

// ------------------------------------------------------------------ hồ sơ 1 người (ngăn phải)

function lateText(sec: number | null | undefined): string {
  if (sec == null) return '';
  if (sec <= 0) return 'Đúng hạn';
  const m = Math.ceil(sec / 60);
  return m < 60 ? `Trễ ${m} phút` : `Trễ ${Math.floor(m / 60)} giờ ${m % 60} phút`;
}

export function StudentProfileDrawer({ classId, studentCode, onClose }: { classId: number; studentCode: string | null; onClose: () => void }) {
  const tm = useTerms();
  const [p, setP] = useState<StudentProfile | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    setP(null);
    setErr(null);
    if (!studentCode) return;
    let live = true;
    api
      .studentProfile(classId, studentCode)
      .then((x) => {
        if (live) setP(x);
      })
      .catch((e) => {
        if (live) setErr(apiError(e).status === 404 ? 'Máy chủ chưa hỗ trợ hồ sơ hoặc người này không còn trong lớp.' : apiError(e).message);
      });
    return () => {
      live = false;
    };
  }, [classId, studentCode]);
  useEffect(() => {
    if (!studentCode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [studentCode, onClose]);
  if (!studentCode) return null;
  const st = p?.stats;
  const box = (label: string, value: string | number, tone?: string) => (
    <div className="rounded-lg border border-line bg-surface2/60 px-2.5 py-2">
      <div className="truncate text-2xs text-muted">{label}</div>
      <div className={cx('num mt-0.5 text-base font-semibold', tone)}>{value}</div>
    </div>
  );
  return createPortal(
    <div className="fixed inset-0 z-40" role="dialog" aria-modal="false" aria-label={`Hồ sơ ${studentCode}`}>
      <div className="absolute inset-0 bg-black/30" onMouseDown={onClose} />
      <aside className="card absolute bottom-0 right-0 top-0 flex w-[560px] max-w-[94vw] animate-slideRight flex-col rounded-none border-y-0 border-r-0 shadow-pop">
        <header className="flex items-center gap-3 border-b border-line px-4 py-3">
          <span className="grid h-8 w-8 place-items-center rounded-lg border border-line bg-surface2 text-accent">
            <UserRound className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="flex items-center gap-2 truncate text-sm font-semibold">
              {p?.fullName ?? studentCode}
              {st?.atRisk && <AtRiskBadge />}
            </h2>
            <p className="truncate text-xs text-muted">
              {tm.UserCode} <span className="font-mono">{studentCode}</span>
              {p && ` · ${p.activated ? 'Đã kích hoạt' : 'Chưa kích hoạt'}`}
            </p>
          </div>
          <IconButton onClick={onClose} aria-label="Đóng">
            <X className="h-4 w-4" />
          </IconButton>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          {err ? (
            <ErrorState title="Không tải được hồ sơ" message={err} />
          ) : !p || !st ? (
            <Loading text="Đang tải hồ sơ..." />
          ) : (
            <div className="space-y-5">
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {box('Tỉ lệ chuyên cần', fmtRate(st.rate), st.atRisk ? 'text-crit' : undefined)}
                {box('Có mặt', st.present, 'text-ok')}
                {box('Trễ', st.late, st.late ? 'text-warn' : undefined)}
                {box('Vắng', st.absent, st.absent ? 'text-crit' : undefined)}
                {box('Vắng có phép', st.excused)}
                {box('Số buổi', st.sessions)}
                {box(`Điểm TB ${tm.exam}`, st.avgScore == null ? '—' : (Math.round(st.avgScore * 100) / 100).toLocaleString('vi-VN'))}
                {box('Bài tập đã nộp', `${st.workspacesSubmitted}/${st.workspacesTotal}`)}
              </div>

              <section>
                <h3 className="mb-1.5 text-xs font-semibold text-ink">Lịch sử từng buổi</h3>
                {!p.attendance.length ? (
                  <p className="text-xs text-muted">Lớp chưa có buổi nào.</p>
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-line">
                    <table className="table-base">
                      <thead>
                        <tr>
                          <th>Buổi</th>
                          <th>Trạng thái</th>
                          <th>Máy</th>
                          <th>Vào – rời</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[...p.attendance].reverse().map((a) => (
                          <tr key={a.sessionId}>
                            <td className="max-w-[180px]">
                              <div className="truncate text-sm" title={a.title}>
                                {a.title}
                              </div>
                              <div className="num text-2xs text-muted">{fmtDateTime(a.startedAt)}</div>
                            </td>
                            <td>
                              <StatusChip status={a.status} overridden={a.overridden} />
                              {a.note && <div className="mt-0.5 max-w-[140px] truncate text-2xs text-muted" title={a.note}>{a.note}</div>}
                            </td>
                            <td className="text-sm">{a.computerName ?? <span className="text-muted">—</span>}</td>
                            <td className="num whitespace-nowrap text-xs">{a.joinedAt ? `${fmtTime(a.joinedAt)}${a.leftAt ? ` – ${fmtTime(a.leftAt)}` : ''}` : <span className="text-muted">—</span>}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section>
                <h3 className="mb-1.5 text-xs font-semibold text-ink">Điểm các {tm.exam}</h3>
                {!p.exams.length ? (
                  <p className="text-xs text-muted">Chưa có {tm.exam} nào trong các buổi của lớp.</p>
                ) : (
                  <ul className="divide-y divide-line rounded-lg border border-line">
                    {p.exams.map((e) => (
                      <li key={e.examId} className="flex items-center gap-3 px-3 py-2">
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm">{e.title}</div>
                          <div className="num text-2xs text-muted">{fmtDateTime(e.startedAt)}</div>
                        </div>
                        {e.submitted ? (
                          <div className="text-right">
                            <div className="num text-sm font-semibold">{e.score == null ? '—' : e.score.toLocaleString('vi-VN')}</div>
                            {e.totalQuestions != null && <div className="num text-2xs text-muted">{e.correctCount ?? 0}/{e.totalQuestions} câu đúng</div>}
                          </div>
                        ) : (
                          <Badge tone="crit" size="sm">
                            Không nộp
                          </Badge>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section>
                <h3 className="mb-1.5 text-xs font-semibold text-ink">Bài tập thực hành</h3>
                {!p.workspaces.length ? (
                  <p className="text-xs text-muted">Chưa có bài tập nào trong các buổi của lớp.</p>
                ) : (
                  <ul className="divide-y divide-line rounded-lg border border-line">
                    {p.workspaces.map((w) => (
                      <li key={w.workspaceId} className="flex items-center gap-3 px-3 py-2">
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm">{w.title}</div>
                          <div className="num text-2xs text-muted">{fmtDateTime(w.startedAt)}</div>
                        </div>
                        {w.submitted ? (
                          <div className="text-right">
                            <Badge tone={w.lateSeconds != null && w.lateSeconds > 0 ? 'warn' : 'ok'} size="sm">
                              {lateText(w.lateSeconds) || 'Đã nộp'}
                            </Badge>
                            {w.submittedAt && <div className="num mt-0.5 text-2xs text-muted">{fmtDateTime(w.submittedAt)}</div>}
                          </div>
                        ) : (
                          <Badge tone="crit" size="sm">
                            Không nộp
                          </Badge>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          )}
        </div>
      </aside>
    </div>,
    document.body,
  );
}

// ------------------------------------------------------------------ tab Chuyên cần

export function ClassAttendanceTab({
  classId,
  className,
  data,
  error,
  onData,
  onRetry,
  readOnly = false,
}: {
  classId: number;
  className: string;
  data: ClassAttendance | null;
  error: string | null;
  /** Cập nhật dữ liệu (dùng updater để không mất thay đổi song song). */
  onData: (fn: (d: ClassAttendance) => ClassAttendance) => void;
  onRetry: () => void;
  /** ADMIN (chế độ giám sát): không sửa ô điểm danh – vẫn xem hồ sơ và xuất Excel. */
  readOnly?: boolean;
}) {
  const tm = useTerms();
  const [atRiskOnly, setAtRiskOnly] = useState(false);
  const [query, setQuery] = useState('');
  const [menu, setMenu] = useState<CellTarget | null>(null);
  const [profile, setProfile] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const closeMenu = useCallback(() => setMenu(null), []);
  const closeProfile = useCallback(() => setProfile(null), []);
  const visible = useMemo(() => (data ? filterStudents(data.students, atRiskOnly, query) : []), [data, atRiskOnly, query]);

  const save = async (t: CellTarget, status: ClassAttendanceStatus | null, note: string | null) => {
    setMenu(null);
    const prev = cellOf(t.student, t.sessionId);
    // Lạc quan: "Tự động" giữ trạng thái đang hiện (chưa biết trạng thái tự tính) tới khi Server trả ô mới.
    const optimistic: ClassAttendanceCell = status ? { status, overridden: true, note } : { status: prev?.status ?? 'ABSENT', overridden: false, note: null };
    onData((d) => applyCell(d, t.sessionId, t.student.studentCode, optimistic));
    try {
      const r = await api.editRosterAttendance(t.sessionId, { studentCode: t.student.studentCode, status, note });
      if (r && r.status) onData((d) => applyCell(d, t.sessionId, t.student.studentCode, { status: r.status, overridden: !!r.overridden, note: r.note ?? null }));
      toast('success', 'Đã lưu chuyên cần', `${t.student.studentCode} · ${t.student.fullName} – ${t.sessionLabel}: ${status ? CLASS_STATUS_LABEL[status] : 'tự động'}`);
    } catch (e) {
      onData((d) => applyCell(d, t.sessionId, t.student.studentCode, prev));
      toast('error', 'Không lưu được chuyên cần', apiError(e).message);
    }
  };

  const exportXlsx = async () => {
    if (!data) return;
    setExporting(true);
    try {
      const name = classAttendanceFileName(className);
      await downloadSheetsXlsx(classAttendanceSheets(data, tm.UserCode), name);
      toast('success', 'Đã xuất file Excel', name);
    } catch (e) {
      toast('error', 'Không xuất được file Excel', (e as Error).message);
    } finally {
      setExporting(false);
    }
  };

  if (error && !data) return <ErrorState title="Không tải được chuyên cần" message={error} onRetry={onRetry} />;
  if (!data) return <Loading text="Đang tổng hợp chuyên cần..." />;
  const sum = data.summary;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2.5 border-b border-line px-5 py-3">
        <Badge tone="muted" size="sm">
          <span className="num">{sum.sessions}</span> buổi
        </Badge>
        <Badge tone={sum.avgRate != null && sum.avgRate < 0.8 ? 'warn' : 'ok'} size="sm" title="Trung bình tỉ lệ chuyên cần của các thành viên">
          Tỉ lệ TB <span className="num">{fmtRate(sum.avgRate)}</span>
        </Badge>
        <button
          type="button"
          aria-pressed={atRiskOnly}
          onClick={() => setAtRiskOnly((x) => !x)}
          className={cx(
            'inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors',
            atRiskOnly ? 'border-crit/50 bg-crit/[0.1] text-crit' : 'border-line bg-surface2/60 text-muted hover:border-line-strong hover:text-ink',
          )}
          title="Chỉ hiện người cần chú ý (≥ 3 buổi và vắng ≥ 3 hoặc tỉ lệ < 80%)"
        >
          <AlertTriangle className="h-3.5 w-3.5" />
          Chỉ người cần chú ý
          <span className="num">{sum.atRisk}</span>
        </button>
        <div className="hidden items-center gap-2.5 text-2xs text-muted lg:flex">
          {CLASS_STATUSES.map((s) => (
            <span key={s} className="inline-flex items-center gap-1">
              <span className={cx('h-2.5 w-2.5 rounded-sm', CLASS_CELL_CLASS[s])} />
              {CLASS_STATUS_LABEL[s]}
            </span>
          ))}
          <span className="inline-flex items-center gap-1">
            <span className="relative h-2.5 w-2.5 rounded-sm bg-muted/40">
              <span className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-ink ring-1 ring-surface" />
            </span>
            Sửa tay
          </span>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <div className="relative w-56">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <input className="field pl-9" placeholder={`Tìm ${tm.userCode}, họ tên...`} value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Tìm trong bảng chuyên cần" />
          </div>
          <Button size="sm" icon={<FileSpreadsheet className="h-3.5 w-3.5" />} loading={exporting} onClick={() => void exportXlsx()} disabled={!data.students.length}>
            Xuất Excel
          </Button>
        </div>
      </div>
      {error && <p className="border-b border-line bg-warn/[0.06] px-5 py-2 text-xs text-warn">Không làm mới được: {error}. Đang hiển thị dữ liệu lần tải trước.</p>}
      {!data.sessions.length ? (
        <Empty icon={<CalendarCheck />} title={`Lớp chưa có ${tm.session} nào`}>
          Chọn lớp này khi bắt đầu {tm.session} để hệ thống ghi nhận chuyên cần theo danh sách lớp.
        </Empty>
      ) : !data.students.length ? (
        <Empty icon={<UserRound />} title={`Lớp chưa có ${tm.user} nào`} />
      ) : !visible.length ? (
        <Empty
          compact
          icon={<Search />}
          title="Không có dòng phù hợp"
          action={
            <Button
              size="sm"
              onClick={() => {
                setQuery('');
                setAtRiskOnly(false);
              }}
            >
              Xóa bộ lọc
            </Button>
          }
        />
      ) : (
        <div className="max-h-[640px] overflow-auto">
          <table className="border-separate border-spacing-0 text-sm">
            <thead className="sticky top-0 z-[2] bg-surface">
              <tr className="text-2xs text-muted">
                <th className="sticky left-0 z-[3] min-w-[250px] border-b border-line bg-surface px-4 py-2 text-left font-semibold">
                  {tm.UserCode} · Họ tên
                </th>
                {data.sessions.map((s) => (
                  <th key={s.id} className="num border-b border-line px-0.5 py-2 text-center font-medium" title={`${s.title} – ${fmtDateTime(s.startedAt)}`}>
                    {shortDate(s.startedAt)}
                    {/* Nhiều buổi cùng ngày → thêm giờ bắt đầu để phân biệt cột */}
                    {sameDayCount(data.sessions, s.startedAt) > 1 && (
                      <span className="block text-[10px] font-normal text-muted">{fmtTime(s.startedAt).slice(0, 5)}</span>
                    )}
                  </th>
                ))}
                <th className="border-b border-l border-line px-2 py-2 text-right font-semibold" title="Có mặt / Trễ / Vắng / Vắng có phép">
                  C · T · V · P
                </th>
                <th className="border-b border-line px-2 py-2 text-right font-semibold">Tỉ lệ</th>
                <th className="border-b border-line px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {visible.map((st) => (
                <tr key={st.studentCode} className="group">
                  <td className="sticky left-0 z-[1] border-b border-line bg-surface px-4 py-1.5 group-hover:bg-surface2">
                    <button type="button" className="block max-w-[260px] text-left" onClick={() => setProfile(st.studentCode)} title="Xem hồ sơ">
                      <span className="block truncate font-medium text-ink hover:text-accent hover:underline">{st.fullName}</span>
                      <span className="block font-mono text-2xs text-muted">{st.studentCode}</span>
                    </button>
                  </td>
                  {data.sessions.map((s) => {
                    const c = cellOf(st, s.id);
                    const status = c?.status ?? 'ABSENT';
                    const label = `${shortDate(s.startedAt)} ${s.title}`;
                    return (
                      <td key={s.id} className="border-b border-line px-0.5 py-1 text-center group-hover:bg-surface2">
                        <button
                          type="button"
                          disabled={readOnly}
                          onClick={(e) => setMenu({ student: st, sessionId: s.id, sessionLabel: label, anchor: e.currentTarget.getBoundingClientRect() })}
                          className={cx(
                            'relative grid h-6 w-7 place-items-center rounded text-2xs font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent',
                            readOnly ? 'cursor-default' : 'hover:ring-2 hover:ring-accent/60',
                            CLASS_CELL_CLASS[status],
                            !c && 'opacity-60',
                          )}
                          title={readOnly ? `${label}: ${cellText(c)}` : `${label}: ${cellText(c)} – bấm để đổi`}
                          aria-label={`${st.fullName}, ${label}: ${cellText(c)}`}
                        >
                          {CLASS_STATUS_SHORT[status]}
                          {c?.overridden && <span className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-ink ring-1 ring-surface" />}
                        </button>
                      </td>
                    );
                  })}
                  <td className="num whitespace-nowrap border-b border-l border-line px-2 py-1.5 text-right text-xs group-hover:bg-surface2">
                    <span className="text-ok">{st.present}</span> · <span className="text-warn">{st.late}</span> · <span className="text-crit">{st.absent}</span> ·{' '}
                    <span className="text-violet-500">{st.excused}</span>
                  </td>
                  <td className={cx('num border-b border-line px-2 py-1.5 text-right text-sm font-semibold group-hover:bg-surface2', st.atRisk && 'text-crit')}>{fmtRate(st.rate)}</td>
                  <td className="border-b border-line px-3 py-1.5 group-hover:bg-surface2">{st.atRisk && <AtRiskBadge />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {menu && !readOnly && <CellMenu key={`${menu.student.studentCode}:${menu.sessionId}`} target={menu} onClose={closeMenu} onSave={(s, n) => void save(menu, s, n)} />}
      <StudentProfileDrawer classId={classId} studentCode={profile} onClose={closeProfile} />
    </>
  );
}

/** Số buổi có cùng ngày (dd/MM) với `iso`. */
function sameDayCount(sessions: readonly { startedAt: string }[], iso: string): number {
  const d = shortDate(iso);
  return sessions.filter((x) => shortDate(x.startedAt) === d).length;
}
