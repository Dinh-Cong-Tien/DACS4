// v1.16 – Chấm tự động bài tập Java: tab "Chấm điểm" của chi tiết bài tập, ngăn chi tiết 1 bài, hộp "Cấu hình chấm"
// (trình sửa test + "Chạy lời giải mẫu") – docs/06 Mục 14, docs/03 Mục 20.
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Bug,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Code2,
  FileCode2,
  Hourglass,
  ListChecks,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Settings2,
  Sigma,
  Trash2,
  Trophy,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { api } from '../api/endpoints';
import { apiError } from '../api/http';
import { realtime } from '../api/realtime';
import type { GradeDetail, GradeRow, GradeTestResult, GradingCompareMode, GradingConfig, GradingEvent, GradingInfo, RunSolutionOutput, RunSolutionResult, SolutionFile, WorkspaceGrades } from '../api/types';
import { fmtDateTime } from '../lib/format';
import {
  COMPARE_MODE_HINT,
  COMPARE_MODE_LABEL,
  GRADING_LIMITS,
  applyGradeEvent,
  applyOutputsAsExpected,
  draftFromConfig,
  draftToConfig,
  fmtPassed,
  fmtScore,
  fmtScoreOf,
  gradeStatusView,
  guessJavaFileName,
  isGradePending,
  lineDiff,
  moveItem,
  newTest,
  outputsMatch,
  parseScoreInput,
  scoreTone,
  sortGradeRows,
  testStatusView,
  totalPoints,
  usableOutput,
  validateOverride,
  validateSolution,
  type GradingDraft,
  type TestDraft,
} from '../lib/grading';
import { useTerms } from '../store/termsStore';
import { Badge, Button, Callout, ConfirmDialog, Empty, ErrorState, IconButton, Loading, Modal, Segmented, StatCard, TONE_TEXT, Toggle, cx, toast } from './ui';

const RELOAD_MS = 1000;

// ---------------- Dữ liệu (20.1 + 20.4) + realtime ----------------

export interface WorkspaceGradingState {
  /** null = chưa biết, false = Server cũ (404 ở /grading) → ẩn tab Chấm điểm / Độ giống. */
  supported: boolean | null;
  info: GradingInfo | null;
  grades: WorkspaceGrades | null;
  error: string | null;
  /** computerId → bộ đếm thay đổi (ngăn chi tiết tải lại). */
  stamps: Record<number, number>;
  /** Tăng mỗi khi nhận `SIMILARITY_DONE`. */
  simStamp: number;
  reload: () => Promise<void>;
  reloadGrades: () => Promise<void>;
  setInfo: (i: GradingInfo) => void;
  applyRow: (r: GradeRow) => void;
}

/**
 * Tải `GET /workspaces/{id}/grading` + `/grades`; tải lại khi STOMP kết nối lại, khi số bài nộp đổi và (gom 1 s)
 * khi có sự kiện `/topic/workspaces/{id}/grading`. Topic chỉ đăng ký khi Server hỗ trợ (tránh lỗi với Server cũ).
 */
export function useWorkspaceGrading(wsId: number, enabled: boolean, submittedCount: number): WorkspaceGradingState {
  const [supported, setSupported] = useState<boolean | null>(null);
  const [info, setInfo] = useState<GradingInfo | null>(null);
  const [grades, setGrades] = useState<WorkspaceGrades | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stamps, setStamps] = useState<Record<number, number>>({});
  const [simStamp, setSimStamp] = useState(0);
  const seqInfo = useRef(0);
  const seqGrades = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const reloadGrades = useCallback(async () => {
    if (!Number.isFinite(wsId)) return;
    const my = ++seqGrades.current;
    try {
      const g = await api.workspaceGrades(wsId);
      if (my !== seqGrades.current) return;
      setGrades({ ...g, rows: sortGradeRows(g.rows ?? []) });
      setError(null);
    } catch (e) {
      if (my === seqGrades.current) setError(apiError(e).message);
    }
  }, [wsId]);

  const reload = useCallback(async () => {
    if (!Number.isFinite(wsId)) return;
    const my = ++seqInfo.current;
    try {
      const i = await api.workspaceGrading(wsId);
      if (my !== seqInfo.current) return;
      setInfo(i);
      setSupported(true);
      setError(null);
      await reloadGrades();
    } catch (e) {
      if (my !== seqInfo.current) return;
      const a = apiError(e);
      if (a.status === 404) {
        setSupported(false);
        setInfo(null);
      } else setError(a.message);
    }
  }, [wsId, reloadGrades]);

  useEffect(() => {
    seqInfo.current++;
    seqGrades.current++;
    setSupported(null);
    setInfo(null);
    setGrades(null);
    setError(null);
    setStamps({});
  }, [wsId]);

  useEffect(() => {
    if (!enabled) return;
    void reload();
    const off = realtime.onConnected(() => void reload());
    return () => {
      off();
    };
  }, [enabled, reload]);

  const schedule = useCallback(() => {
    if (timer.current) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      void reloadGrades();
    }, RELOAD_MS);
  }, [reloadGrades]);

  // Bài nộp mới / nộp lại → bảng chấm có thêm hàng.
  const prevCount = useRef<number | null>(null);
  useEffect(() => {
    const prev = prevCount.current;
    prevCount.current = submittedCount;
    if (!enabled || !supported || prev == null || prev === submittedCount) return;
    schedule();
  }, [enabled, supported, submittedCount, schedule]);

  useEffect(() => {
    if (!enabled || !supported) return;
    const off = realtime.subscribe(`/topic/workspaces/${wsId}/grading`, (ev: GradingEvent) => {
      if (ev?.workspaceId !== wsId) return;
      if (ev.type === 'SIMILARITY_DONE') {
        setSimStamp((s) => s + 1);
        return;
      }
      if (typeof ev.computerId !== 'number') return;
      const cid = ev.computerId;
      setGrades((g) => (g ? { ...g, rows: g.rows.map((r) => applyGradeEvent(r, ev)) } : g));
      setStamps((s) => ({ ...s, [cid]: (s[cid] ?? 0) + 1 }));
      schedule();
    });
    return () => {
      off();
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
    };
  }, [enabled, supported, wsId, schedule]);

  const applyRow = useCallback((r: GradeRow) => {
    setGrades((g) => (g ? { ...g, rows: g.rows.map((x) => (x.computerId === r.computerId ? { ...x, ...r } : x)) } : g));
    setStamps((s) => ({ ...s, [r.computerId]: (s[r.computerId] ?? 0) + 1 }));
  }, []);

  return { supported, info, grades, error, stamps, simStamp, reload, reloadGrades, setInfo, applyRow };
}

// ---------------- Thành phần nhỏ ----------------

export function GradeStatusBadge({ status, title }: { status: GradeRow['status']; title?: string }) {
  const v = gradeStatusView(status);
  return (
    <Badge size="sm" tone={v.tone} dot={isGradePending(status)} pulse={status === 'RUNNING'} title={title}>
      {v.label}
    </Badge>
  );
}

/** Điểm cuối: có sửa tay → biểu tượng bút + ghi chú (tooltip). */
export function FinalScore({ row }: { row: Pick<GradeRow, 'finalScore' | 'maxScore' | 'overrideScore' | 'overrideNote' | 'score'> }) {
  if (row.finalScore == null) return <span className="text-muted">—</span>;
  const overridden = row.overrideScore != null;
  return (
    <span
      className={cx('num inline-flex items-center gap-1 font-semibold', TONE_TEXT[scoreTone(row.finalScore, row.maxScore)])}
      title={overridden ? `Sửa tay${row.score != null ? ` (máy chấm ${fmtScore(row.score)})` : ''}${row.overrideNote ? `: ${row.overrideNote}` : ''}` : undefined}
    >
      {fmtScoreOf(row.finalScore, row.maxScore)}
      {overridden && <Pencil className="h-3 w-3 text-muted" aria-label="Điểm sửa tay" />}
    </span>
  );
}

function CodeBlock({ children, tone, className }: { children: ReactNode; tone?: 'crit'; className?: string }) {
  return (
    <pre
      className={cx(
        'max-h-72 overflow-auto whitespace-pre rounded-lg border px-3 py-2 font-mono text-xs leading-relaxed',
        tone === 'crit' ? 'border-crit/30 bg-crit/[0.05] text-ink' : 'border-line bg-surface2/60 text-ink/90',
        className,
      )}
    >
      {children}
    </pre>
  );
}

function ConfigSummary({ config }: { config: GradingConfig }) {
  return (
    <span className="text-xs text-muted">
      Thang điểm <b className="num text-ink">{fmtScore(config.maxScore)}</b> · {config.tests.length} test · so sánh {COMPARE_MODE_LABEL[config.compareMode].toLowerCase()} · tối đa{' '}
      <span className="num">{config.timeLimitMs}</span> ms/test · lớp main {config.mainClass ? <span className="font-mono text-ink/85">{config.mainClass}</span> : 'tự tìm'}
    </span>
  );
}

// ---------------- Tab "Chấm điểm" ----------------

export function GradingTab({ wsId, readOnly, state, submittedCount }: { wsId: number; readOnly: boolean; state: WorkspaceGradingState; submittedCount: number }) {
  const tm = useTerms();
  const { info, grades, error, reload } = state;
  const [open, setOpen] = useState<number | null>(null);
  const [configOpen, setConfigOpen] = useState(false);
  const [confirmAll, setConfirmAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const closeDrawer = useCallback(() => setOpen(null), []);

  if (!info || !grades) {
    return error ? <ErrorState title="Không tải được dữ liệu chấm điểm" message={error} onRetry={() => void reload()} className="m-4" /> : <Loading text="Đang tải dữ liệu chấm điểm..." />;
  }
  const config = info.config;
  const s = grades.summary;
  const rows = grades.rows;
  const openRow = open != null ? rows.find((r) => r.computerId === open) ?? null : null;

  const regradeAll = async () => {
    setBusy(true);
    try {
      const r = await api.regradeWorkspace(wsId);
      toast('success', 'Đã xếp hàng chấm lại', `${r.queued} bài nộp`);
      setConfirmAll(false);
      void state.reloadGrades();
    } catch (e) {
      toast('error', 'Không chấm lại được', apiError(e).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      {!info.javaAvailable && (
        <Callout tone="warn" icon={<AlertTriangle />} className="m-4 mb-0" title="Máy chủ không có Java (JDK) – chưa chấm tự động được">
          Cài JDK (có <span className="font-mono">javac</span> và <span className="font-mono">java</span>) trên máy chủ hoặc cấu hình đường dẫn rồi khởi động lại Server. Bài nộp vẫn được lưu bình thường.
        </Callout>
      )}

      <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-2.5">
        <div className="min-w-0 flex-1">
          {config ? (
            <ConfigSummary config={config} />
          ) : (
            <span className="text-xs text-muted">Bài tập chưa cấu hình chấm tự động.</span>
          )}
          {info.javaVersion && <span className="ml-2 text-2xs text-muted/80">· Java {info.javaVersion}</span>}
        </div>
        {!readOnly && (
          <>
            {config && (
              <Button
                icon={<RefreshCw className="h-4 w-4" />}
                disabled={!rows.length}
                title={!rows.length ? 'Chưa có bài nộp' : 'Chấm lại mọi bài đã nộp theo cấu hình hiện tại'}
                onClick={() => setConfirmAll(true)}
              >
                Chấm lại tất cả
              </Button>
            )}
            <Button variant={config ? 'secondary' : 'primary'} icon={<Settings2 className="h-4 w-4" />} onClick={() => setConfigOpen(true)}>
              Cấu hình chấm
            </Button>
          </>
        )}
      </div>

      {config && (
        <div className="grid grid-cols-2 gap-3 border-b border-line p-4 md:grid-cols-3 xl:grid-cols-5">
          <StatCard label="Đã chấm" icon={<ListChecks className="h-[18px] w-[18px]" />} tone={s.graded ? 'ok' : 'muted'} value={`${s.graded}/${rows.length}`} hint="Bài nộp đã có kết quả" />
          <StatCard label="Đang chờ" icon={<Hourglass className="h-[18px] w-[18px]" />} tone={s.queued ? 'info' : 'muted'} value={s.queued} hint={s.queued ? 'Đang chờ / đang chấm' : 'Không có bài chờ'} />
          <StatCard label="Lỗi biên dịch" icon={<Bug className="h-[18px] w-[18px]" />} tone={s.compileErrors ? 'crit' : 'muted'} value={s.compileErrors} />
          <StatCard label="Điểm trung bình" icon={<Sigma className="h-[18px] w-[18px]" />} tone="accent" value={s.avgScore != null ? fmtScore(s.avgScore) : '—'} hint={grades.maxScore != null ? `Thang ${fmtScore(grades.maxScore)}` : undefined} />
          <StatCard label="Đạt điểm tối đa" icon={<Trophy className="h-[18px] w-[18px]" />} tone={s.fullScore ? 'ok' : 'muted'} value={s.fullScore} />
        </div>
      )}

      {!rows.length ? (
        <Empty icon={<ClipboardCheck />} title="Chưa có bài nộp">
          {config ? 'Mỗi bài nộp được chấm tự động ngay khi về máy chủ.' : readOnly ? `${tm.Manager} phụ trách có thể cấu hình chấm tự động.` : 'Bấm “Cấu hình chấm” để thêm test – bài nộp sẽ được chấm tự động khi thu bài.'}
        </Empty>
      ) : (
        <div className="overflow-x-auto">
          <table className="table-base min-w-[980px]">
            <thead>
              <tr>
                <th className="w-32">Máy</th>
                <th className="w-56">Người làm</th>
                <th className="w-40">Trạng thái</th>
                <th className="w-24 text-right">Test đạt</th>
                <th className="w-28 text-right">Điểm máy chấm</th>
                <th className="w-28 text-right">Điểm cuối</th>
                <th>Chấm lúc</th>
                <th className="w-20" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.computerId} className="cursor-pointer" onClick={() => setOpen(r.computerId)}>
                  <td>
                    <Link to={`/computers/${r.computerId}`} onClick={(e) => e.stopPropagation()} className="text-sm font-medium text-ink transition hover:text-accent hover:underline">
                      {r.computerName}
                    </Link>
                  </td>
                  <td>
                    <div className="truncate text-sm font-medium">{r.studentName || <span className="font-normal text-muted">—</span>}</div>
                    {r.studentCode && r.studentCode !== 'UNKNOWN' && <div className="font-mono text-2xs text-muted">{r.studentCode}</div>}
                  </td>
                  <td>
                    <GradeStatusBadge status={r.status} />
                  </td>
                  <td className="num text-right">{fmtPassed(r.passed, r.total)}</td>
                  <td className="num text-right text-ink/85">{r.score != null ? fmtScore(r.score) : '—'}</td>
                  <td className="text-right">
                    <FinalScore row={r} />
                  </td>
                  <td className="num text-xs text-muted">{r.gradedAt ? fmtDateTime(r.gradedAt) : '—'}</td>
                  <td className="text-right">
                    <Button
                      size="xs"
                      variant="soft"
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpen(r.computerId);
                      }}
                    >
                      Xem
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <GradeDrawer
        wsId={wsId}
        computerId={open}
        row={openRow}
        stamp={open != null ? state.stamps[open] ?? 0 : 0}
        readOnly={readOnly}
        canRegrade={!!config}
        compareMode={config?.compareMode ?? 'LINES'}
        onClose={closeDrawer}
        onRow={state.applyRow}
      />

      {!readOnly && (
        <GradingConfigDialog
          open={configOpen}
          wsId={wsId}
          info={info}
          submittedCount={Math.max(submittedCount, rows.length)}
          onClose={() => setConfigOpen(false)}
          onSaved={(i) => {
            state.setInfo(i);
            setConfigOpen(false);
            void state.reloadGrades();
          }}
        />
      )}

      <ConfirmDialog open={confirmAll} title="Chấm lại tất cả?" confirmText="Chấm lại tất cả" loading={busy} onCancel={() => setConfirmAll(false)} onConfirm={() => void regradeAll()}>
        Chấm lại <b>{rows.length}</b> bài đã nộp theo cấu hình chấm hiện tại. Điểm sửa tay được giữ nguyên.
      </ConfirmDialog>
    </div>
  );
}

// ---------------- Ngăn chi tiết 1 bài (20.5) ----------------

function GradeDrawer({
  wsId,
  computerId,
  row,
  stamp,
  readOnly,
  canRegrade,
  compareMode,
  onClose,
  onRow,
}: {
  wsId: number;
  computerId: number | null;
  row: GradeRow | null;
  stamp: number;
  readOnly: boolean;
  canRegrade: boolean;
  compareMode: GradingCompareMode;
  onClose: () => void;
  onRow: (r: GradeRow) => void;
}) {
  const tm = useTerms();
  const [d, setD] = useState<GradeDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);

  const load = useCallback(async () => {
    if (computerId == null) return;
    const my = ++seq.current;
    try {
      const x = await api.workspaceGrade(wsId, computerId);
      if (my !== seq.current) return;
      setD(x);
      setErr(null);
    } catch (e) {
      if (my !== seq.current) return;
      const a = apiError(e);
      setErr(a.status === 404 ? 'Máy này chưa nộp bài.' : a.message);
    }
  }, [wsId, computerId]);

  useEffect(() => {
    seq.current++;
    setD(null);
    setErr(null);
    if (computerId != null) void load();
  }, [computerId, load]);

  // Trạng thái chấm của bài này đổi (topic grading / sửa tay) → tải lại (gom 1 s).
  const firstStamp = useRef(stamp);
  useEffect(() => {
    firstStamp.current = stamp;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [computerId]);
  useEffect(() => {
    if (computerId == null || stamp === firstStamp.current) return;
    const t = setTimeout(() => void load(), RELOAD_MS);
    return () => {
      clearTimeout(t);
    };
  }, [stamp, computerId, load]);

  // Esc đóng ngăn – trừ khi hộp thoại / thành phần khác đã xử lý phím này.
  useEffect(() => {
    if (computerId == null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [computerId, onClose]);

  if (computerId == null) return null;
  const head = d ?? row;

  const regrade = async () => {
    setBusy(true);
    try {
      await api.regradeWorkspace(wsId, [computerId]);
      toast('success', 'Đã xếp hàng chấm lại', head?.computerName);
      if (row) onRow({ ...row, status: 'QUEUED' });
    } catch (e) {
      toast('error', 'Không chấm lại được', apiError(e).message);
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-40" role="dialog" aria-modal="false" aria-label={`Kết quả chấm ${head?.computerName ?? ''}`}>
      <div className="absolute inset-0 bg-black/30" onMouseDown={onClose} />
      <aside className="card absolute bottom-0 right-0 top-0 flex w-[720px] max-w-[96vw] animate-slideRight flex-col rounded-none border-y-0 border-r-0 shadow-pop">
        <header className="flex items-center gap-3 border-b border-line px-4 py-3">
          <span className="grid h-8 w-8 place-items-center rounded-lg border border-line bg-surface2 text-accent">
            <ClipboardCheck className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-sm font-semibold">
              {head?.computerName ?? `Máy #${computerId}`}
              {head?.studentName && <span className="font-normal text-muted"> · {head.studentName}</span>}
            </h2>
            <p className="truncate text-xs text-muted">
              {head?.studentCode && head.studentCode !== 'UNKNOWN' && (
                <>
                  {tm.UserCode} <span className="font-mono">{head.studentCode}</span> ·{' '}
                </>
              )}
              {head?.submittedAt ? `Nộp lúc ${fmtDateTime(head.submittedAt)}` : 'Bài nộp'}
            </p>
          </div>
          {!readOnly && canRegrade && (
            <Button size="sm" icon={<RefreshCw className="h-3.5 w-3.5" />} loading={busy} onClick={() => void regrade()}>
              Chấm lại bài này
            </Button>
          )}
          <IconButton onClick={onClose} aria-label="Đóng" title="Đóng (Esc)">
            <X className="h-4 w-4" />
          </IconButton>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          {err ? (
            <ErrorState title="Không tải được kết quả chấm" message={err} onRetry={() => void load()} />
          ) : !d ? (
            <Loading text="Đang tải kết quả chấm..." />
          ) : (
            <div className="space-y-5">
              <section className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border border-line bg-surface2/50 p-3">
                <div>
                  <div className="text-2xs text-muted">Trạng thái</div>
                  <div className="mt-1">
                    <GradeStatusBadge status={d.status} />
                  </div>
                </div>
                <div>
                  <div className="text-2xs text-muted">Test đạt</div>
                  <div className="num mt-0.5 text-lg font-semibold">{fmtPassed(d.passed, d.total)}</div>
                </div>
                <div>
                  <div className="text-2xs text-muted">Điểm máy chấm</div>
                  <div className="num mt-0.5 text-lg font-semibold">{fmtScoreOf(d.score, d.maxScore)}</div>
                </div>
                <div>
                  <div className="text-2xs text-muted">Điểm cuối</div>
                  <div className="mt-0.5 text-lg">
                    <FinalScore row={d} />
                  </div>
                </div>
                <div className="min-w-0">
                  <div className="text-2xs text-muted">Lớp main</div>
                  <div className="mt-0.5 truncate font-mono text-sm">{d.mainClass ?? '—'}</div>
                </div>
                {d.gradedAt && <div className="ml-auto self-end text-2xs text-muted">Chấm lúc {fmtDateTime(d.gradedAt)}</div>}
              </section>

              {d.compileOutput && (
                <section>
                  <h3 className="mb-2 text-xs font-semibold text-ink">{d.status === 'COMPILE_ERROR' ? 'Lỗi biên dịch' : d.status === 'ERROR' ? 'Thông báo lỗi' : 'Thông báo biên dịch'}</h3>
                  <CodeBlock tone={d.status === 'COMPILE_ERROR' || d.status === 'ERROR' ? 'crit' : undefined}>{d.compileOutput}</CodeBlock>
                </section>
              )}
              {d.status === 'NO_SOURCE' && <Callout tone="warn" icon={<FileCode2 />}>Bài nộp không có file .java nào.</Callout>}

              <section>
                <h3 className="mb-2 text-xs font-semibold text-ink">Từng test</h3>
                {!d.results?.length ? (
                  <p className="text-xs text-muted">{isGradePending(d.status) ? 'Đang chờ chấm...' : 'Chưa có kết quả test.'}</p>
                ) : (
                  <div className="space-y-1.5">
                    {d.results.map((t, i) => (
                      <TestResultItem key={`${i}-${t.name}`} t={t} index={i} compareMode={compareMode} />
                    ))}
                  </div>
                )}
              </section>

              <OverrideForm key={computerId} wsId={wsId} d={d} readOnly={readOnly} onSaved={(r) => {
                onRow(r);
                setD((cur) => (cur ? { ...cur, ...r } : cur));
              }} />
            </div>
          )}
        </div>
      </aside>
    </div>,
    document.body,
  );
}

function TestResultItem({ t, index, compareMode }: { t: GradeTestResult; index: number; compareMode: GradingCompareMode }) {
  const [open, setOpen] = useState(false);
  const v = testStatusView(t.status);
  const diff = useMemo(() => (open ? lineDiff(t.expected, t.actual, compareMode) : null), [open, t.expected, t.actual, compareMode]);
  return (
    <div className="rounded-lg border border-line">
      <button type="button" className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-surface2/60" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {open ? <ChevronDown className="h-3.5 w-3.5 text-muted" /> : <ChevronRight className="h-3.5 w-3.5 text-muted" />}
        <span className="num w-6 text-2xs text-muted">#{index + 1}</span>
        <span className="min-w-0 flex-1 truncate font-medium">
          {t.name}
          {t.hidden && <span className="ml-1.5 text-2xs font-normal text-muted">(ẩn)</span>}
        </span>
        <Badge size="sm" tone={v.tone}>
          {v.label}
        </Badge>
        <span className="num w-16 text-right text-xs text-muted">{t.timeMs != null ? `${t.timeMs} ms` : '—'}</span>
        <span className="num w-14 text-right text-xs">
          {t.earned != null ? fmtScore(t.earned) : '—'}/{t.points != null ? fmtScore(t.points) : '—'}
        </span>
      </button>
      {open && diff && (
        <div className="space-y-2 border-t border-line px-3 py-2.5">
          {t.input != null && (
            <div>
              <div className="mb-1 text-2xs font-medium text-muted">Dữ liệu vào</div>
              <CodeBlock className="max-h-40">{t.input || <span className="text-muted">(trống)</span>}</CodeBlock>
            </div>
          )}
          <div className="grid gap-2 md:grid-cols-2">
            <DiffPane title="Mong đợi" lines={diff.expected} empty={t.expected == null ? '(không có)' : '(trống)'} />
            <DiffPane title="Thực tế" lines={diff.actual} empty="(không in gì)" />
          </div>
          {!diff.same && <p className="text-2xs text-muted">Dòng tô màu là dòng khác nhau giữa kết quả mong đợi và thực tế.</p>}
          {t.stderr && (
            <div>
              <div className="mb-1 text-2xs font-medium text-muted">stderr</div>
              <CodeBlock tone="crit" className="max-h-40">
                {t.stderr}
              </CodeBlock>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function DiffPane({ title, lines, empty }: { title: string; lines: { n: number; text: string; diff: boolean }[]; empty: string }) {
  return (
    <div className="min-w-0">
      <div className="mb-1 text-2xs font-medium text-muted">{title}</div>
      <div className="max-h-60 overflow-auto rounded-lg border border-line bg-surface2/60 py-1 font-mono text-xs leading-relaxed">
        {!lines.length ? (
          <div className="px-3 text-muted">{empty}</div>
        ) : (
          lines.map((l) => (
            <div key={l.n} className={cx('flex whitespace-pre', l.diff && 'bg-crit/[0.12]')}>
              <span className="num w-8 shrink-0 select-none pr-2 text-right text-muted/70">{l.n}</span>
              <span className="pr-3">{l.text || ' '}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function OverrideForm({ wsId, d, readOnly, onSaved }: { wsId: number; d: GradeDetail; readOnly: boolean; onSaved: (r: GradeRow) => void }) {
  const [score, setScore] = useState(d.overrideScore != null ? fmtScore(d.overrideScore) : '');
  const [note, setNote] = useState(d.overrideNote ?? '');
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState<'save' | 'clear' | null>(null);
  const max = GRADING_LIMITS.overrideNoteMax;

  if (readOnly) {
    if (d.overrideScore == null) return null;
    return (
      <section className="rounded-xl border border-line p-3">
        <h3 className="mb-1 text-xs font-semibold text-ink">Sửa điểm tay</h3>
        <div className="text-sm">
          <span className="num font-semibold">{fmtScoreOf(d.overrideScore, d.maxScore)}</span>
          {d.overrideBy != null && <span className="ml-2 text-2xs text-muted">bởi {String(d.overrideBy)}</span>}
        </div>
        {d.overrideNote && <p className="mt-1 whitespace-pre-wrap text-xs text-ink/85">{d.overrideNote}</p>}
      </section>
    );
  }

  const save = async (clear: boolean) => {
    if (!clear) {
      const v = validateOverride(score, note, d.maxScore);
      setErr(v);
      if (v) return;
    }
    setSaving(clear ? 'clear' : 'save');
    try {
      const value = clear ? null : (parseScoreInput(score) as number);
      const r = await api.overrideGrade(wsId, d.computerId, value, clear ? null : note.trim() || null);
      if (clear) {
        setScore('');
        setNote('');
      }
      setErr(null);
      onSaved(r);
      toast('success', clear ? 'Đã bỏ sửa tay' : 'Đã lưu điểm sửa tay', `${d.computerName} · điểm cuối ${fmtScoreOf(r.finalScore, r.maxScore)}`);
    } catch (e) {
      setErr(apiError(e).message);
    } finally {
      setSaving(null);
    }
  };

  return (
    <section className="rounded-xl border border-line p-3">
      <div className="mb-2 flex items-center gap-2">
        <h3 className="text-xs font-semibold text-ink">Sửa điểm tay</h3>
        {d.overrideScore != null && (
          <Badge size="sm" tone="info" icon={<Pencil className="h-3 w-3" />}>
            Đang dùng điểm sửa tay
          </Badge>
        )}
      </div>
      <div className="flex flex-wrap items-start gap-3">
        <div className="w-32">
          <label className="label" htmlFor="ov-score">
            Điểm (0–{fmtScore(d.maxScore)})
          </label>
          <input id="ov-score" className="field num" inputMode="decimal" value={score} onChange={(e) => setScore(e.target.value)} placeholder={d.score != null ? fmtScore(d.score) : ''} />
        </div>
        <div className="min-w-[240px] flex-1">
          <label className="label" htmlFor="ov-note">
            Ghi chú
          </label>
          <textarea id="ov-note" className="field resize-y" rows={2} maxLength={max} value={note} onChange={(e) => setNote(e.target.value.slice(0, max))} placeholder="Lý do sửa điểm (không bắt buộc)" />
          <div className="num mt-0.5 text-right text-2xs text-muted">
            {note.length}/{max}
          </div>
        </div>
      </div>
      {err && <p className="mt-1 text-xs text-crit">{err}</p>}
      <div className="mt-1 flex justify-end gap-2">
        {d.overrideScore != null && (
          <Button size="sm" variant="ghost" loading={saving === 'clear'} disabled={saving != null} onClick={() => void save(true)}>
            Bỏ sửa tay
          </Button>
        )}
        <Button size="sm" variant="primary" loading={saving === 'save'} disabled={saving != null} onClick={() => void save(false)}>
          Lưu điểm
        </Button>
      </div>
    </section>
  );
}

// ---------------- Trình sửa cấu hình (dùng chung: hộp "Cấu hình chấm" + hộp tạo bài tập) ----------------

export function GradingConfigEditor({
  draft,
  onChange,
  disabled,
  outputs,
}: {
  draft: GradingDraft;
  onChange: (d: GradingDraft) => void;
  disabled?: boolean;
  /** Đầu ra lời giải mẫu đã ghép theo test (cùng thứ tự `draft.tests`) – hiện dưới từng test. */
  outputs?: (RunSolutionOutput | null | undefined)[];
}) {
  const set = (p: Partial<GradingDraft>) => onChange({ ...draft, ...p });
  const setTest = (i: number, p: Partial<TestDraft>) => set({ tests: draft.tests.map((t, j) => (j === i ? { ...t, ...p } : t)) });
  const L = GRADING_LIMITS;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div>
          <label className="label" htmlFor="g-max">
            Điểm tối đa
          </label>
          <input id="g-max" className="input num" inputMode="decimal" disabled={disabled} value={draft.maxScore} onChange={(e) => set({ maxScore: e.target.value })} />
        </div>
        <div>
          <label className="label" htmlFor="g-time">
            Thời gian mỗi test (ms)
          </label>
          <input id="g-time" className="input num" type="number" min={L.timeMin} max={L.timeMax} step={100} disabled={disabled} value={draft.timeLimitMs} onChange={(e) => set({ timeLimitMs: e.target.value })} />
        </div>
        <div className="col-span-2">
          <label className="label" htmlFor="g-main">
            Lớp main
          </label>
          <input id="g-main" className="input font-mono" disabled={disabled} value={draft.mainClass} onChange={(e) => set({ mainClass: e.target.value })} placeholder="Để trống = tự tìm (ưu tiên lớp Main)" />
        </div>
      </div>
      <div>
        <div className="label">Cách so sánh đầu ra</div>
        <Segmented<GradingCompareMode>
          label="Cách so sánh đầu ra"
          value={draft.compareMode}
          onChange={(m) => !disabled && set({ compareMode: m })}
          items={(['LINES', 'TOKENS', 'EXACT'] as const).map((k) => ({ key: k, label: COMPARE_MODE_LABEL[k], title: COMPARE_MODE_HINT[k] }))}
        />
        <p className="mt-1 text-xs text-muted">{COMPARE_MODE_HINT[draft.compareMode]}</p>
      </div>

      <div>
        <div className="mb-2 flex items-center gap-2">
          <span className="text-sm font-semibold">Danh sách test</span>
          <span className="num text-xs text-muted">
            {draft.tests.length}/{L.testsMax} · tổng {totalPoints(draft.tests)} điểm test (quy về thang điểm tối đa)
          </span>
          <Button
            size="sm"
            className="ml-auto"
            icon={<Plus className="h-3.5 w-3.5" />}
            disabled={disabled || draft.tests.length >= L.testsMax}
            onClick={() => set({ tests: [...draft.tests, newTest(draft.tests.length)] })}
          >
            Thêm test
          </Button>
        </div>
        <div className="space-y-2.5">
          {draft.tests.map((t, i) => (
            <div key={t.key} className="rounded-lg border border-line bg-surface2/30 p-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="num w-7 text-xs text-muted">#{i + 1}</span>
                <input className="field !w-auto min-w-[200px] flex-1" aria-label={`Tên test ${i + 1}`} maxLength={L.nameMax} disabled={disabled} value={t.name} onChange={(e) => setTest(i, { name: e.target.value })} placeholder="Tên test" />
                <label className="flex items-center gap-1.5 text-xs text-muted">
                  Điểm
                  <input className="field num !w-16" aria-label={`Điểm test ${i + 1}`} inputMode="numeric" disabled={disabled} value={t.points} onChange={(e) => setTest(i, { points: e.target.value })} />
                </label>
                <Toggle checked={t.hidden} disabled={disabled} onChange={(v) => setTest(i, { hidden: v })}>
                  <span className="text-xs">Ẩn</span>
                </Toggle>
                <div className="ml-auto flex items-center">
                  <IconButton aria-label="Lên" title="Lên" disabled={disabled || i === 0} onClick={() => set({ tests: moveItem(draft.tests, i, -1) })}>
                    <ArrowUp className="h-3.5 w-3.5" />
                  </IconButton>
                  <IconButton aria-label="Xuống" title="Xuống" disabled={disabled || i === draft.tests.length - 1} onClick={() => set({ tests: moveItem(draft.tests, i, 1) })}>
                    <ArrowDown className="h-3.5 w-3.5" />
                  </IconButton>
                  <IconButton aria-label="Xóa test" title="Xóa test" disabled={disabled || draft.tests.length <= 1} onClick={() => set({ tests: draft.tests.filter((_, j) => j !== i) })}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </IconButton>
                </div>
              </div>
              <div className="mt-2 grid gap-2 md:grid-cols-2">
                <div>
                  <div className="mb-0.5 text-2xs font-medium text-muted">Dữ liệu vào (stdin)</div>
                  <textarea className="field resize-y font-mono text-xs" rows={3} spellCheck={false} disabled={disabled} value={t.input} onChange={(e) => setTest(i, { input: e.target.value })} aria-label={`Dữ liệu vào test ${i + 1}`} />
                </div>
                <div>
                  <div className="mb-0.5 text-2xs font-medium text-muted">Kết quả mong đợi (stdout)</div>
                  <textarea className="field resize-y font-mono text-xs" rows={3} spellCheck={false} disabled={disabled} value={t.expected} onChange={(e) => setTest(i, { expected: e.target.value })} aria-label={`Kết quả mong đợi test ${i + 1}`} />
                </div>
              </div>
              {outputs?.[i] && <SolutionOutputRow o={outputs[i]!} test={t} mode={draft.compareMode} onUse={disabled ? undefined : () => onChange({ ...draft, tests: applyOutputsAsExpected(draft.tests, outputs, i) })} />}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function SolutionOutputRow({ o, test, mode, onUse }: { o: RunSolutionOutput; test: TestDraft; mode: GradingCompareMode; onUse?: () => void }) {
  const v = testStatusView(o.status);
  const same = o.actual != null && outputsMatch(test.expected, o.actual, mode);
  return (
    <div className="mt-2 rounded-md border border-dashed border-accent/40 bg-accent/[0.04] p-2">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Wand2 className="h-3.5 w-3.5 text-accent" />
        <span className="font-medium">Lời giải mẫu:</span>
        <Badge size="sm" tone={v.tone}>
          {v.label}
        </Badge>
        {o.timeMs != null && <span className="num text-muted">{o.timeMs} ms</span>}
        {same && <span className="text-ok">Trùng kết quả mong đợi</span>}
        {onUse && usableOutput(o) && !same && (
          <Button size="xs" variant="soft" className="ml-auto" onClick={onUse}>
            Dùng làm kết quả mong đợi
          </Button>
        )}
      </div>
      {o.actual != null && <CodeBlock className="mt-1.5 max-h-32">{o.actual || '(không in gì)'}</CodeBlock>}
      {o.stderr && (
        <CodeBlock tone="crit" className="mt-1.5 max-h-24">
          {o.stderr}
        </CodeBlock>
      )}
    </div>
  );
}

// ---------------- Chạy lời giải mẫu (20.3) ----------------

type SolutionMode = 'paste' | 'files';

function SolutionRunner({
  wsId,
  draft,
  onResult,
}: {
  wsId: number;
  draft: GradingDraft;
  onResult: (r: RunSolutionResult | null, keys: string[]) => void;
}) {
  const [mode, setMode] = useState<SolutionMode>('paste');
  const [code, setCode] = useState('');
  const [files, setFiles] = useState<SolutionFile[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<RunSolutionResult | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const pickFiles = async (list: FileList | null) => {
    if (!list?.length) return;
    try {
      const read = await Promise.all([...list].map(async (f) => ({ path: f.name, content: await f.text() })));
      setFiles(read);
      setErr(null);
    } catch {
      setErr('Không đọc được file đã chọn.');
    }
  };

  const run = async () => {
    const v = validateSolution(mode === 'files' ? { files } : { code });
    if (v) {
      setErr(v);
      return;
    }
    const c = draftToConfig(draft);
    if (!c.config) {
      setErr(`Sửa cấu hình trước khi chạy: ${c.errors[0]}`);
      return;
    }
    setErr(null);
    setRunning(true);
    try {
      const body = mode === 'files' ? { files, config: c.config } : { code, config: c.config };
      const r = await api.runSolution(wsId, body);
      setResult(r);
      onResult(r, draft.tests.map((t) => t.key));
    } catch (e) {
      setErr(apiError(e).message);
    } finally {
      setRunning(false);
    }
  };

  return (
    <section className="rounded-xl border border-line p-3">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <Code2 className="h-4 w-4 text-accent" />
        <h3 className="text-sm font-semibold">Lời giải mẫu</h3>
        <span className="text-xs text-muted">Chạy lời giải của bạn với dữ liệu vào của từng test để điền kết quả mong đợi (không lưu lời giải).</span>
      </div>
      <Segmented<SolutionMode>
        label="Nguồn lời giải"
        value={mode}
        onChange={setMode}
        items={[
          { key: 'paste', label: 'Dán code' },
          { key: 'files', label: 'Chọn file .java' },
        ]}
      />
      {mode === 'paste' ? (
        <div className="mt-2">
          <textarea className="field resize-y font-mono text-xs" rows={8} spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} placeholder={'public class Main {\n    public static void main(String[] args) { ... }\n}'} aria-label="Code lời giải mẫu" />
          {code.trim() && <p className="mt-0.5 text-2xs text-muted">Tên file: {guessJavaFileName(code)}</p>}
        </div>
      ) : (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input ref={fileRef} type="file" multiple accept=".java" className="hidden" onChange={(e) => void pickFiles(e.target.files).finally(() => (e.target.value = ''))} />
          <Button size="sm" icon={<Upload className="h-3.5 w-3.5" />} onClick={() => fileRef.current?.click()}>
            Chọn file .java
          </Button>
          <span className="text-xs text-muted">{files.length ? files.map((f) => f.path).join(', ') : `Tối đa ${GRADING_LIMITS.solutionFilesMax} file, tổng 200 KB`}</span>
        </div>
      )}
      {err && <p className="mt-2 text-xs text-crit">{err}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button size="sm" variant="primary" icon={<Play className="h-3.5 w-3.5 fill-current" />} loading={running} onClick={() => void run()}>
          Chạy lời giải mẫu
        </Button>
        {running && <span className="text-xs text-muted">Đang biên dịch và chạy (tối đa 60 giây)...</span>}
        {result && !running && (
          <span className={cx('text-xs', result.compileOk ? 'text-ok' : 'text-crit')}>
            {result.compileOk ? `Biên dịch thành công${result.mainClass ? ` · lớp main ${result.mainClass}` : ''} – kết quả hiện dưới từng test.` : 'Lỗi biên dịch'}
          </span>
        )}
      </div>
      {result && !result.compileOk && result.compileOutput && (
        <CodeBlock tone="crit" className="mt-2">
          {result.compileOutput}
        </CodeBlock>
      )}
    </section>
  );
}

// ---------------- Hộp "Cấu hình chấm" (20.2) ----------------

export function GradingConfigDialog({
  open,
  wsId,
  info,
  submittedCount,
  onClose,
  onSaved,
}: {
  open: boolean;
  wsId: number;
  info: GradingInfo;
  submittedCount: number;
  onClose: () => void;
  onSaved: (i: GradingInfo) => void;
}) {
  const [draft, setDraft] = useState<GradingDraft>(() => draftFromConfig(info.config));
  const [errors, setErrors] = useState<string[]>([]);
  const [serverErr, setServerErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [ask, setAsk] = useState<{ config: GradingConfig | null } | null>(null);
  const [run, setRun] = useState<{ result: RunSolutionResult; keys: string[] } | null>(null);

  // Mỗi lần mở: nạp lại cấu hình đang lưu.
  useEffect(() => {
    if (!open) return;
    setDraft(draftFromConfig(info.config));
    setErrors([]);
    setServerErr(null);
    setAsk(null);
    setRun(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const aligned = useMemo(() => {
    if (!run?.result.compileOk) return undefined;
    return draft.tests.map((t) => {
      const i = run.keys.indexOf(t.key);
      return i >= 0 ? run.result.outputs[i] ?? null : null;
    });
  }, [run, draft.tests]);
  const usableCount = aligned ? aligned.filter((o) => o && usableOutput(o)).length : 0;

  const save = async (config: GradingConfig | null, regrade: boolean) => {
    setSaving(true);
    setServerErr(null);
    try {
      const i = await api.saveWorkspaceGrading(wsId, config, regrade);
      toast('success', config ? 'Đã lưu cấu hình chấm' : 'Đã tắt chấm tự động', regrade ? 'Đang chấm lại các bài đã nộp' : undefined);
      setAsk(null);
      onSaved(i);
    } catch (e) {
      setAsk(null);
      setServerErr(apiError(e).message);
    } finally {
      setSaving(false);
    }
  };

  const submit = () => {
    const r = draftToConfig(draft);
    setErrors(r.errors);
    if (!r.config) return;
    if (submittedCount > 0) setAsk({ config: r.config });
    else void save(r.config, false);
  };

  return (
    <>
      <Modal
        open={open}
        onClose={() => !saving && onClose()}
        dismissable={!saving}
        title="Cấu hình chấm"
        icon={<Settings2 />}
        subtitle="Chấm tự động bài nộp Java bằng các test dữ liệu vào / kết quả mong đợi"
        width="max-w-5xl"
        footer={
          <>
            {info.config && (
              <Button variant="danger-outline" className="mr-auto" disabled={saving} onClick={() => setAsk({ config: null })}>
                Tắt chấm tự động
              </Button>
            )}
            <Button onClick={onClose} disabled={saving}>
              Hủy
            </Button>
            <Button variant="primary" loading={saving && !ask} onClick={submit}>
              Lưu cấu hình
            </Button>
          </>
        }
      >
        {!info.javaAvailable && (
          <Callout tone="warn" icon={<AlertTriangle />} className="mb-3">
            Máy chủ không có Java (JDK) – vẫn lưu được cấu hình nhưng chưa chấm / chạy lời giải mẫu được.
          </Callout>
        )}
        <GradingConfigEditor draft={draft} onChange={setDraft} disabled={saving} outputs={aligned} />
        <div className="mt-4">
          <SolutionRunner wsId={wsId} draft={draft} onResult={(result, keys) => setRun(result ? { result, keys } : null)} />
          {aligned && usableCount > 0 && (
            <div className="mt-2 flex justify-end">
              <Button size="sm" variant="soft" icon={<Wand2 className="h-3.5 w-3.5" />} onClick={() => setDraft((d) => ({ ...d, tests: applyOutputsAsExpected(d.tests, aligned) }))}>
                Dùng tất cả làm kết quả mong đợi
              </Button>
            </div>
          )}
        </div>
        {(errors.length > 0 || serverErr) && (
          <Callout tone="crit" icon={<AlertTriangle />} className="mt-4" title="Chưa lưu được cấu hình">
            <ul className="list-disc space-y-0.5 pl-4 text-xs">
              {errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
              {serverErr && <li>{serverErr}</li>}
            </ul>
          </Callout>
        )}
      </Modal>

      <Modal
        open={!!ask}
        onClose={() => !saving && setAsk(null)}
        dismissable={!saving}
        title={ask?.config ? 'Chấm lại bài đã nộp?' : 'Tắt chấm tự động?'}
        icon={<RefreshCw />}
        width="max-w-md"
        footer={
          ask?.config ? (
            <>
              <Button onClick={() => setAsk(null)} disabled={saving}>
                Hủy
              </Button>
              <Button disabled={saving} onClick={() => void save(ask.config, false)}>
                Chỉ lưu
              </Button>
              <Button variant="primary" loading={saving} onClick={() => void save(ask.config, true)}>
                Lưu và chấm lại
              </Button>
            </>
          ) : (
            <>
              <Button onClick={() => setAsk(null)} disabled={saving}>
                Hủy
              </Button>
              <Button variant="danger" loading={saving} onClick={() => void save(null, false)}>
                Tắt chấm tự động
              </Button>
            </>
          )
        }
      >
        <p className="text-sm leading-relaxed text-muted">
          {ask?.config ? (
            <>
              Đã có <b className="text-ink">{submittedCount}</b> bài nộp được chấm theo cấu hình cũ. Chấm lại tất cả theo cấu hình mới? Điểm sửa tay được giữ nguyên.
            </>
          ) : (
            'Bài nộp mới sẽ không được chấm tự động nữa. Kết quả đã chấm vẫn được giữ.'
          )}
        </p>
      </Modal>
    </>
  );
}
