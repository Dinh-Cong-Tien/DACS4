// v1.15 – Chống gian lận: tab "Giám sát gian lận" của chi tiết bài thi + ngăn chi tiết 1 người (docs/06 Mục 13, docs/03 Mục 19).
import {
  AppWindow,
  Ban,
  Boxes,
  Camera,
  CheckCircle2,
  Gavel,
  Images,
  Monitor,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  ShieldQuestion,
  Usb,
  WifiOff,
  X,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { api } from '../api/endpoints';
import { apiError } from '../api/http';
import { realtime } from '../api/realtime';
import type {
  ExamIntegrity,
  ExamStatus,
  IntegrityDetail,
  IntegrityEvent,
  IntegrityStudent,
  IntegrityVerdict,
  ReviewStatus,
  RiskLevel,
  ViolationType,
} from '../api/types';
import { fmtDateTime, fmtTime, VIOLATION_LABEL } from '../lib/format';
import {
  RISK_CLASS,
  RISK_LEVEL_LABEL,
  REVIEW_LABEL,
  VERDICT_LABEL,
  VERDICT_TONE,
  captureSummary,
  countChips,
  evidenceList,
  filterStudents,
  fmtOffset,
  scoringNote,
  upsertStudent,
  violationDetailText,
} from '../lib/integrity';
import { useTerms } from '../store/termsStore';
import { EvidenceCache, EvidenceLightbox, EvidenceThumb } from './EvidenceViewer';
import { Badge, Button, cx, Empty, ErrorState, IconButton, Loading, Segmented, StatCard, Toggle, toast } from './ui';

const RELOAD_MS = 1500;

// ---------------- Dữ liệu tab (19.1) + realtime ----------------

export interface ExamIntegrityState {
  data: ExamIntegrity | null;
  /** null = chưa biết, false = Server cũ (404) → ẩn tab. */
  supported: boolean | null;
  error: string | null;
  /** computerId → bộ đếm thay đổi (alerts / evidence / integrity) – ngăn chi tiết tải lại khi đổi. */
  stamps: Record<number, number>;
  reload: () => Promise<void>;
  applyStudent: (s: IntegrityStudent) => void;
}

/**
 * Tải `GET /exams/{id}/integrity` khi `enabled`, tải lại khi STOMP kết nối lại và (gom ≥ 1,5 s) khi có
 * alerts / evidence / integrity của ca thi. Topic mới chỉ đăng ký sau khi Server xác nhận hỗ trợ (tránh lỗi với Server cũ).
 */
export function useExamIntegrity(examId: number, enabled: boolean): ExamIntegrityState {
  const [data, setData] = useState<ExamIntegrity | null>(null);
  const [supported, setSupported] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stamps, setStamps] = useState<Record<number, number>>({});
  const seq = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const reload = useCallback(async () => {
    if (!Number.isFinite(examId)) return;
    const my = ++seq.current;
    try {
      const d = await api.examIntegrity(examId);
      if (my !== seq.current) return;
      setData(d);
      setSupported(true);
      setError(null);
    } catch (e) {
      if (my !== seq.current) return;
      const a = apiError(e);
      if (a.status === 404) {
        setSupported(false);
        setData(null);
      } else {
        setError(a.message);
      }
    }
  }, [examId]);

  useEffect(() => {
    seq.current++;
    setData(null);
    setSupported(null);
    setError(null);
    setStamps({});
  }, [examId]);

  useEffect(() => {
    if (!enabled) return;
    void reload();
    const off = realtime.onConnected(() => void reload());
    return () => {
      off();
    };
  }, [enabled, reload]);

  useEffect(() => {
    if (!enabled || !supported) return;
    const schedule = (computerId?: number) => {
      if (computerId != null) setStamps((s) => ({ ...s, [computerId]: (s[computerId] ?? 0) + 1 }));
      if (timer.current) return;
      timer.current = setTimeout(() => {
        timer.current = null;
        void reload();
      }, RELOAD_MS);
    };
    const onEvt = (e: { computerId?: number }) => schedule(typeof e?.computerId === 'number' ? e.computerId : undefined);
    const offs = [
      realtime.subscribe(`/topic/exams/${examId}/alerts`, onEvt),
      realtime.subscribe(`/topic/exams/${examId}/evidence`, onEvt),
      realtime.subscribe(`/topic/exams/${examId}/integrity`, onEvt),
    ];
    return () => {
      offs.forEach((f) => f());
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
    };
  }, [enabled, supported, examId, reload]);

  const applyStudent = useCallback((s: IntegrityStudent) => {
    setData((d) => (d ? { ...d, students: upsertStudent(d.students, s) } : d));
  }, []);

  return { data, supported, error, stamps, reload, applyStudent };
}

// ---------------- Thành phần nhỏ ----------------

export const VIOLATION_ICON: Record<ViolationType, typeof Monitor> = {
  VM_DETECTED: Boxes,
  MULTI_MONITOR: Monitor,
  USB_DEVICE: Usb,
  TOOL_BLOCKED: Ban,
  AGENT_DISCONNECTED: WifiOff,
  FOCUS_LOST: AppWindow,
};

export function RiskLevelBadge({ level, className }: { level: RiskLevel; className?: string }) {
  return (
    <span className={cx('inline-flex h-[20px] items-center whitespace-nowrap rounded-md border px-1.5 text-2xs font-semibold', RISK_CLASS[level].soft, className)}>
      {RISK_LEVEL_LABEL[level]}
    </span>
  );
}

function RiskBar({ score, level }: { score: number; level: RiskLevel }) {
  return (
    <div className="flex items-center gap-2">
      <span className={cx('num w-7 text-right text-sm font-semibold', RISK_CLASS[level].text)}>{score}</span>
      <div className="h-1.5 w-20 overflow-hidden rounded-full bg-surface3" aria-hidden>
        <div className={cx('h-full rounded-full', RISK_CLASS[level].bar)} style={{ width: `${Math.max(0, Math.min(100, score))}%` }} />
      </div>
      <RiskLevelBadge level={level} />
    </div>
  );
}

export function VerdictBadge({ verdict, voidScore }: { verdict: IntegrityVerdict | null | undefined; voidScore?: boolean }) {
  if (!verdict) return <span className="text-xs text-muted">Chưa kết luận</span>;
  return (
    <Badge size="sm" tone={VERDICT_TONE[verdict]} title={voidScore ? 'Hủy điểm bài làm (tính 0 điểm)' : undefined}>
      {VERDICT_LABEL[verdict]}
      {voidScore && ' · 0 điểm'}
    </Badge>
  );
}

function ViolationChip({ type, count }: { type: ViolationType; count: number }) {
  const Icon = VIOLATION_ICON[type] ?? ShieldAlert;
  return (
    <span className="inline-flex h-[20px] items-center gap-1 whitespace-nowrap rounded-md border border-line bg-surface2 px-1.5 text-2xs font-medium text-ink/85" title={`${VIOLATION_LABEL[type] ?? type}: ${count} lần`}>
      <Icon className="h-3 w-3 text-muted" />
      {VIOLATION_LABEL[type] ?? type}
      <span className="num font-semibold">×{count}</span>
    </span>
  );
}

const person = (s: Pick<IntegrityStudent, 'studentCode' | 'studentName'>) => (s.studentName || s.studentCode ? s : null);

async function requestCapture(examId: number, computerIds?: number[]) {
  try {
    const r = await api.captureEvidence(examId, computerIds);
    const m = captureSummary(r);
    toast(m.kind, m.title, m.body);
  } catch (e) {
    const a = apiError(e);
    toast('error', 'Không chụp được màn hình', a.error === 'INVALID_STATE' ? 'Chỉ chụp được khi bài thi đang diễn ra.' : a.message);
  }
}

// ---------------- Tab ----------------

type LevelFilter = RiskLevel | 'ALL';

export function IntegrityTab({
  examId,
  examStatus,
  readOnly,
  state,
}: {
  examId: number;
  examStatus: ExamStatus;
  readOnly: boolean;
  state: ExamIntegrityState;
}) {
  const tm = useTerms();
  const [level, setLevel] = useState<LevelFilter>('ALL');
  const [pendingOnly, setPendingOnly] = useState(false);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  const [capturing, setCapturing] = useState(false);
  const { data, error, reload } = state;
  const live = examStatus === 'ACTIVE' || examStatus === 'ENDING';
  const canCapture = !readOnly && live;

  const rows = useMemo(() => (data ? filterStudents(data.students, { level, pendingOnly, q }) : []), [data, level, pendingOnly, q]);
  const closeDrawer = useCallback(() => setOpen(null), []);

  if (!data) {
    return error ? <ErrorState title="Không tải được dữ liệu giám sát gian lận" message={error} onRetry={() => void reload()} className="m-4" /> : <Loading text="Đang tải dữ liệu giám sát..." />;
  }
  const s = data.summary;
  const openRow = open != null ? data.students.find((x) => x.computerId === open) ?? null : null;
  const pick = (l: LevelFilter) => {
    setLevel((cur) => (cur === l ? 'ALL' : l));
  };

  return (
    <div>
      <div className="grid grid-cols-2 gap-3 border-b border-line p-4 md:grid-cols-3 xl:grid-cols-5">
        <StatCard label="Rủi ro cao" icon={<ShieldAlert className="h-[18px] w-[18px]" />} tone={s.high ? 'crit' : 'muted'} value={s.high} onClick={() => pick('HIGH')} actionLabel="Lọc người có rủi ro cao" />
        <StatCard label="Rủi ro trung bình" icon={<ShieldQuestion className="h-[18px] w-[18px]" />} tone={s.medium ? 'warn' : 'muted'} value={s.medium} onClick={() => pick('MEDIUM')} actionLabel="Lọc người có rủi ro trung bình" />
        <StatCard label="Rủi ro thấp" icon={<ShieldCheck className="h-[18px] w-[18px]" />} tone={s.low ? 'warn' : 'muted'} value={s.low} onClick={() => pick('LOW')} actionLabel="Lọc người có rủi ro thấp" />
        <StatCard
          label="Chưa xem xét"
          icon={<ShieldQuestion className="h-[18px] w-[18px]" />}
          tone={s.pendingReviews ? 'info' : 'muted'}
          value={s.pendingReviews}
          hint={`${s.evidenceCount} ảnh bằng chứng`}
          onClick={() => setPendingOnly((v) => !v)}
          actionLabel="Chỉ hiện người có vi phạm chưa xem xét"
        />
        <StatCard label="Đã kết luận gian lận" icon={<Gavel className="h-[18px] w-[18px]" />} tone={s.cheating ? 'crit' : 'muted'} value={s.cheating} />
      </div>

      <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-2.5">
        <Segmented<LevelFilter>
          label="Lọc theo mức rủi ro"
          value={level}
          onChange={setLevel}
          items={[
            { key: 'ALL', label: 'Tất cả', count: data.students.length },
            { key: 'HIGH', label: 'Cao', count: s.high, tone: 'crit' },
            { key: 'MEDIUM', label: 'Trung bình', count: s.medium, tone: 'warn' },
            { key: 'LOW', label: 'Thấp', count: s.low, tone: 'warn' },
            { key: 'NONE', label: 'Không có dấu hiệu', count: s.none },
          ]}
        />
        <Toggle checked={pendingOnly} onChange={setPendingOnly}>
          <span className="text-xs">Chỉ chưa xem xét</span>
        </Toggle>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && q && (e.stopPropagation(), setQ(''))}
          placeholder={`Tìm máy, ${tm.userCode}, tên...`}
          className="field !w-56"
          aria-label="Tìm trong danh sách"
        />
        <div className="ml-auto">
          {canCapture && (
            <Button
              icon={<Camera className="h-4 w-4" />}
              loading={capturing}
              title={`Yêu cầu mọi máy đang làm ${tm.exam} chụp màn hình ngay (mỗi máy tối đa 1 lần / 10 giây)`}
              onClick={async () => {
                setCapturing(true);
                await requestCapture(examId);
                setCapturing(false);
              }}
            >
              Chụp màn hình tất cả máy
            </Button>
          )}
        </div>
      </div>

      {!data.students.length ? (
        <Empty icon={<ShieldCheck />} title="Chưa có dữ liệu">
          Danh sách gồm các máy đã nộp bài hoặc có vi phạm / ảnh bằng chứng trong {tm.exam} này.
        </Empty>
      ) : !rows.length ? (
        <Empty icon={<ShieldCheck />} title="Không có người phù hợp bộ lọc" compact />
      ) : (
        <div className="overflow-x-auto">
          <table className="table-base min-w-[980px]">
            <thead>
              <tr>
                <th className="w-32">Máy</th>
                <th className="w-56">Người làm</th>
                <th className="w-64">Điểm rủi ro</th>
                <th>Vi phạm</th>
                <th className="w-20 text-right">Ảnh</th>
                <th className="w-36">Kết luận</th>
                <th className="w-20" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const p = person(r);
                const chips = countChips(r.counts);
                return (
                  <tr key={r.computerId} className="cursor-pointer" onClick={() => setOpen(r.computerId)}>
                    <td>
                      <Link to={`/computers/${r.computerId}`} onClick={(e) => e.stopPropagation()} className="text-sm font-medium text-ink transition hover:text-accent hover:underline">
                        {r.computerName}
                      </Link>
                    </td>
                    <td>
                      {p ? (
                        <>
                          <div className="truncate text-sm font-medium">{r.studentName ?? '—'}</div>
                          <div className="font-mono text-2xs text-muted">{r.studentCode ?? ''}</div>
                        </>
                      ) : (
                        <span className="text-xs text-muted">Chưa nộp bài</span>
                      )}
                    </td>
                    <td>
                      <RiskBar score={r.riskScore} level={r.riskLevel} />
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-1">
                        {chips.length ? chips.map((c) => <ViolationChip key={c.type} type={c.type} count={c.count} />) : <span className="text-xs text-muted">—</span>}
                        {r.pendingCount > 0 && (
                          <Badge size="sm" tone="info">
                            {r.pendingCount} chưa xem xét
                          </Badge>
                        )}
                      </div>
                    </td>
                    <td className="num text-right text-sm">
                      {r.evidenceCount ? (
                        <span className="inline-flex items-center gap-1">
                          <Images className="h-3.5 w-3.5 text-muted" />
                          {r.evidenceCount}
                        </span>
                      ) : (
                        <span className="text-muted">0</span>
                      )}
                    </td>
                    <td>
                      <VerdictBadge verdict={r.verdict} voidScore={r.voidScore} />
                    </td>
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
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <IntegrityDrawer
        examId={examId}
        examStatus={examStatus}
        startedAt={data.startedAt}
        weights={data.weights}
        computerId={open}
        row={openRow}
        stamp={open != null ? state.stamps[open] ?? 0 : 0}
        readOnly={readOnly}
        onClose={closeDrawer}
        onStudent={state.applyStudent}
      />
    </div>
  );
}

// ---------------- Ngăn chi tiết 1 người (19.2) ----------------

function IntegrityDrawer({
  examId,
  examStatus,
  startedAt,
  weights,
  computerId,
  row,
  stamp,
  readOnly,
  onClose,
  onStudent,
}: {
  examId: number;
  examStatus: ExamStatus;
  startedAt: string | null;
  weights: ExamIntegrity['weights'];
  computerId: number | null;
  row: IntegrityStudent | null;
  stamp: number;
  readOnly: boolean;
  onClose: () => void;
  onStudent: (s: IntegrityStudent) => void;
}) {
  const tm = useTerms();
  const [d, setD] = useState<IntegrityDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [cache, setCache] = useState<EvidenceCache | null>(null);
  const [lightbox, setLightbox] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const seq = useRef(0);

  const load = useCallback(async () => {
    if (computerId == null) return;
    const my = ++seq.current;
    try {
      const x = await api.examIntegrityDetail(examId, computerId);
      if (my !== seq.current) return;
      setD(x);
      setErr(null);
    } catch (e) {
      if (my !== seq.current) return;
      const a = apiError(e);
      setErr(a.status === 404 ? 'Máy này không thuộc bài thi.' : a.message);
    }
  }, [examId, computerId]);

  // Đổi người / đóng: bộ nhớ ảnh mới, thu hồi object URL cũ.
  useEffect(() => {
    seq.current++;
    setD(null);
    setErr(null);
    setLightbox(null);
    if (computerId == null) {
      setCache(null);
      return;
    }
    const c = new EvidenceCache(examId);
    setCache(c);
    void load();
    return () => {
      c.dispose();
    };
  }, [examId, computerId, load]);

  // Có alerts / evidence / integrity của máy này → tải lại (gom 1,5 s).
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

  // Esc đóng ngăn – trừ khi trình xem ảnh (hoặc thành phần khác) đã xử lý phím này.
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

  const evidence = useMemo(() => (d ? evidenceList(d, startedAt) : []), [d, startedAt]);
  const indexOf = useCallback((id: number) => evidence.findIndex((x) => x.id === id), [evidence]);

  if (computerId == null) return null;
  const head = d ?? row;
  const live = examStatus === 'ACTIVE' || examStatus === 'ENDING';

  const applyStudent = (s: IntegrityStudent) => {
    onStudent(s);
    setD((cur) => (cur ? { ...cur, ...s } : cur));
  };

  const review = async (ev: IntegrityEvent, status: ReviewStatus) => {
    setBusy(`review:${ev.id}`);
    try {
      const s = await api.reviewViolation(examId, ev.id, status);
      applyStudent(s);
      setD((cur) => (cur ? { ...cur, events: cur.events.map((x) => (x.id === ev.id ? { ...x, reviewStatus: status } : x)) } : cur));
      void load();
    } catch (e) {
      toast('error', 'Không cập nhật được trạng thái xem xét', apiError(e).message);
    } finally {
      setBusy(null);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-40" role="dialog" aria-modal="false" aria-label={`Chi tiết gian lận ${head?.computerName ?? ''}`}>
      <div className="absolute inset-0 bg-black/30" onMouseDown={onClose} />
      <aside className="card absolute bottom-0 right-0 top-0 flex w-[640px] max-w-[96vw] animate-slideRight flex-col rounded-none border-y-0 border-r-0 shadow-pop">
        <header className="flex items-center gap-3 border-b border-line px-4 py-3">
          <span className="grid h-8 w-8 place-items-center rounded-lg border border-line bg-surface2 text-accent">
            <ShieldAlert className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-sm font-semibold">
              {head?.computerName ?? `Máy #${computerId}`}
              {head?.studentName && <span className="font-normal text-muted"> · {head.studentName}</span>}
            </h2>
            <p className="truncate text-xs text-muted">
              {head?.studentCode ? (
                <>
                  {tm.UserCode} <span className="font-mono">{head.studentCode}</span>
                </>
              ) : (
                'Chưa nộp bài'
              )}
              {head?.score != null && ` · Điểm bài ${head.score.toFixed(2)}`}
              {head?.finalScore != null && head.finalScore !== head.score && ` · Điểm sau xử lý ${head.finalScore.toFixed(2)}`}
            </p>
          </div>
          {!readOnly && live && (
            <Button
              size="sm"
              icon={<Camera className="h-3.5 w-3.5" />}
              loading={busy === 'capture'}
              title="Yêu cầu máy này chụp màn hình ngay"
              onClick={async () => {
                setBusy('capture');
                await requestCapture(examId, [computerId]);
                setBusy(null);
              }}
            >
              Chụp màn hình ngay
            </Button>
          )}
          <IconButton onClick={onClose} aria-label="Đóng" title="Đóng (Esc)">
            <X className="h-4 w-4" />
          </IconButton>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          {err ? (
            <ErrorState title="Không tải được chi tiết" message={err} onRetry={() => void load()} />
          ) : !d ? (
            <Loading text="Đang tải chi tiết..." />
          ) : (
            <div className="space-y-5">
              <ScoreHeader d={d} weights={weights} />

              <section>
                <h3 className="mb-2 text-xs font-semibold text-ink">Dòng thời gian vi phạm</h3>
                {!d.events.length ? (
                  <p className="text-xs text-muted">Không có vi phạm nào được ghi nhận.</p>
                ) : (
                  <ol className="relative ml-3 border-l border-line">
                    {d.events.map((ev) => (
                      <TimelineItem
                        key={ev.id}
                        ev={ev}
                        cache={cache}
                        readOnly={readOnly}
                        busy={busy === `review:${ev.id}`}
                        onReview={(st) => void review(ev, st)}
                        onOpen={(id) => setLightbox(indexOf(id))}
                      />
                    ))}
                  </ol>
                )}
              </section>

              <section>
                <h3 className="mb-2 text-xs font-semibold text-ink">Ảnh chụp theo yêu cầu</h3>
                {!d.manualEvidence.length ? (
                  <p className="text-xs text-muted">{!readOnly && live ? 'Chưa có ảnh nào. Bấm “Chụp màn hình ngay” để chụp màn hình máy này.' : 'Không có ảnh chụp theo yêu cầu.'}</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {d.manualEvidence.map((x) => {
                      const i = indexOf(x.id);
                      const item = evidence[i];
                      return item ? (
                        <div key={x.id} className="space-y-0.5">
                          <EvidenceThumb cache={cache} item={item} onOpen={() => setLightbox(i)} />
                          <div className="num text-2xs text-muted">
                            {fmtTime(x.capturedAt)}
                            {x.requestedBy && ` · ${x.requestedBy}`}
                          </div>
                        </div>
                      ) : null;
                    })}
                  </div>
                )}
              </section>

              <VerdictForm key={`${computerId}`} d={d} readOnly={readOnly} examId={examId} onSaved={applyStudent} />
            </div>
          )}
        </div>
      </aside>
      <EvidenceLightbox
        items={evidence}
        index={lightbox}
        cache={cache}
        onIndex={setLightbox}
        onClose={() => setLightbox(null)}
        title={`${head?.computerName ?? ''}${head?.studentName ? ` · ${head.studentName}` : ''}`}
      />
    </div>,
    document.body,
  );
}

function ScoreHeader({ d, weights }: { d: IntegrityDetail; weights: ExamIntegrity['weights'] }) {
  const total = d.breakdown.reduce((a, b) => a + b.points, 0);
  return (
    <section className="flex gap-4 rounded-xl border border-line bg-surface2/50 p-3">
      <div className="flex w-28 shrink-0 flex-col items-center justify-center gap-1.5 text-center">
        <span className="text-2xs text-muted">Điểm rủi ro</span>
        <span className={cx('num text-4xl font-bold leading-none', RISK_CLASS[d.riskLevel].text)}>{d.riskScore}</span>
        <RiskLevelBadge level={d.riskLevel} />
      </div>
      <div className="min-w-0 flex-1">
        {d.breakdown.length ? (
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-2xs text-muted">
                <th className="pb-1 font-medium">Loại vi phạm</th>
                <th className="pb-1 text-right font-medium">Số lần</th>
                <th className="pb-1 text-right font-medium">Điểm</th>
              </tr>
            </thead>
            <tbody>
              {d.breakdown.map((b) => (
                <tr key={b.type} className="border-t border-line/60">
                  <td className="py-1">{VIOLATION_LABEL[b.type] ?? b.type}</td>
                  <td className="num py-1 text-right">{b.count}</td>
                  <td className="num py-1 text-right font-semibold">{b.points}</td>
                </tr>
              ))}
              <tr className="border-t border-line">
                <td className="py-1 font-medium">Tổng (tối đa 100)</td>
                <td />
                <td className="num py-1 text-right font-semibold">{Math.min(100, total)}</td>
              </tr>
            </tbody>
          </table>
        ) : (
          <p className="text-xs text-muted">Không có vi phạm tính điểm.</p>
        )}
        <p className="mt-2 text-2xs leading-relaxed text-muted">{scoringNote(weights)}</p>
      </div>
    </section>
  );
}

function TimelineItem({
  ev,
  cache,
  readOnly,
  busy,
  onReview,
  onOpen,
}: {
  ev: IntegrityEvent;
  cache: EvidenceCache | null;
  readOnly: boolean;
  busy: boolean;
  onReview: (s: ReviewStatus) => void;
  onOpen: (evidenceId: number) => void;
}) {
  const Icon = VIOLATION_ICON[ev.type] ?? ShieldAlert;
  const info = ev.severity === 'INFO';
  const dismissed = ev.reviewStatus === 'DISMISSED';
  const muted = info || dismissed;
  return (
    <li className="relative mb-4 pl-6 last:mb-0">
      <span
        className={cx(
          'absolute -left-[13px] top-0 grid h-6 w-6 place-items-center rounded-full border',
          muted ? 'border-line bg-surface3 text-muted' : ev.reviewStatus === 'CONFIRMED' ? 'border-crit/50 bg-crit/[0.14] text-crit' : 'border-orange-500/40 bg-orange-500/[0.12] text-orange-500',
        )}
      >
        <Icon className="h-3.5 w-3.5" />
      </span>
      <div className={cx(dismissed && 'opacity-55')}>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="num text-xs font-semibold text-ink">{fmtOffset(ev.offsetSeconds)}</span>
          <span className="num text-2xs text-muted">{fmtTime(ev.detectedAt)}</span>
          <span className={cx('text-sm font-medium', dismissed && 'line-through', info && 'text-muted')}>{VIOLATION_LABEL[ev.type] ?? ev.type}</span>
          {info && (
            <Badge size="sm" tone="muted">
              Không tính điểm
            </Badge>
          )}
          {!info && (
            <Badge size="sm" tone={ev.reviewStatus === 'CONFIRMED' ? 'crit' : ev.reviewStatus === 'DISMISSED' ? 'muted' : 'info'} title={ev.reviewedBy ? `${ev.reviewedBy} · ${fmtDateTime(ev.reviewedAt)}` : undefined}>
              {REVIEW_LABEL[ev.reviewStatus] ?? ev.reviewStatus}
            </Badge>
          )}
        </div>
        {ev.details && <p className={cx('mt-0.5 break-words font-mono text-xs text-muted', dismissed && 'line-through')}>{violationDetailText(ev.details)}</p>}
      </div>
      {ev.evidence?.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {ev.evidence.map((x) => (
            <EvidenceThumb key={x.id} cache={cache} item={{ ...x, type: ev.type, offsetSeconds: ev.offsetSeconds }} onOpen={() => onOpen(x.id)} />
          ))}
        </div>
      )}
      {!readOnly && !info && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {ev.reviewStatus !== 'CONFIRMED' && (
            <Button size="xs" variant="danger-outline" icon={<CheckCircle2 className="h-3 w-3" />} disabled={busy} onClick={() => onReview('CONFIRMED')}>
              Xác nhận vi phạm
            </Button>
          )}
          {ev.reviewStatus !== 'DISMISSED' && (
            <Button size="xs" variant="outline" icon={<XCircle className="h-3 w-3" />} disabled={busy} onClick={() => onReview('DISMISSED')}>
              Bỏ qua (báo nhầm)
            </Button>
          )}
          {ev.reviewStatus !== 'PENDING' && (
            <Button size="xs" variant="ghost" icon={<RotateCcw className="h-3 w-3" />} disabled={busy} onClick={() => onReview('PENDING')}>
              Đặt lại
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

const NOTE_MAX = 500;

function VerdictForm({ d, readOnly, examId, onSaved }: { d: IntegrityDetail; readOnly: boolean; examId: number; onSaved: (s: IntegrityStudent) => void }) {
  const [verdict, setVerdict] = useState<IntegrityVerdict | null>(d.verdict);
  const [voidScore, setVoidScore] = useState(d.voidScore);
  const [note, setNote] = useState(d.verdictNote ?? '');
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState<'save' | 'clear' | null>(null);

  // Dữ liệu mới từ Server (người khác vừa kết luận) → đồng bộ form nếu chưa sửa dở.
  useEffect(() => {
    if (dirty) return;
    setVerdict(d.verdict);
    setVoidScore(d.voidScore);
    setNote(d.verdictNote ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d.verdict, d.voidScore, d.verdictNote]);

  const save = async (clear: boolean) => {
    setSaving(clear ? 'clear' : 'save');
    try {
      const body = clear
        ? { verdict: null, voidScore: false, note: null }
        : { verdict, voidScore: verdict === 'CHEATING' && voidScore, note: note.trim() ? note.trim().slice(0, NOTE_MAX) : null };
      const s = await api.saveVerdict(examId, d.computerId, body);
      setDirty(false);
      if (clear) {
        setVerdict(null);
        setVoidScore(false);
        setNote('');
      }
      onSaved(s);
      toast('success', clear ? 'Đã xóa kết luận' : 'Đã lưu kết luận', `${d.computerName}${s.verdict ? ` – ${VERDICT_LABEL[s.verdict]}` : ''}`);
    } catch (e) {
      toast('error', 'Không lưu được kết luận', apiError(e).message);
    } finally {
      setSaving(null);
    }
  };

  if (readOnly) {
    return (
      <section className="rounded-xl border border-line p-3">
        <h3 className="mb-1.5 text-xs font-semibold text-ink">Kết luận</h3>
        <div className="flex flex-wrap items-center gap-2">
          <VerdictBadge verdict={d.verdict} voidScore={d.voidScore} />
          {d.reviewedBy && (
            <span className="text-2xs text-muted">
              {d.reviewedBy} · {fmtDateTime(d.reviewedAt)}
            </span>
          )}
        </div>
        {d.verdictNote && <p className="mt-1.5 whitespace-pre-wrap text-xs text-ink/85">{d.verdictNote}</p>}
      </section>
    );
  }

  const opt = (v: IntegrityVerdict, icon: ReactNode) => (
    <label
      className={cx(
        'flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm transition',
        verdict === v ? (v === 'CHEATING' ? 'border-crit bg-crit/[0.08] text-crit' : v === 'WARNING' ? 'border-warn bg-warn/[0.08] text-warn' : 'border-ok bg-ok/[0.08] text-ok') : 'border-line hover:border-line-strong',
      )}
    >
      <input
        type="radio"
        name="verdict"
        className="sr-only"
        checked={verdict === v}
        onChange={() => {
          setVerdict(v);
          if (v !== 'CHEATING') setVoidScore(false);
          setDirty(true);
        }}
      />
      {icon}
      {VERDICT_LABEL[v]}
    </label>
  );

  return (
    <section className="rounded-xl border border-line p-3">
      <div className="mb-2 flex items-center gap-2">
        <h3 className="text-xs font-semibold text-ink">Kết luận</h3>
        {d.verdict && <VerdictBadge verdict={d.verdict} voidScore={d.voidScore} />}
        {d.reviewedBy && (
          <span className="ml-auto text-2xs text-muted">
            {d.reviewedBy} · {fmtDateTime(d.reviewedAt)}
          </span>
        )}
      </div>
      <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Kết luận">
        {opt('CLEAN', <ShieldCheck className="h-4 w-4" />)}
        {opt('WARNING', <ShieldQuestion className="h-4 w-4" />)}
        {opt('CHEATING', <Gavel className="h-4 w-4" />)}
      </div>
      {verdict === 'CHEATING' && (
        <label className="mt-2.5 flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={voidScore}
            onChange={(e) => {
              setVoidScore(e.target.checked);
              setDirty(true);
            }}
          />
          Hủy điểm bài làm (tính 0 điểm)
        </label>
      )}
      <div className="mt-2.5">
        <textarea
          value={note}
          maxLength={NOTE_MAX}
          rows={3}
          onChange={(e) => {
            setNote(e.target.value.slice(0, NOTE_MAX));
            setDirty(true);
          }}
          placeholder="Ghi chú (không bắt buộc)"
          aria-label="Ghi chú kết luận"
          className="field resize-y"
        />
        <div className="num mt-0.5 text-right text-2xs text-muted">
          {note.length}/{NOTE_MAX}
        </div>
      </div>
      <div className="mt-1 flex justify-end gap-2">
        {d.verdict && (
          <Button size="sm" variant="ghost" loading={saving === 'clear'} disabled={saving != null} onClick={() => void save(true)}>
            Xóa kết luận
          </Button>
        )}
        <Button size="sm" variant="primary" loading={saving === 'save'} disabled={!verdict || saving != null} onClick={() => void save(false)}>
          Lưu kết luận
        </Button>
      </div>
    </section>
  );
}
