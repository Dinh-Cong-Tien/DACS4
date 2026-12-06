// v1.17 – hộp "Soạn câu hỏi" của ngân hàng câu hỏi (docs/06 Mục 15): loại câu, nội dung, phương án (thêm / xóa / sắp xếp,
// đánh dấu đúng), đáp án chấp nhận, điểm, ảnh, chủ đề (gợi ý), độ khó, Dùng chung + xem trước như sinh viên thấy.
import { AlertTriangle, ArrowDown, ArrowUp, Check, ImagePlus, PencilLine, Plus, Trash2, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { api } from '../api/endpoints';
import { apiError } from '../api/http';
import type { BankQuestion, Difficulty, QuestionType } from '../api/types';
import { fmtCorrectAnswer, fmtPoints } from '../lib/examStats';
import { imageIssue, MAX_SHORT_ANSWERS } from '../lib/examValidator';
import { DIFFICULTIES, DIFFICULTY_LABEL, TYPE_LABEL, draftFromQuestion, draftToContent, emptyDraft, parsePoints, type QuestionDraft } from '../lib/questionBank';
import { useTerms } from '../store/termsStore';
import { Button, IconButton, Modal, Segmented, Toggle, cx, toast } from './ui';

const LETTERS = 'ABCDEF';
const TYPES: QuestionType[] = ['SINGLE', 'MULTIPLE', 'TRUE_FALSE', 'SHORT'];

export type EditorMode = { kind: 'create'; topic?: string } | { kind: 'edit'; q: BankQuestion } | { kind: 'copy'; q: BankQuestion };

export function QuestionEditor({
  mode,
  topics,
  onClose,
  onSaved,
}: {
  mode: EditorMode;
  topics: string[];
  onClose: () => void;
  onSaved: (q: BankQuestion) => void;
}) {
  const tm = useTerms();
  const [d, setD] = useState<QuestionDraft>(() =>
    mode.kind === 'create' ? emptyDraft(mode.topic ?? '') : { ...draftFromQuestion(mode.q), shared: mode.kind === 'copy' ? false : mode.q.shared },
  );
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState<'save' | 'next' | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const qRef = useRef<HTMLTextAreaElement>(null);
  const set = (patch: Partial<QuestionDraft>) => {
    setD((x) => ({ ...x, ...patch }));
    setServerError(null);
  };
  const result = draftToContent(d);
  const showErrors = tried && result.errors.length > 0;

  const setType = (type: QuestionType) => {
    const patch: Partial<QuestionDraft> = { type };
    if ((type === 'SINGLE' || type === 'MULTIPLE') && d.options.length < 2) patch.options = ['', '', '', ''];
    if (type === 'SINGLE' && d.correct.length !== 1) patch.correct = [d.correct[0] ?? 0];
    set(patch);
  };
  const setOption = (i: number, v: string) => set({ options: d.options.map((o, k) => (k === i ? v : o)) });
  const toggleCorrect = (i: number) => {
    if (d.type === 'SINGLE') set({ correct: [i] });
    else set({ correct: d.correct.includes(i) ? d.correct.filter((x) => x !== i) : [...d.correct, i] });
  };
  const moveOption = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= d.options.length) return;
    const opts = [...d.options];
    [opts[i], opts[j]] = [opts[j], opts[i]];
    const map = (x: number) => (x === i ? j : x === j ? i : x);
    set({ options: opts, correct: d.correct.map(map) });
  };
  const removeOption = (i: number) => {
    if (d.options.length <= 2) return;
    set({ options: d.options.filter((_, k) => k !== i), correct: d.correct.filter((x) => x !== i).map((x) => (x > i ? x - 1 : x)) });
  };

  const pickImage = async (f: File) => {
    if (!/^image\/(png|jpeg)$/.test(f.type)) {
      toast('error', 'Ảnh không hợp lệ', 'Chỉ nhận ảnh PNG hoặc JPEG.');
      return;
    }
    const url = await new Promise<string>((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result));
      r.onerror = () => rej(r.error);
      r.readAsDataURL(f);
    });
    const issue = imageIssue(url);
    if (issue) toast('error', 'Ảnh không hợp lệ', issue);
    else set({ image: url });
  };

  const save = async (next: boolean) => {
    setTried(true);
    if (!result.content) return;
    setBusy(next ? 'next' : 'save');
    try {
      const body = { topic: d.topic.trim(), difficulty: d.difficulty, shared: d.shared, content: result.content };
      const q = mode.kind === 'edit' ? await api.bankUpdate(mode.q.id, body) : await api.bankCreate(body);
      onSaved(q);
      if (next) {
        toast('success', 'Đã lưu câu hỏi', `#${q.id} · ${d.topic.trim()}`);
        setD({ ...emptyDraft(d.topic, d.difficulty, d.shared), type: d.type, points: d.points });
        setTried(false);
        setTimeout(() => qRef.current?.focus(), 0);
      } else {
        toast('success', mode.kind === 'edit' ? 'Đã cập nhật câu hỏi' : 'Đã lưu câu hỏi', `#${q.id} · ${d.topic.trim()}`);
        onClose();
      }
    } catch (e) {
      setServerError(apiError(e).message);
    } finally {
      setBusy(null);
    }
  };

  const title = mode.kind === 'edit' ? `Sửa câu hỏi #${mode.q.id}` : mode.kind === 'copy' ? 'Nhân bản câu hỏi' : 'Soạn câu hỏi';
  const choice = d.type === 'SINGLE' || d.type === 'MULTIPLE';

  return (
    <Modal
      open
      onClose={onClose}
      dismissable={!busy}
      title={title}
      icon={<PencilLine />}
      subtitle={mode.kind === 'copy' ? `Bản sao từ câu #${mode.q.id}${mode.q.mine ? '' : ` của ${mode.q.ownerUsername ?? 'giảng viên khác'}`} – sửa rồi lưu vào kho của bạn.` : undefined}
      width="max-w-6xl"
      footer={
        <>
          {(showErrors || serverError) && (
            <span className="mr-auto flex items-center gap-1.5 text-xs text-crit">
              <AlertTriangle className="h-3.5 w-3.5" /> {serverError ?? `Còn ${result.errors.length} lỗi cần sửa`}
            </span>
          )}
          <Button onClick={onClose} disabled={!!busy}>
            Hủy
          </Button>
          {mode.kind !== 'edit' && (
            <Button loading={busy === 'next'} disabled={!!busy} onClick={() => void save(true)}>
              Lưu và soạn câu tiếp
            </Button>
          )}
          <Button variant="primary" loading={busy === 'save'} disabled={!!busy} onClick={() => void save(false)}>
            Lưu
          </Button>
        </>
      }
    >
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-4">
          <div>
            <div className="label">Loại câu</div>
            <Segmented label="Loại câu" value={d.type} onChange={setType} items={TYPES.map((t) => ({ key: t, label: TYPE_LABEL[t] }))} />
          </div>
          <div>
            <label className="label" htmlFor="qb-question">
              Nội dung câu hỏi
            </label>
            <textarea
              id="qb-question"
              ref={qRef}
              data-autofocus
              className="input min-h-[88px] py-2"
              value={d.question}
              onChange={(e) => set({ question: e.target.value })}
              placeholder="Ví dụ: Giao thức nào cung cấp kết nối tin cậy ở tầng Transport?"
            />
          </div>

          {choice && (
            <div>
              <div className="label">Phương án {d.type === 'SINGLE' ? '(bấm ô tròn để chọn đáp án đúng)' : '(đánh dấu mọi đáp án đúng)'}</div>
              <ol className="space-y-1.5">
                {d.options.map((o, i) => {
                  const ok = d.correct.includes(i);
                  return (
                    <li key={i} className="flex items-center gap-2">
                      <button
                        type="button"
                        role={d.type === 'SINGLE' ? 'radio' : 'checkbox'}
                        aria-checked={ok}
                        aria-label={`Đáp án đúng ${LETTERS[i]}`}
                        title="Đánh dấu là đáp án đúng"
                        onClick={() => toggleCorrect(i)}
                        className={cx(
                          'grid h-6 w-6 shrink-0 place-items-center border transition',
                          d.type === 'SINGLE' ? 'rounded-full' : 'rounded-md',
                          ok ? 'border-ok bg-ok text-white' : 'border-line-strong text-transparent hover:border-ok/60',
                        )}
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                      <span className="w-4 text-xs font-semibold text-muted">{LETTERS[i]}.</span>
                      <input className={cx('input flex-1', ok && 'border-ok/50')} aria-label={`Phương án ${LETTERS[i]}`} value={o} onChange={(e) => setOption(i, e.target.value)} />
                      <IconButton aria-label="Đưa lên" title="Đưa lên" disabled={i === 0} onClick={() => moveOption(i, -1)}>
                        <ArrowUp className="h-3.5 w-3.5" />
                      </IconButton>
                      <IconButton aria-label="Đưa xuống" title="Đưa xuống" disabled={i === d.options.length - 1} onClick={() => moveOption(i, 1)}>
                        <ArrowDown className="h-3.5 w-3.5" />
                      </IconButton>
                      <IconButton aria-label="Xóa phương án" title="Xóa phương án" disabled={d.options.length <= 2} onClick={() => removeOption(i)}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </IconButton>
                    </li>
                  );
                })}
              </ol>
              <Button size="sm" variant="ghost" className="mt-1.5" icon={<Plus className="h-3.5 w-3.5" />} disabled={d.options.length >= 6} onClick={() => set({ options: [...d.options, ''] })}>
                Thêm phương án
              </Button>
            </div>
          )}

          {d.type === 'TRUE_FALSE' && (
            <div>
              <div className="label">Đáp án đúng</div>
              <Segmented
                label="Đáp án đúng"
                value={d.tf}
                onChange={(v) => set({ tf: v })}
                items={[
                  { key: 'A', label: 'Đúng', tone: 'ok' },
                  { key: 'B', label: 'Sai', tone: 'crit' },
                ]}
              />
            </div>
          )}

          {d.type === 'SHORT' && (
            <div>
              <div className="label">Đáp án chấp nhận (nhiều cách viết – không phân biệt hoa/thường, bỏ khoảng trắng thừa)</div>
              <div className="space-y-1.5">
                {d.shortAnswers.map((a, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <input
                      className="input flex-1"
                      aria-label={`Cách viết ${i + 1}`}
                      value={a}
                      maxLength={200}
                      onChange={(e) => set({ shortAnswers: d.shortAnswers.map((x, k) => (k === i ? e.target.value : x)) })}
                      placeholder={i === 0 ? 'Ví dụ: 443' : 'Cách viết khác'}
                    />
                    <IconButton aria-label="Xóa cách viết" title="Xóa cách viết" disabled={d.shortAnswers.length <= 1} onClick={() => set({ shortAnswers: d.shortAnswers.filter((_, k) => k !== i) })}>
                      <X className="h-3.5 w-3.5" />
                    </IconButton>
                  </div>
                ))}
              </div>
              <Button
                size="sm"
                variant="ghost"
                className="mt-1.5"
                icon={<Plus className="h-3.5 w-3.5" />}
                disabled={d.shortAnswers.length >= MAX_SHORT_ANSWERS}
                onClick={() => set({ shortAnswers: [...d.shortAnswers, ''] })}
              >
                Thêm cách viết
              </Button>
            </div>
          )}

          <div className="grid grid-cols-[minmax(0,1fr)_120px] gap-3">
            <div>
              <label className="label" htmlFor="qb-topic">
                Chủ đề
              </label>
              <input id="qb-topic" className="input" list="qb-topic-list" maxLength={100} value={d.topic} onChange={(e) => set({ topic: e.target.value })} placeholder="Ví dụ: Mạng máy tính" />
              <datalist id="qb-topic-list">
                {topics.map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="label" htmlFor="qb-points">
                Điểm
              </label>
              <input id="qb-points" className="input num" inputMode="decimal" value={d.points} onChange={(e) => set({ points: e.target.value })} placeholder="1" />
            </div>
          </div>
          <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
            <div>
              <div className="label">Độ khó</div>
              <Segmented
                label="Độ khó"
                value={d.difficulty}
                onChange={(v: Difficulty) => set({ difficulty: v })}
                items={DIFFICULTIES.map((k) => ({ key: k, label: DIFFICULTY_LABEL[k], tone: k === 'EASY' ? 'ok' : k === 'MEDIUM' ? 'warn' : 'crit' }))}
              />
            </div>
            <div className="pb-1">
              <Toggle checked={d.shared} onChange={(v) => set({ shared: v })}>
                Dùng chung (giảng viên khác xem &amp; dùng được khi tạo đề)
              </Toggle>
            </div>
          </div>
          <div>
            <div className="label">Ảnh minh họa (PNG/JPEG ≤ 512 KB, tùy chọn)</div>
            <div className="flex items-center gap-2">
              <Button size="sm" icon={<ImagePlus className="h-3.5 w-3.5" />} onClick={() => fileRef.current?.click()}>
                {d.image ? 'Đổi ảnh' : 'Chọn ảnh'}
              </Button>
              {d.image && (
                <Button size="sm" variant="ghost" icon={<X className="h-3.5 w-3.5" />} onClick={() => set({ image: null })}>
                  Bỏ ảnh
                </Button>
              )}
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void pickImage(f);
                  e.target.value = '';
                }}
              />
            </div>
          </div>
          {showErrors && (
            <ul className="space-y-0.5 rounded-lg border border-crit/30 bg-crit/[0.06] px-3 py-2 text-xs text-crit" role="alert">
              {result.errors.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          )}
        </div>

        <StudentPreview d={d} termUser={tm.user} />
      </div>
    </Modal>
  );
}

/** Xem trước như {sinh viên} thấy trên máy thi (không tô đáp án; dòng đáp án tách riêng – chỉ giảng viên thấy). */
function StudentPreview({ d, termUser }: { d: QuestionDraft; termUser: string }) {
  const pts = parsePoints(d.points);
  const choice = d.type === 'SINGLE' || d.type === 'MULTIPLE';
  const opts = d.type === 'TRUE_FALSE' ? ['Đúng', 'Sai'] : choice ? d.options : [];
  const answer =
    d.type === 'SHORT'
      ? fmtCorrectAnswer('SHORT', d.shortAnswers.map((a) => a.trim()).filter(Boolean))
      : d.type === 'TRUE_FALSE'
        ? fmtCorrectAnswer('TRUE_FALSE', d.tf)
        : [...d.correct].sort((a, b) => a - b).map((i) => LETTERS[i]).join(', ');
  return (
    <aside aria-label={`Xem trước như ${termUser} thấy`} className="lg:sticky lg:top-0 lg:self-start">
      <div className="label">Xem trước (như {termUser} thấy)</div>
      <div className="rounded-xl border border-line bg-surface2/60 p-4">
        <div className="mb-2 flex items-center justify-between text-2xs text-muted">
          <span className="font-semibold uppercase tracking-wide">Câu 1</span>
          <span className="num">{pts != null && Number.isFinite(pts) ? fmtPoints(pts) : 1} điểm</span>
        </div>
        <p className="whitespace-pre-wrap text-sm font-medium text-ink">{d.question.trim() || <span className="text-muted">(Nội dung câu hỏi)</span>}</p>
        {d.type === 'MULTIPLE' && <p className="mt-1 text-2xs text-muted">Chọn tất cả đáp án đúng.</p>}
        {d.image && <img src={d.image} alt="Hình minh họa câu hỏi" className="mt-2 max-h-40 rounded-lg border border-line object-contain" />}
        {d.type === 'SHORT' ? (
          <div className="mt-3 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-muted">Nhập câu trả lời...</div>
        ) : (
          <ul className="mt-3 space-y-1.5">
            {opts.map((o, i) => (
              <li key={i} className="flex items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-sm">
                <span className={cx('h-4 w-4 shrink-0 border border-line-strong', d.type === 'MULTIPLE' ? 'rounded' : 'rounded-full')} />
                <span className="font-semibold text-muted">{LETTERS[i]}.</span>
                <span className="text-ink/90">{o.trim() || <span className="text-muted">(trống)</span>}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="mt-2 text-2xs text-muted">
        Đáp án: <b className="text-ok">{answer || '—'}</b> (chỉ hiện ở đây, không gửi xuống máy {termUser}). Khi thi, thứ tự phương án có thể được xáo trộn.
      </p>
    </aside>
  );
}
