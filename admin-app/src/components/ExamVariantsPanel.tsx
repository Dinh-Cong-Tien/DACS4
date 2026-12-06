// v1.17 – Chi tiết ca thi: thẻ "Đề thi" (nguồn + cách phát), tab "Mã đề" (sơ đồ tô màu 21.10, máy theo mã đề, "Xem đề" 21.11)
// và hộp xem đề có đáp án đúng thứ tự máy thấy (theo mã đề hoặc theo máy).
import { CheckCircle2, Eye, FileQuestion, Info, Layers, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/endpoints';
import { errorMessage } from '../api/http';
import type { ExamData, ExamPreview, ExamQuestion, ExamStatus, ExamVariants } from '../api/types';
import { MODE_LABEL, examModeOf, groupByVariant, variantCodes, variantColor, variantLabel } from '../lib/examMatrix';
import { fmtPoints } from '../lib/examStats';
import { DIFFICULTY_LABEL, DIFFICULTY_TONE } from '../lib/questionBank';
import { useTerms } from '../store/termsStore';
import { QuestionAnswers, QuestionImage, QuestionMeta } from './ExamQuestionView';
import { Badge, Button, Callout, Card, ErrorState, Loading, Modal, Spinner, cx } from './ui';
import { VariantSeatMap, type VariantCell } from './VariantSeatMap';

/** Số câu mỗi máy nhận: Σpick (sections) / pickCount / toàn bộ. */
export function perMachineCount(d: ExamData): number {
  if (d.sections?.length) return d.sections.reduce((a, s) => a + s.pick, 0);
  return d.pickCount ?? d.questions.length;
}
/** pickCount tương đương để dùng các tóm tắt v1.9 (null = mọi máy làm toàn bộ đề). */
export function effectivePick(d: ExamData): number | null {
  if (d.sections?.length) return perMachineCount(d);
  return d.pickCount ?? null;
}

export function modeText(d: ExamData): string {
  const m = examModeOf(d);
  if (m === 'VARIANTS') {
    const codes = variantCodes(d.variants!.count);
    return `Theo mã đề – ${codes.length} mã (${codes[0]}–${codes[codes.length - 1]}), xếp theo chỗ ngồi`;
  }
  if (m === 'PER_MACHINE') return MODE_LABEL.PER_MACHINE;
  return d.pickCount != null ? `Mỗi máy rút ngẫu nhiên ${d.pickCount}/${d.questions.length} câu` : 'Mọi máy làm toàn bộ đề (xáo thứ tự)';
}

/** Thẻ "Đề thi": nguồn (Ngân hàng · ma trận / File JSON) và cách phát. */
export function ExamSourceCard({ data }: { data: ExamData }) {
  const tm = useTerms();
  const matrix = data.source?.type === 'BANK' ? data.source.matrix ?? [] : [];
  const fromBank = data.source?.type === 'BANK';
  return (
    <Card title="Đề thi" icon={<FileQuestion />} className="mt-6" bodyClassName="p-4">
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-xs text-muted">Nguồn</dt>
          <dd className="font-medium">{fromBank ? `Ngân hàng câu hỏi · ma trận ${matrix.length} dòng` : 'File JSON'}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Cách phát đề</dt>
          <dd className="font-medium">{modeText(data)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Mỗi máy nhận</dt>
          <dd className="font-medium">
            <span className="num">{perMachineCount(data)}</span> câu <span className="text-xs font-normal text-muted">(kho của đề {data.questions.length} câu)</span>
          </dd>
        </div>
      </dl>
      {matrix.length > 0 ? (
        <div className="mt-3 overflow-x-auto rounded-xl border border-line">
          <table className="table-base">
            <thead>
              <tr>
                <th className="w-8 text-right">#</th>
                <th>Chủ đề</th>
                <th className="w-32">Độ khó</th>
                <th className="w-20 text-right">Số câu</th>
                <th className="w-24 text-right">Điểm/câu</th>
                <th className="w-28 text-right">Kho của dòng</th>
              </tr>
            </thead>
            <tbody>
              {matrix.map((r, i) => {
                const sec = data.sections?.[i];
                return (
                  <tr key={i}>
                    <td className="num text-right text-xs text-muted">{i + 1}</td>
                    <td className="font-medium">{r.topic}</td>
                    <td>{r.difficulty ? <Badge size="sm" tone={DIFFICULTY_TONE[r.difficulty]}>{DIFFICULTY_LABEL[r.difficulty]}</Badge> : <span className="text-xs text-muted">Mọi độ khó</span>}</td>
                    <td className="num text-right">{r.count}</td>
                    <td className="num text-right text-xs">{r.points != null ? fmtPoints(r.points) : <span className="text-muted">theo câu</span>}</td>
                    <td className="num text-right text-xs text-muted">{sec ? `${sec.questionIds.length} câu` : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : data.sections?.length ? (
        <ul className="mt-3 flex flex-wrap gap-2 text-xs">
          {data.sections.map((s, i) => (
            <li key={i} className="rounded-lg border border-line bg-surface2/60 px-2 py-1">
              {s.name}: <b className="num">{s.pick}</b>/{s.questionIds.length} câu
            </li>
          ))}
        </ul>
      ) : null}
      <p className="mt-2 text-2xs text-muted">Chủ đề, độ khó và mã nguồn câu hỏi chỉ dùng để thống kê – không gửi xuống máy {tm.user}.</p>
    </Card>
  );
}

export type PreviewTarget = { variant: number } | { computerId: number; computerName: string };

/** Tab "Mã đề" (chế độ MÃ ĐỀ). */
export function VariantsTab({ examId, examStatus, onPreview }: { examId: number; examStatus: ExamStatus; onPreview: (t: PreviewTarget) => void }) {
  const tm = useTerms();
  const [data, setData] = useState<ExamVariants | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await api.examVariants(examId));
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [examId]);
  useEffect(() => {
    void load();
  }, [load, examStatus]);

  if (error && !data) return <ErrorState className="m-5" title="Không tải được phân bổ mã đề" message={error} onRetry={() => void load()} />;
  if (!data) return <Loading text="Đang tải phân bổ mã đề..." />;
  const planned = data.planned ?? data.assignments.some((a) => a.planned);
  const cells: VariantCell[] = data.assignments.map((a) => ({ computerId: a.computerId, name: a.computerName, code: a.variantCode, row: a.seatRow, col: a.seatCol }));
  const groups = groupByVariant(data.assignments, data.count);
  return (
    <div className="space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm">
          <b className="num">{data.count}</b> mã đề ({variantCodes(data.count).join(', ')}) · máy ngồi cạnh nhau nhận mã đề khác nhau
          {data.count >= 4 ? ' (kể cả ngồi chéo)' : ' (trên / dưới / trái / phải)'}.
        </div>
        <Button size="sm" icon={<RefreshCw className={cx('h-3.5 w-3.5', loading && 'animate-spin')} />} disabled={loading} onClick={() => void load()}>
          Làm mới
        </Button>
      </div>
      {planned && (
        <Callout tone="info" icon={<Info />}>
          Phân bổ <b>dự kiến</b> theo sơ đồ chỗ ngồi hiện tại – mã đề chính thức được gán khi bắt đầu {tm.exam}. Đã gán thì không đổi (kể cả khi đổi chỗ hay kết nối lại).
        </Callout>
      )}
      {data.layout ? (
        <VariantSeatMap rows={data.layout.rows} cols={data.layout.cols} count={data.count} cells={cells} />
      ) : (
        <div className="text-xs text-muted">Phòng chưa có sơ đồ chỗ ngồi.</div>
      )}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {groups.map((g) => (
          <section key={g.code} className="rounded-xl border border-line bg-surface2/40" aria-label={variantLabel(g.code)}>
            <header className="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
              <span className="flex items-center gap-2 text-sm font-semibold">
                <span className="h-3 w-3 rounded-sm" style={{ background: variantColor(g.code) }} />
                {variantLabel(g.code)}
                <span className="num text-xs font-normal text-muted">· {g.items.length} máy</span>
              </span>
              <Button size="xs" icon={<Eye className="h-3.5 w-3.5" />} aria-label={`Xem đề mã ${g.code}`} onClick={() => onPreview({ variant: g.code })}>
                Xem đề
              </Button>
            </header>
            <div className="px-3 py-2 text-xs text-ink/85">
              {g.items.length ? (
                [...g.items]
                  .sort((a, b) => a.computerName.localeCompare(b.computerName, 'vi', { numeric: true }))
                  .map((a) => a.computerName)
                  .join(', ')
              ) : (
                <span className="text-muted">Chưa có máy</span>
              )}
            </div>
          </section>
        ))}
      </div>
      {data.sections.length > 0 && (
        <div className="text-2xs text-muted">
          Mỗi mã đề gồm: {data.sections.map((s) => `${s.name} ${s.pick}/${s.poolSize}`).join(' · ')}
        </div>
      )}
    </div>
  );
}

/** Hộp xem đề (21.11) – có đáp án, đúng thứ tự & chữ cái phương án như máy thấy. */
export function ExamPreviewDialog({ examId, target, onClose }: { examId: number; target: PreviewTarget; onClose: () => void }) {
  const tm = useTerms();
  const [data, setData] = useState<ExamPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const by = 'variant' in target ? { variant: target.variant } : { computerId: target.computerId };
  const key = JSON.stringify(by);
  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await api.examPreview(examId, JSON.parse(key)));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [examId, key]);
  useEffect(() => {
    setData(null);
    void load();
  }, [load]);

  const title = 'variant' in target ? `Đề thi – ${variantLabel(target.variant)}` : `Đề của máy ${target.computerName}`;
  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      icon={<Layers />}
      subtitle={
        <>
          Có đáp án · đúng thứ tự câu và phương án như máy thấy{data?.variantCode != null && !('variant' in target) ? ` · ${variantLabel(data.variantCode)}` : ''}
        </>
      }
      width="max-w-4xl"
      footer={<Button onClick={onClose}>Đóng</Button>}
    >
      {error ? (
        <ErrorState title="Không tải được đề" message={error} onRetry={() => void load()} />
      ) : !data ? (
        <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted">
          <Spinner /> Đang tải đề...
        </div>
      ) : (
        <>
          <div className="mb-2 flex items-center gap-2 text-xs text-muted">
            <CheckCircle2 className="h-3.5 w-3.5 text-ok" /> {data.questions.length} câu · tổng {fmtPoints(data.questions.reduce((a, q) => a + (q.points ?? 1), 0))} điểm · đáp án đúng tô xanh (không gửi xuống máy {tm.user}).
          </div>
          <ol className="max-h-[60vh] divide-y divide-line overflow-y-auto rounded-xl border border-line">
            {[...data.questions]
              .sort((a, b) => a.displayIndex - b.displayIndex)
              .map((p) => {
                const q: ExamQuestion = { id: p.id, type: p.type, question: p.question, correctAnswer: p.correctAnswer, points: p.points };
                if (p.options) q.options = p.options;
                if (p.image) q.image = p.image;
                return (
                  <li key={`${p.displayIndex}-${p.id}`} className="px-4 py-3">
                    <div className="flex gap-3 text-sm">
                      <span className="num grid h-6 min-w-[24px] shrink-0 place-items-center rounded-md bg-accent/10 px-1 text-2xs font-semibold text-accent">{p.displayIndex}</span>
                      <span className="flex-1 font-medium">{p.question}</span>
                      <span className="flex shrink-0 items-center gap-1.5">
                        {p.topic && <span className="max-w-[160px] truncate text-2xs text-muted">{p.topic}</span>}
                        {p.difficulty && (
                          <Badge size="sm" tone={DIFFICULTY_TONE[p.difficulty]}>
                            {DIFFICULTY_LABEL[p.difficulty]}
                          </Badge>
                        )}
                        <QuestionMeta q={q} showType />
                      </span>
                    </div>
                    {q.image && (
                      <div className="mt-2 pl-9">
                        <QuestionImage src={q.image} compact />
                      </div>
                    )}
                    <div className="mt-2 pl-9">
                      <QuestionAnswers q={q} compact />
                    </div>
                  </li>
                );
              })}
          </ol>
        </>
      )}
    </Modal>
  );
}

/** Ô "Mã đề" trong bảng điểm. */
export function VariantChip({ code }: { code: number | null | undefined }) {
  if (code == null) return <span className="text-muted">—</span>;
  const c = variantColor(code);
  return (
    <span className="num inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs font-semibold" style={{ borderColor: `${c}88`, background: `${c}1f`, color: c }}>
      {code}
    </span>
  );
}

