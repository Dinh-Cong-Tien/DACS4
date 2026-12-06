// v1.9 – tab "Phân tích" của chi tiết bài kiểm tra (docs/03 Mục 4.7): thẻ tổng quan, phổ điểm, độ khó từng câu, ma trận người × câu.
import { AlertTriangle, BarChart3, Check, Clock, Grid3x3, Layers, ListOrdered, Minus, Sigma, Tags, Trophy, X } from 'lucide-react';
import { useMemo } from 'react';
import type { ExamAnalytics, ExamAnalyticsQuestion, ExamDetail } from '../api/types';
import {
  QUESTION_TYPE_LABEL,
  distributionBars,
  fmtCorrectAnswer,
  fmtPoints,
  fmtRate,
  histogramLabel,
  matrixCell,
  matrixCellText,
  matrixColumns,
  qOptions,
  questionNumbers,
  rateTone,
  sortedRows,
} from '../lib/examStats';
import { fmtDuration } from '../lib/format';
import { VARIANT_GAP_WARN, variantColor, variantGap, variantGapWarn, variantLabel } from '../lib/examMatrix';
import { DIFFICULTY_LABEL, DIFFICULTY_TONE } from '../lib/questionBank';
import { useTerms } from '../store/termsStore';
import { Badge, Empty, ErrorState, ProgressBar, Spinner, StatCard, TONE_TEXT, cx } from './ui';

export function ExamAnalyticsPanel({
  exam,
  analytics,
  loading,
  error,
  onRetry,
}: {
  exam: ExamDetail;
  analytics: ExamAnalytics | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}) {
  const tm = useTerms();
  if (error && !analytics) return <ErrorState className="m-5" title="Không tải được phân tích" message={error} onRetry={onRetry} />;
  if (!analytics) {
    return (
      <div className="flex items-center justify-center gap-2 py-14 text-sm text-muted">
        <Spinner className="h-4 w-4" /> Đang phân tích bài làm...
      </div>
    );
  }
  if (analytics.submissions === 0) {
    return (
      <Empty icon={<BarChart3 />} title="Chưa có dữ liệu để phân tích">
        Phổ điểm, độ khó từng câu và đáp án của từng {tm.user} sẽ hiện ở đây sau khi có bài nộp.
      </Empty>
    );
  }
  return <AnalyticsBody exam={exam} a={analytics} refreshing={loading} />;
}

function AnalyticsBody({ exam, a, refreshing }: { exam: ExamDetail; a: ExamAnalytics; refreshing: boolean }) {
  const tm = useTerms();
  const nums = useMemo(() => questionNumbers(exam.examData.questions), [exam]);
  const optCount = useMemo(() => new Map(exam.examData.questions.map((q) => [q.id, qOptions(q).length])), [exam]);
  return (
    <div className="space-y-6 p-5">
      <div className="flex items-center justify-between text-xs text-muted">
        <span>
          Dựa trên <b className="num text-ink">{a.submissions}</b> bài nộp · điểm tối đa của đề <b className="num text-ink">{fmtPoints(a.maxPoints)}</b> (quy về thang 10)
        </span>
        {refreshing && (
          <span className="flex items-center gap-1.5">
            <Spinner className="h-3.5 w-3.5" /> Đang cập nhật...
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Điểm trung bình" icon={<Sigma />} value={a.avgScore.toFixed(2)} hint={`Trên ${a.submissions} bài nộp`} />
        <StatCard label="Trung vị" icon={<ListOrdered />} tone="info" value={a.medianScore.toFixed(2)} hint={`Một nửa số ${tm.user} đạt từ ${a.medianScore.toFixed(2)} trở lên`} />
        <StatCard label="Cao nhất / thấp nhất" icon={<Trophy />} tone="ok" value={`${a.maxScore.toFixed(2)} / ${a.minScore.toFixed(2)}`} hint={`Chênh lệch ${(a.maxScore - a.minScore).toFixed(2)} điểm`} />
        <StatCard label="Thời gian làm bài TB" icon={<Clock />} tone="muted" value={fmtDuration(a.avgDurationSeconds)} hint={`Thời lượng cho phép ${exam.durationMinutes} phút`} />
      </div>

      <Histogram a={a} />

      {(a.byVariant?.length ?? 0) > 0 && <ByVariant a={a} />}
      {(a.byTopic?.length ?? 0) > 0 && <ByTopic a={a} />}

      <section>
        <SectionHead icon={<BarChart3 />} title="Độ khó từng câu" hint="Câu khó nhất (tỉ lệ đúng thấp nhất) ở trên cùng" />
        <div className="overflow-x-auto rounded-xl border border-line">
          <table className="table-base min-w-[980px]">
            <thead>
              <tr>
                <th className="w-14">Câu</th>
                <th>Nội dung</th>
                <th className="w-14 text-right">Điểm</th>
                <th className="w-44">Tỉ lệ đúng</th>
                <th className="w-20 text-right">Bỏ trống</th>
                <th className="w-32">Đáp án đúng</th>
                <th className="w-60">Phân bố lựa chọn / sai phổ biến</th>
              </tr>
            </thead>
            <tbody>
              {a.questions.map((q) => (
                <QuestionRow key={q.id} q={q} no={nums.get(q.id)} optionCount={optCount.get(q.id)} />
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <Matrix exam={exam} a={a} />
    </div>
  );
}

function SectionHead({ icon, title, hint }: { icon: React.ReactNode; title: string; hint?: string }) {
  return (
    <div className="mb-2 flex items-baseline gap-2">
      <span className="self-center text-muted [&>svg]:h-4 [&>svg]:w-4">{icon}</span>
      <h3 className="text-sm font-semibold">{title}</h3>
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </div>
  );
}

/** v1.17 – "So sánh giữa các mã đề": TB / thấp / cao mỗi mã; cảnh báo khi chênh TB ≥ 1,5 điểm. */
function ByVariant({ a }: { a: ExamAnalytics }) {
  const list = [...(a.byVariant ?? [])].sort((x, y) => x.variantCode - y.variantCode);
  const gap = variantGap(list);
  return (
    <section>
      <SectionHead icon={<Layers />} title="So sánh giữa các mã đề" hint="Điểm thang 10 theo từng mã đề" />
      {variantGapWarn(gap) && (
        <div className="mb-2 flex items-center gap-2 rounded-lg border border-warn/30 bg-warn/[0.07] px-3 py-2 text-xs text-warn" role="alert">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          Các mã đề có thể chưa tương đương – điểm trung bình chênh {gap!.toFixed(2).replace('.', ',')} điểm (ngưỡng {String(VARIANT_GAP_WARN).replace('.', ',')}).
        </div>
      )}
      <div className="overflow-x-auto rounded-xl border border-line">
        <table className="table-base">
          <thead>
            <tr>
              <th className="w-32">Mã đề</th>
              <th className="w-24 text-right">Bài nộp</th>
              <th>Điểm trung bình</th>
              <th className="w-24 text-right">Thấp nhất</th>
              <th className="w-24 text-right">Cao nhất</th>
            </tr>
          </thead>
          <tbody>
            {list.map((v) => (
              <tr key={v.variantCode}>
                <td>
                  <span className="inline-flex items-center gap-2 font-medium">
                    <span className="h-2.5 w-2.5 rounded-sm" style={{ background: variantColor(v.variantCode) }} />
                    {variantLabel(v.variantCode)}
                  </span>
                </td>
                <td className="num text-right">{v.submissions}</td>
                <td>
                  <div className="flex items-center gap-2">
                    <ProgressBar value={v.avgScore * 10} tone={v.avgScore < 5 ? 'crit' : v.avgScore >= 8 ? 'ok' : 'accent'} className="flex-1" />
                    <span className="num w-12 text-right text-xs font-semibold">{v.submissions ? v.avgScore.toFixed(2) : '—'}</span>
                  </div>
                </td>
                <td className="num text-right text-xs">{v.submissions ? v.minScore.toFixed(2) : '—'}</td>
                <td className="num text-right text-xs">{v.submissions ? v.maxScore.toFixed(2) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** v1.17 – "Theo chủ đề": tỉ lệ đúng mỗi chủ đề (thấp nhất trước). */
function ByTopic({ a }: { a: ExamAnalytics }) {
  const list = [...(a.byTopic ?? [])].sort((x, y) => x.correctRate - y.correctRate);
  return (
    <section>
      <SectionHead icon={<Tags />} title="Theo chủ đề" hint="Tỉ lệ trả lời đúng của các câu thuộc mỗi chủ đề – chủ đề yếu nhất ở trên" />
      <div className="space-y-1.5 rounded-xl border border-line bg-surface2/40 px-4 py-3">
        {list.map((t) => {
          const tone = rateTone(t.correctRate);
          return (
            <div key={t.topic} className="flex items-center gap-3 text-xs">
              <span className="w-48 truncate font-medium" title={t.topic}>
                {t.topic}
              </span>
              <ProgressBar value={t.correctRate * 100} tone={tone} className="flex-1" />
              <span className={cx('num w-12 text-right font-semibold', TONE_TEXT[tone])}>{fmtRate(t.correctRate)}</span>
              <span className="num w-20 text-right text-muted">{t.attempts} lượt</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function Histogram({ a }: { a: ExamAnalytics }) {
  const max = Math.max(1, ...a.histogram.map((h) => h.count));
  return (
    <section>
      <SectionHead icon={<BarChart3 />} title="Phổ điểm" hint="Số bài theo khoảng điểm (thang 10)" />
      <div className="rounded-xl border border-line bg-surface2/40 px-4 pb-2 pt-4">
        <div className="flex h-40 items-end gap-2">
          {a.histogram.map((h, i) => {
            const tone = h.from < 5 ? 'bg-crit/70' : h.from >= 8 ? 'bg-ok/70' : 'bg-accent/70';
            return (
              <div key={i} className="flex h-full flex-1 flex-col items-center justify-end gap-1" title={`${histogramLabel(h, i === a.histogram.length - 1)} điểm: ${h.count} bài`}>
                <span className={cx('num text-2xs', h.count ? 'text-ink' : 'text-muted/60')}>{h.count}</span>
                <div className={cx('w-full max-w-[56px] rounded-t-md transition-[height] duration-500', h.count ? tone : 'bg-surface3')} style={{ height: h.count ? `${(h.count / max) * 100}%` : '2px' }} />
              </div>
            );
          })}
        </div>
        <div className="mt-1 flex gap-2 border-t border-line pt-1">
          {a.histogram.map((h, i) => (
            <span key={i} className="num flex-1 text-center text-2xs text-muted">
              {histogramLabel(h, i === a.histogram.length - 1)}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}

function QuestionRow({ q, no, optionCount }: { q: ExamAnalyticsQuestion; no?: number; optionCount?: number }) {
  const tone = rateTone(q.correctRate);
  return (
    <tr className="align-top">
      <td className="num text-xs font-semibold text-accent">{no ?? `#${q.id}`}</td>
      <td>
        <div className="line-clamp-2 text-sm" title={q.question}>
          {q.question}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          <Badge size="sm" tone={q.type === 'SINGLE' ? 'muted' : q.type === 'MULTIPLE' ? 'accent' : q.type === 'TRUE_FALSE' ? 'info' : 'warn'}>
            {QUESTION_TYPE_LABEL[q.type] ?? q.type}
          </Badge>
          {q.difficulty && (
            <Badge size="sm" tone={DIFFICULTY_TONE[q.difficulty]} title="Độ khó gắn nhãn trong ngân hàng câu hỏi">
              {DIFFICULTY_LABEL[q.difficulty]}
            </Badge>
          )}
          {q.topic && <span className="text-2xs text-muted">{q.topic}</span>}
        </div>
      </td>
      <td className="num text-right text-xs">{fmtPoints(q.points)}</td>
      <td>
        <div className="flex items-center gap-2">
          <ProgressBar value={q.correctRate * 100} tone={tone} className="flex-1" />
          <span className={cx('num w-12 text-right text-xs font-semibold', TONE_TEXT[tone])}>{fmtRate(q.correctRate)}</span>
        </div>
        <div className="num mt-0.5 text-2xs text-muted">
          {q.correct}/{q.attempts} đúng
        </div>
      </td>
      <td className={cx('num text-right text-xs', q.blank ? 'text-warn' : 'text-muted')}>{q.blank}</td>
      <td className="text-xs font-semibold text-ok">{fmtCorrectAnswer(q.type, q.correctAnswer)}</td>
      <td>{q.type === 'SHORT' ? <TopAnswers q={q} /> : <Distribution q={q} optionCount={optionCount} />}</td>
    </tr>
  );
}

function Distribution({ q, optionCount }: { q: ExamAnalyticsQuestion; optionCount?: number }) {
  const bars = distributionBars(q, optionCount);
  const denom = Math.max(1, q.attempts);
  return (
    <div className="space-y-0.5">
      {bars.map((b) => (
        <div key={b.letter} className="flex items-center gap-1.5 text-2xs" title={`${b.letter}: ${b.count} lượt chọn${b.correct ? ' (đáp án đúng)' : ''}`}>
          <span className={cx('w-3 font-semibold', b.correct ? 'text-ok' : 'text-muted')}>{b.letter}</span>
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface3">
            <div className={cx('h-full rounded-full', b.correct ? 'bg-ok' : 'bg-muted/50')} style={{ width: `${Math.min(100, (b.count / denom) * 100)}%` }} />
          </div>
          <span className="num w-6 text-right text-muted">{b.count}</span>
        </div>
      ))}
    </div>
  );
}

function TopAnswers({ q }: { q: ExamAnalyticsQuestion }) {
  if (!q.topAnswers.length) return <span className="text-2xs text-muted">Không có câu trả lời sai</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {q.topAnswers.map((t) => (
        <span key={t.text} className="inline-flex items-center gap-1 rounded-md border border-crit/30 bg-crit/[0.06] px-1.5 py-0.5 text-2xs text-crit" title={`${t.count} người trả lời "${t.text}"`}>
          <span className="max-w-[140px] truncate">{t.text}</span>
          <span className="num opacity-70">×{t.count}</span>
        </span>
      ))}
    </div>
  );
}

function Matrix({ exam, a }: { exam: ExamDetail; a: ExamAnalytics }) {
  const tm = useTerms();
  const cols = useMemo(() => matrixColumns(a, exam.examData.questions), [a, exam]);
  const rows = useMemo(() => sortedRows(a), [a]);
  return (
    <section>
      <SectionHead icon={<Grid3x3 />} title={`Đáp án từng ${tm.user}`} hint="Di chuột lên ô để xem câu trả lời · ô trống = máy không nhận câu đó (ngân hàng câu hỏi)" />
      <div className="max-h-[560px] overflow-auto rounded-xl border border-line">
        <table className="w-max min-w-full border-collapse text-xs">
          <thead className="sticky top-0 z-[2] bg-surface2">
            <tr>
              <th className="sticky left-0 z-[3] min-w-[220px] border-b border-r border-line bg-surface2 px-3 py-2 text-left font-medium text-muted">{tm.User}</th>
              <th className="border-b border-line px-2 py-2 text-right font-medium text-muted">Điểm</th>
              {cols.map((c) => (
                <th key={c.id} className="min-w-[34px] border-b border-line px-1 py-2 text-center font-medium text-muted" title={`Câu ${c.no}: ${c.q.question}\nĐáp án: ${fmtCorrectAnswer(c.q.type, c.q.correctAnswer)} · ${fmtRate(c.q.correctRate)} đúng`}>
                  {c.no}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.computerName}-${r.studentCode}`} className="hover:bg-surface2/60">
                <td className="sticky left-0 z-[1] border-b border-r border-line bg-surface px-3 py-1.5">
                  <div className="truncate font-medium">{r.studentName || '—'}</div>
                  <div className="truncate text-2xs text-muted">
                    {r.computerName}
                    {r.studentCode && r.studentCode !== 'UNKNOWN' ? ` · ${r.studentCode}` : ''}
                  </div>
                </td>
                <td className={cx('num border-b border-line px-2 text-right font-semibold', r.score < 5 ? 'text-crit' : r.score >= 8 ? 'text-ok' : 'text-ink')}>{r.score.toFixed(2)}</td>
                {cols.map((c) => {
                  const cell = matrixCell(r.answers[String(c.id)]);
                  return (
                    <td key={c.id} className="border-b border-line px-1 text-center" title={`Câu ${c.no} – ${matrixCellText(cell)}`}>
                      {cell.kind === 'correct' ? (
                        <Check className="mx-auto h-3.5 w-3.5 text-ok" aria-label="Đúng" />
                      ) : cell.kind === 'wrong' ? (
                        <X className="mx-auto h-3.5 w-3.5 text-crit" aria-label="Sai" />
                      ) : cell.kind === 'blank' ? (
                        <Minus className="mx-auto h-3.5 w-3.5 text-warn" aria-label="Bỏ trống" />
                      ) : (
                        <span className="text-muted/40">·</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-1.5 flex flex-wrap gap-4 text-2xs text-muted">
        <span className="flex items-center gap-1">
          <Check className="h-3 w-3 text-ok" /> Đúng
        </span>
        <span className="flex items-center gap-1">
          <X className="h-3 w-3 text-crit" /> Sai
        </span>
        <span className="flex items-center gap-1">
          <Minus className="h-3 w-3 text-warn" /> Bỏ trống
        </span>
        <span className="flex items-center gap-1">
          <span className="text-muted/40">·</span> Không nhận câu này
        </span>
      </div>
    </section>
  );
}
