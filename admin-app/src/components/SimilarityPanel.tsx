// v1.16 – Phân tích độ giống bài nộp Java: tab "Độ giống" + màn so sánh 2 cột (docs/06 Mục 14, docs/03 Mục 20).
// NGUYÊN TẮC: giống nhau không có nghĩa là chép bài – hệ thống chỉ xếp mức "cần xem" kèm lý do; giảng viên tự quyết định.
import { ArrowLeftRight, CheckCircle2, FileCode2, HelpCircle, Info, RotateCcw, ScanSearch, X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api/endpoints';
import { apiError } from '../api/http';
import type { SimilarityPair, SimilarityPairDetail, SimilarityReviewStatus, WorkspaceSimilarity } from '../api/types';
import { fmtDateTime } from '../lib/format';
import {
  LEVEL_TONE,
  SIMILARITY_PRINCIPLE,
  SIM_NOTE_MAX,
  SIM_REVIEW_LABEL,
  SIM_REVIEW_TONE,
  baselineText,
  codeLines,
  countByLevel,
  counterpart,
  defaultFile,
  fmtPct,
  groupPairs,
  lineDecorations,
  matchColor,
  matchCountByFile,
  pairKeyOf,
  personName,
  upsertPair,
  LEVEL_LABEL,
  type Side,
} from '../lib/similarity';
import { useTerms } from '../store/termsStore';
import { Badge, Button, Empty, ErrorState, IconButton, Loading, Spinner, Toggle, cx, toast } from './ui';

const POLL_MS = 4000;

/** Câu nhắc nguyên tắc (khung nhẹ, in nghiêng) – đúng nguyên văn. */
export function SimilarityPrinciple({ className }: { className?: string }) {
  return (
    <div className={cx('flex items-start gap-2.5 rounded-lg border border-info/25 bg-info/[0.05] px-3.5 py-2.5', className)}>
      <Info className="mt-0.5 h-4 w-4 shrink-0 text-info" />
      <p className="text-sm italic leading-relaxed text-ink/85">{SIMILARITY_PRINCIPLE}</p>
    </div>
  );
}

function BaselineBar({ baseline }: { baseline: WorkspaceSimilarity['baseline'] }) {
  if (!baseline) return null;
  const m = Math.max(0, Math.min(1, baseline.median)) * 100;
  const p = Math.max(0, Math.min(1, baseline.p90)) * 100;
  return (
    <div className="rounded-lg border border-line bg-surface2/40 px-3.5 py-2.5">
      <div className="text-xs font-medium text-ink">{baselineText(baseline)}</div>
      <div className="relative mt-2 h-2 rounded-full bg-surface3" aria-hidden>
        <div className="absolute inset-y-0 left-0 rounded-full bg-muted/30" style={{ width: `${p}%` }} />
        <div className="absolute inset-y-0 left-0 rounded-full bg-info/50" style={{ width: `${m}%` }} />
        <span className="absolute -top-0.5 h-3 w-0.5 bg-info" style={{ left: `${m}%` }} />
        <span className="absolute -top-0.5 h-3 w-0.5 bg-muted" style={{ left: `${p}%` }} />
      </div>
      <div className="mt-1 flex justify-between text-2xs text-muted">
        <span>0%</span>
        <span>Cặp chỉ được đưa lên “Cần xem” khi giống bất thường so với mức chung này hoặc trùng đặc điểm hiếm.</span>
        <span>100%</span>
      </div>
    </div>
  );
}

// ---------------- Tab "Độ giống" ----------------

export function SimilarityTab({ wsId, readOnly, simStamp, submittedCount }: { wsId: number; readOnly: boolean; simStamp: number; submittedCount: number }) {
  const tm = useTerms();
  const [data, setData] = useState<WorkspaceSimilarity | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [pendingOnly, setPendingOnly] = useState(false);
  const [open, setOpen] = useState<{ a: number; b: number } | null>(null);
  const seq = useRef(0);

  const load = useCallback(async () => {
    const my = ++seq.current;
    try {
      const d = await api.workspaceSimilarity(wsId);
      if (my !== seq.current) return;
      setData(d);
      setErr(null);
    } catch (e) {
      if (my === seq.current) setErr(apiError(e).message);
    }
  }, [wsId]);

  useEffect(() => {
    void load();
  }, [load, simStamp]);

  // Dự phòng khi lỡ sự kiện SIMILARITY_DONE: đang phân tích → hỏi lại mỗi 4 s.
  const running = data?.status === 'RUNNING';
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => void load(), POLL_MS);
    return () => {
      clearInterval(t);
    };
  }, [running, load]);

  const groups = useMemo(() => (data ? groupPairs(data.pairs, { pendingOnly }) : []), [data, pendingOnly]);
  const counts = useMemo(() => countByLevel(data?.pairs ?? []), [data]);
  const closeCompare = useCallback(() => setOpen(null), []);

  const analyze = async () => {
    setStarting(true);
    try {
      await api.analyzeSimilarity(wsId);
      setData((d) => (d ? { ...d, status: 'RUNNING' } : { status: 'RUNNING', computedAt: null, compared: 0, baseline: null, pairs: [], skipped: [] }));
      toast('info', 'Đang phân tích độ giống', 'Kết quả tự hiện khi xong.');
    } catch (e) {
      toast('error', 'Không phân tích được', apiError(e).message);
    } finally {
      setStarting(false);
    }
  };

  if (!data) {
    return err ? <ErrorState title="Không tải được kết quả độ giống" message={err} onRetry={() => void load()} className="m-4" /> : <Loading text="Đang tải kết quả độ giống..." />;
  }

  const canAnalyze = !readOnly;
  const enough = submittedCount >= 2;

  return (
    <div className="space-y-4 p-4">
      <SimilarityPrinciple />

      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1 text-xs text-muted">
          {running ? (
            <span className="inline-flex items-center gap-1.5 text-info">
              <Spinner className="h-3.5 w-3.5" /> Đang phân tích...
            </span>
          ) : data.status === 'DONE' ? (
            <>
              Đã so sánh <b className="num text-ink">{data.compared}</b> bài{data.computedAt && <> · lúc {fmtDateTime(data.computedAt)}</>} · bỏ phần code mẫu của đề trước khi so.
            </>
          ) : data.status === 'ERROR' ? (
            <span className="text-crit">Lần phân tích trước bị lỗi{data.message ? `: ${data.message}` : ''}.</span>
          ) : (
            'Chưa phân tích độ giống cho bài tập này.'
          )}
        </div>
        {data.pairs.length > 0 && (
          <Toggle checked={pendingOnly} onChange={setPendingOnly}>
            <span className="text-xs">Chỉ chưa xem xét</span>
          </Toggle>
        )}
        {canAnalyze && (
          <Button
            variant={data.status === 'DONE' ? 'secondary' : 'primary'}
            icon={<ScanSearch className="h-4 w-4" />}
            loading={starting}
            disabled={running || !enough}
            title={!enough ? 'Cần ít nhất 2 bài nộp' : running ? 'Đang phân tích' : 'So sánh mọi bài nộp với nhau (bỏ code mẫu của đề)'}
            onClick={() => void analyze()}
          >
            Phân tích độ giống
          </Button>
        )}
      </div>

      {data.status === 'DONE' && <BaselineBar baseline={data.baseline} />}

      {data.status === 'NONE' && !running ? (
        <Empty icon={<ScanSearch />} title="Chưa phân tích" compact>
          {readOnly
            ? `${tm.Manager} phụ trách có thể chạy phân tích độ giống sau khi thu bài.`
            : enough
              ? 'Bấm “Phân tích độ giống” để so sánh các bài nộp. Kết quả chỉ để tham khảo – bạn tự xem và quyết định.'
              : 'Cần ít nhất 2 bài nộp để phân tích.'}
        </Empty>
      ) : data.status === 'DONE' && !data.pairs.some((p) => p.level !== 'NONE') ? (
        <Empty icon={<CheckCircle2 />} title="Không có cặp bài nào giống đáng kể" compact>
          Các bài nộp không giống nhau quá mức thường gặp của đề này.
        </Empty>
      ) : (
        groups.length === 0 &&
        pendingOnly && (
          <Empty icon={<CheckCircle2 />} title="Đã xem xét hết các cặp" compact>
            Tắt “Chỉ chưa xem xét” để xem lại.
          </Empty>
        )
      )}

      {groups.map((g) => (
        <section key={g.level}>
          <div className="mb-2 flex flex-wrap items-baseline gap-2">
            <Badge tone={g.tone}>{g.label}</Badge>
            <span className="num text-xs text-muted">{pendingOnly ? `${g.pairs.length}/${counts[g.level]}` : g.pairs.length} cặp</span>
            <span className="text-xs text-muted">– {g.hint}</span>
          </div>
          <div className="grid gap-2 xl:grid-cols-2">
            {g.pairs.map((p) => (
              <PairCard key={pairKeyOf(p)} p={p} onOpen={() => setOpen({ a: p.a.computerId, b: p.b.computerId })} />
            ))}
          </div>
        </section>
      ))}

      {data.skipped?.length > 0 && (
        <section>
          <h3 className="mb-1.5 text-xs font-semibold text-ink">Không so sánh ({data.skipped.length})</h3>
          <ul className="space-y-0.5 text-xs text-muted">
            {data.skipped.map((s) => (
              <li key={s.computerId}>
                <span className="font-medium text-ink/85">{s.computerName}</span> – {s.reason}
              </li>
            ))}
          </ul>
        </section>
      )}

      {open && (
        <CompareView
          wsId={wsId}
          a={open.a}
          b={open.b}
          readOnly={readOnly}
          onClose={closeCompare}
          onReviewed={(p) => setData((d) => (d ? { ...d, pairs: upsertPair(d.pairs, p) } : d))}
        />
      )}
    </div>
  );
}

function PairCard({ p, onOpen }: { p: SimilarityPair; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className="card card-hover block w-full px-3.5 py-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 truncate text-sm font-medium">{personName(p.a)}</span>
        <ArrowLeftRight className="h-3.5 w-3.5 shrink-0 text-muted" />
        <span className="min-w-0 truncate text-sm font-medium">{personName(p.b)}</span>
        <Badge size="sm" tone={SIM_REVIEW_TONE[p.reviewStatus]} className="ml-auto" title={p.reviewNote ?? undefined}>
          {SIM_REVIEW_LABEL[p.reviewStatus]}
        </Badge>
      </div>
      <div className="mt-0.5 text-2xs text-muted">
        {p.a.computerName} · {p.b.computerName}
      </div>
      <div className="mt-2 flex flex-wrap gap-4 text-xs">
        <span>
          Cấu trúc <b className={cx('num', p.level === 'LOW' ? 'text-ink/85' : p.level === 'HIGH' ? 'text-crit' : 'text-warn')}>{fmtPct(p.structural)}</b>
        </span>
        <span>
          Nguyên văn <b className="num text-ink/85">{fmtPct(p.verbatim)}</b>
        </span>
      </div>
      {p.reasons.length > 0 && (
        <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-xs text-ink/80">
          {p.reasons.map((r, i) => (
            <li key={`${r.code}-${i}`} className="break-words">
              {r.text}
            </li>
          ))}
        </ul>
      )}
      {p.reviewNote && <p className="mt-1.5 truncate text-2xs italic text-muted">Ghi chú: {p.reviewNote}</p>}
    </button>
  );
}

// ---------------- Màn so sánh 2 cột (20.10 + 20.11) ----------------

export function CompareView({
  wsId,
  a,
  b,
  readOnly,
  onClose,
  onReviewed,
}: {
  wsId: number;
  a: number;
  b: number;
  readOnly: boolean;
  onClose: () => void;
  onReviewed: (p: SimilarityPair) => void;
}) {
  const [d, setD] = useState<SimilarityPairDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [fileA, setFileA] = useState<string | null>(null);
  const [fileB, setFileB] = useState<string | null>(null);
  const [active, setActive] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState<SimilarityReviewStatus | null>(null);
  const [scrollTick, setScrollTick] = useState(0);
  const paneA = useRef<HTMLDivElement>(null);
  const paneB = useRef<HTMLDivElement>(null);
  const pendingScroll = useRef<{ side: Side; line: number }[]>([]);
  const seq = useRef(0);

  const load = useCallback(async () => {
    const my = ++seq.current;
    try {
      const x = await api.similarityPair(wsId, a, b);
      if (my !== seq.current) return;
      setD(x);
      setFileA(defaultFile(x.filesA, x.matches, 'A'));
      setFileB(defaultFile(x.filesB, x.matches, 'B'));
      setNote(x.reviewNote ?? '');
      setErr(null);
    } catch (e) {
      if (my === seq.current) setErr(apiError(e).message);
    }
  }, [wsId, a, b]);

  useEffect(() => {
    void load();
  }, [load]);

  // Esc đóng màn so sánh – trừ khi thành phần khác đã xử lý phím (defaultPrevented).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const scrollPane = (side: Side, line: number) => {
    const pane = (side === 'A' ? paneA : paneB).current;
    const el = pane?.querySelector<HTMLElement>(`[data-line="${line}"]`);
    if (pane && el) pane.scrollTo({ top: Math.max(0, el.offsetTop - 48), behavior: 'smooth' });
  };
  // Sau khi đổi file (để tới đoạn tương ứng) → cuộn khi DOM đã có dòng mới.
  useLayoutEffect(() => {
    const list = pendingScroll.current;
    if (!list.length) return;
    pendingScroll.current = [];
    for (const s of list) scrollPane(s.side, s.line);
  }, [scrollTick]);

  /** Bấm đoạn ở bên `from` → bên kia mở đúng file + cuộn tới đoạn tương ứng. */
  const jump = (idx: number, from: Side) => {
    if (!d) return;
    const c = counterpart(d.matches, idx, from);
    if (!c) return;
    setActive(idx);
    pendingScroll.current.push({ side: c.side, line: c.line });
    setScrollTick((t) => t + 1);
    if (c.side === 'A') setFileA(c.file);
    else setFileB(c.file);
  };
  /** Bấm đoạn ở chú thích → cả 2 bên. */
  const jumpBoth = (idx: number) => {
    if (!d) return;
    const m = d.matches[idx];
    setActive(idx);
    pendingScroll.current.push({ side: 'A', line: Math.min(...m.linesA) }, { side: 'B', line: Math.min(...m.linesB) });
    setScrollTick((t) => t + 1);
    setFileA(m.fileA);
    setFileB(m.fileB);
  };

  const review = async (status: SimilarityReviewStatus) => {
    if (!d) return;
    setSaving(status);
    try {
      const p = await api.reviewSimilarity(wsId, d.a.computerId, d.b.computerId, status, note.trim() ? note.trim().slice(0, SIM_NOTE_MAX) : null);
      setD((cur) => (cur ? { ...cur, ...p } : cur));
      onReviewed(p);
      toast('success', status === 'PENDING' ? 'Đã đặt lại' : 'Đã lưu đánh giá', SIM_REVIEW_LABEL[status]);
    } catch (e) {
      toast('error', 'Không lưu được đánh giá', apiError(e).message);
    } finally {
      setSaving(null);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-40 flex flex-col bg-bg" role="dialog" aria-modal="true" aria-label="So sánh bài nộp">
      <header className="flex flex-wrap items-center gap-3 border-b border-line bg-surface px-4 py-2.5">
        <ArrowLeftRight className="h-4 w-4 text-accent" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold">
            So sánh bài nộp
            {d && (
              <span className="font-normal text-muted">
                {' '}
                · {personName(d.a)} ↔ {personName(d.b)}
              </span>
            )}
          </h2>
          {d && (
            <p className="truncate text-xs text-muted">
              <Badge size="sm" tone={LEVEL_TONE[d.level]} className="mr-1.5">
                {LEVEL_LABEL[d.level]}
              </Badge>
              Cấu trúc {fmtPct(d.structural)} · Nguyên văn {fmtPct(d.verbatim)} · {d.matches.length} đoạn giống
            </p>
          )}
        </div>
        <IconButton onClick={onClose} aria-label="Đóng" title="Đóng (Esc)">
          <X className="h-4 w-4" />
        </IconButton>
      </header>

      {err ? (
        <ErrorState title="Không tải được 2 bài nộp" message={err} onRetry={() => void load()} />
      ) : !d ? (
        <Loading text="Đang tải 2 bài nộp..." />
      ) : (
        <div className="flex min-h-0 flex-1">
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="grid min-h-0 flex-1 grid-cols-2 divide-x divide-line">
              <CodePane
                side="A"
                title={personName(d.a)}
                sub={d.a.computerName}
                files={d.filesA}
                file={fileA}
                onFile={setFileA}
                d={d}
                active={active}
                paneRef={paneA}
                onMatch={(i) => jump(i, 'A')}
              />
              <CodePane
                side="B"
                title={personName(d.b)}
                sub={d.b.computerName}
                files={d.filesB}
                file={fileB}
                onFile={setFileB}
                d={d}
                active={active}
                paneRef={paneB}
                onMatch={(i) => jump(i, 'B')}
              />
            </div>
          </div>

          <aside className="flex w-[340px] shrink-0 flex-col gap-4 overflow-y-auto border-l border-line bg-surface p-4">
            <SimilarityPrinciple />
            {d.reasons.length > 0 && (
              <section>
                <h3 className="mb-1 text-xs font-semibold">Lý do được đưa lên</h3>
                <ul className="list-disc space-y-0.5 pl-4 text-xs text-ink/85">
                  {d.reasons.map((r, i) => (
                    <li key={`${r.code}-${i}`}>{r.text}</li>
                  ))}
                </ul>
              </section>
            )}
            <section>
              <h3 className="mb-1 text-xs font-semibold">Đoạn giống ({d.matches.length})</h3>
              {!d.matches.length ? (
                <p className="text-xs text-muted">Không có đoạn trùng (sau khi bỏ code mẫu của đề).</p>
              ) : (
                <ul className="space-y-1">
                  {d.matches.map((m, i) => {
                    const c = matchColor(i);
                    return (
                      <li key={i}>
                        <button
                          type="button"
                          onClick={() => jumpBoth(i)}
                          className={cx('flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-xs hover:bg-surface2', active === i && 'bg-surface2 ring-1 ring-line-strong')}
                        >
                          <span className="h-3 w-3 shrink-0 rounded-sm" style={{ background: c.fill, border: `2px solid ${c.edge}` }} />
                          <span className="num min-w-0 truncate">
                            {m.fileA} {m.linesA[0]}–{m.linesA[1]} ↔ {m.fileB} {m.linesB[0]}–{m.linesB[1]}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              <p className="mt-1 text-2xs text-muted">Bấm vào đoạn tô màu ở một bên để cuộn bên kia tới đoạn tương ứng.</p>
            </section>

            <section className="rounded-xl border border-line p-3">
              <div className="mb-2 flex items-center gap-2">
                <h3 className="text-xs font-semibold">Đánh giá của {readOnly ? 'giảng viên' : 'bạn'}</h3>
                <Badge size="sm" tone={SIM_REVIEW_TONE[d.reviewStatus]}>
                  {SIM_REVIEW_LABEL[d.reviewStatus]}
                </Badge>
              </div>
              {d.reviewedBy != null && (
                <p className="mb-1.5 text-2xs text-muted">
                  {String(d.reviewedBy)}
                  {d.reviewedAt && ` · ${fmtDateTime(d.reviewedAt)}`}
                </p>
              )}
              {readOnly ? (
                d.reviewNote ? (
                  <p className="whitespace-pre-wrap text-xs text-ink/85">{d.reviewNote}</p>
                ) : (
                  <p className="text-xs text-muted">Không có ghi chú.</p>
                )
              ) : (
                <>
                  <textarea
                    className="field resize-y text-xs"
                    rows={3}
                    maxLength={SIM_NOTE_MAX}
                    value={note}
                    onChange={(e) => setNote(e.target.value.slice(0, SIM_NOTE_MAX))}
                    placeholder="Ghi chú (không bắt buộc)"
                    aria-label="Ghi chú đánh giá"
                  />
                  <div className="num mt-0.5 text-right text-2xs text-muted">
                    {note.length}/{SIM_NOTE_MAX}
                  </div>
                  <div className="mt-1.5 flex flex-col gap-1.5">
                    <Button size="sm" variant="outline" icon={<CheckCircle2 className="h-3.5 w-3.5 text-ok" />} loading={saving === 'NOT_COPIED'} disabled={saving != null} onClick={() => void review('NOT_COPIED')}>
                      Không chép (giống do đề)
                    </Button>
                    <Button size="sm" variant="outline" icon={<HelpCircle className="h-3.5 w-3.5 text-warn" />} loading={saving === 'SUSPECTED'} disabled={saving != null} onClick={() => void review('SUSPECTED')}>
                      Nghi chép
                    </Button>
                    <Button size="sm" variant="ghost" icon={<RotateCcw className="h-3.5 w-3.5" />} loading={saving === 'PENDING'} disabled={saving != null || d.reviewStatus === 'PENDING'} onClick={() => void review('PENDING')}>
                      Đặt lại
                    </Button>
                  </div>
                  <p className="mt-2 text-2xs leading-relaxed text-muted">Đánh giá chỉ là ghi nhận của bạn – hệ thống không tự trừ điểm.</p>
                </>
              )}
            </section>
          </aside>
        </div>
      )}
    </div>,
    document.body,
  );
}

function CodePane({
  side,
  title,
  sub,
  files,
  file,
  onFile,
  d,
  active,
  paneRef,
  onMatch,
}: {
  side: Side;
  title: string;
  sub: string;
  files: { path: string; content: string }[];
  file: string | null;
  onFile: (f: string) => void;
  d: SimilarityPairDetail;
  active: number | null;
  paneRef: React.RefObject<HTMLDivElement>;
  onMatch: (idx: number) => void;
}) {
  const content = files.find((f) => f.path === file)?.content ?? '';
  const lines = useMemo(() => codeLines(content), [content]);
  const deco = useMemo(() => (file ? lineDecorations(lines.length, d.matches, side, file) : []), [lines.length, d.matches, side, file]);
  const counts = useMemo(() => matchCountByFile(d.matches, side), [d.matches, side]);
  return (
    <div className="flex min-h-0 min-w-0 flex-col">
      <div className="flex items-center gap-2 border-b border-line bg-surface2/50 px-3 py-1.5">
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs font-semibold">{title}</div>
          <div className="truncate text-2xs text-muted">{sub}</div>
        </div>
        {files.length > 0 ? (
          <select className="field !w-auto max-w-[60%] font-mono text-xs" aria-label={`Chọn file bên ${side === 'A' ? 'trái' : 'phải'}`} value={file ?? ''} onChange={(e) => onFile(e.target.value)}>
            {files.map((f) => (
              <option key={f.path} value={f.path}>
                {f.path}
                {counts[f.path] ? ` (${counts[f.path]} đoạn)` : ''}
              </option>
            ))}
          </select>
        ) : (
          <span className="text-2xs text-muted">Không có file .java</span>
        )}
      </div>
      <div ref={paneRef} className="relative min-h-0 flex-1 overflow-auto bg-surface py-1 font-mono text-xs leading-5">
        {!files.length ? (
          <Empty icon={<FileCode2 />} title="Không có mã nguồn" compact />
        ) : (
          lines.map((text, i) => {
            const m = deco[i];
            const c = m != null ? matchColor(m) : null;
            const isStart = m != null && (i === 0 || deco[i - 1] !== m);
            return (
              <div
                key={i}
                data-line={i + 1}
                onClick={m != null ? () => onMatch(m) : undefined}
                title={m != null ? 'Bấm để cuộn bên kia tới đoạn tương ứng' : undefined}
                className={cx('flex whitespace-pre', m != null && 'cursor-pointer', m != null && active === m && 'brightness-110')}
                style={c ? { background: c.fill, boxShadow: `inset 3px 0 0 ${c.edge}${active === m ? `, inset 0 ${isStart ? 1 : 0}px 0 ${c.edge}` : ''}` } : undefined}
              >
                <span className="num w-12 shrink-0 select-none pr-3 text-right text-muted/70">{i + 1}</span>
                <span className="pr-4">{text || ' '}</span>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
