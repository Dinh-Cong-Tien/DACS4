// v1.9 – hiển thị 1 câu hỏi (mọi loại) kèm đáp án đúng – chỉ dùng trên Admin App (không gửi xuống máy trạm).
import type { ExamQuestion } from '../api/types';
import { QUESTION_TYPE_LABEL, fmtPoints, isCorrectOption, qOptions, qType } from '../lib/examStats';
import type { ExamSummaryInfo } from '../lib/examStats';
import { Badge, cx } from './ui';

export function QuestionMeta({ q, showType }: { q: ExamQuestion; showType: boolean }) {
  const t = qType(q);
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5">
      {showType && (
        <Badge size="sm" tone={t === 'SINGLE' ? 'muted' : t === 'MULTIPLE' ? 'accent' : t === 'TRUE_FALSE' ? 'info' : 'warn'}>
          {QUESTION_TYPE_LABEL[t]}
        </Badge>
      )}
      <span className="num text-2xs text-muted">{fmtPoints(q.points ?? 1)} đ</span>
    </span>
  );
}

/** Phương án / đáp án của câu: compact = xem trước trong hộp tạo đề. */
export function QuestionAnswers({ q, compact }: { q: ExamQuestion; compact?: boolean }) {
  const t = qType(q);
  if (t === 'SHORT') {
    const answers = Array.isArray(q.correctAnswer) ? q.correctAnswer : [q.correctAnswer];
    return (
      <div className={cx('flex flex-wrap items-center gap-1.5', compact ? 'text-xs' : 'text-sm')}>
        <span className="text-muted">Đáp án chấp nhận:</span>
        {answers.map((a) => (
          <span key={a} className={cx('rounded-md border border-ok/40 bg-ok/[0.08] font-semibold text-ok', compact ? 'px-1.5 py-0.5' : 'px-2.5 py-1')}>
            {a}
          </span>
        ))}
        <span className="text-2xs text-muted">(không phân biệt hoa/thường, bỏ khoảng trắng thừa)</span>
      </div>
    );
  }
  const opts = qOptions(q);
  if (compact) {
    return (
      <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 text-xs">
        {opts.map((o) => (
          <span key={o} className={isCorrectOption(q, o) ? 'font-semibold text-ok' : 'text-ink/85'}>
            {o}
          </span>
        ))}
      </div>
    );
  }
  return (
    <div className="grid grid-cols-2 gap-2 text-sm lg:grid-cols-4">
      {opts.map((o) => (
        <span
          key={o}
          className={cx('rounded-lg border px-2.5 py-1.5', isCorrectOption(q, o) ? 'border-ok/40 bg-ok/[0.08] font-semibold text-ok' : 'border-line bg-surface2/60 text-ink/85')}
        >
          {o}
        </span>
      ))}
    </div>
  );
}

export function QuestionImage({ src, compact }: { src?: string; compact?: boolean }) {
  if (!src) return null;
  return <img src={src} alt="Hình minh họa câu hỏi" className={cx('rounded-lg border border-line bg-surface2 object-contain', compact ? 'max-h-28' : 'max-h-64')} />;
}

/** Tóm tắt đề: số câu theo loại, tổng điểm, ngân hàng câu hỏi. */
export function ExamSummaryStrip({ s, termUser }: { s: ExamSummaryInfo; termUser: string }) {
  const types = (['SINGLE', 'MULTIPLE', 'TRUE_FALSE', 'SHORT'] as const).filter((k) => s.byType[k] > 0);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
      <span>
        <b className="num">{s.total}</b> câu
      </span>
      {types.map((k) => (
        <span key={k} className="text-ink/85">
          {QUESTION_TYPE_LABEL[k]}: <b className="num">{s.byType[k]}</b>
        </span>
      ))}
      <span className="text-ink/85">
        Tổng điểm: <b className="num">{fmtPoints(s.totalPoints)}</b>
      </span>
      {s.withImage > 0 && (
        <span className="text-ink/85">
          Có ảnh: <b className="num">{s.withImage}</b>
        </span>
      )}
      {s.pickCount != null ? (
        <Badge size="sm" tone="accent">
          Ngân hàng câu hỏi · mỗi máy nhận {s.pickCount}/{s.total} câu ngẫu nhiên
        </Badge>
      ) : (
        <span className="text-muted">Mọi máy {termUser} làm toàn bộ đề</span>
      )}
    </div>
  );
}
