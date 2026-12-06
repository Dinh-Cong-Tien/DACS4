import { AlertTriangle, CheckCircle2, ClipboardList, FileJson, Library, Upload } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/endpoints';
import { errorMessage } from '../api/http';
import type { BankTopic, Computer, ExamData, ExamQuestion, RoomLayout } from '../api/types';
import { MODE_LABEL, validateMatrix, variantCodes, type MatrixDraftRow } from '../lib/examMatrix';
import { summarizeExam } from '../lib/examStats';
import { validateExamData, validateMeta, type ExamIssue, type ExamValidation } from '../lib/examValidator';
import { layoutFromComputers } from '../lib/seatLayout';
import { useComputers } from '../store/computerStore';
import { isUnsupported, useQbank } from '../store/qbankStore';
import { useTerms } from '../store/termsStore';
import { BankExamBuilder, blankRow, currentCheck, rowAvailability, type CheckState, type DispatchMode } from './BankExamBuilder';
import sampleExam from '../../samples/exam_sample_5q.json';
import sampleAdvanced from '../../samples/exam_sample_nang_cao.json';
import { ExamSummaryStrip, QuestionAnswers, QuestionImage, QuestionMeta } from './ExamQuestionView';
import { Button, Modal, Spinner, Tabs, cx, toast } from './ui';

type Source = 'bank' | 'json';

export function CreateExamModal({
  open,
  roomId,
  roomName,
  onClose,
  onCreated,
}: {
  open: boolean;
  roomId: number;
  roomName: string;
  onClose: () => void;
  onCreated: (id: number) => void;
}) {
  const t = useTerms();
  const [title, setTitle] = useState('');
  const [duration, setDuration] = useState('15');
  const [fileName, setFileName] = useState<string | null>(null);
  const [questions, setQuestions] = useState<ExamQuestion[]>([]);
  const [pickCount, setPickCount] = useState<number | null>(null);
  // v1.17: sections / variants / source của đề JSON (gửi nguyên lên Server)
  const [extra, setExtra] = useState<Pick<ExamValidation, 'sections' | 'variants' | 'source'>>({});
  const [fileIssues, setFileIssues] = useState<ExamIssue[]>([]);
  const [metaIssues, setMetaIssues] = useState<ExamIssue[]>([]);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // ---- v1.17: tạo đề từ ngân hàng câu hỏi ----
  const [source, setSource] = useState<Source>('json');
  const [topics, setTopics] = useState<BankTopic[] | null>(null);
  const [bankState, setBankState] = useState<'loading' | 'ready' | 'unsupported' | 'error'>('loading');
  const [rows, setRows] = useState<MatrixDraftRow[]>(() => [blankRow()]);
  const [check, setCheck] = useState<CheckState | null>(null);
  const [mode, setMode] = useState<DispatchMode>('PER_MACHINE');
  const [variantCount, setVariantCount] = useState(4);
  const [layout, setLayout] = useState<RoomLayout | null>(null);
  const [bankError, setBankError] = useState<string | null>(null);
  const storeRoomId = useComputers((s) => s.roomId);
  const storeComputers = useComputers((s) => s.computers);
  const room = useComputers((s) => s.rooms.find((r) => r.id === roomId));
  const roomComputers: Computer[] = useMemo(
    () => (storeRoomId === roomId ? Object.values(storeComputers).filter((c) => c.roomId == null || c.roomId === roomId) : []),
    [storeRoomId, storeComputers, roomId],
  );

  // Mở hộp: hỏi 21.2 (404 = Server cũ → chỉ còn "Từ file JSON"); kho có câu → mặc định tab ngân hàng.
  useEffect(() => {
    if (!open) return;
    let off = false;
    setBankState('loading');
    api
      .bankTopics('all')
      .then((t) => {
        if (off) return;
        useQbank.getState().setSupported(true);
        setTopics(t);
        setBankState('ready');
        setSource(t.some((x) => x.total > 0) ? 'bank' : 'json');
      })
      .catch((e) => {
        if (off) return;
        if (isUnsupported(e)) {
          useQbank.getState().setSupported(false);
          setBankState('unsupported');
        } else setBankState('error');
        setSource('json');
      });
    return () => {
      off = true;
    };
  }, [open]);

  // Sơ đồ phòng cho bản xem trước mã đề (Server cũ → dựng từ RoomDto/ComputerDto).
  useEffect(() => {
    if (!open || mode !== 'VARIANTS' || layout) return;
    let off = false;
    api
      .roomLayout(roomId)
      .then((l) => !off && setLayout({ rows: l.rows, cols: l.cols, seats: l.seats ?? [] }))
      .catch(() => !off && setLayout(layoutFromComputers(room?.layoutRows, room?.layoutCols, roomComputers)));
    return () => {
      off = true;
    };
  }, [open, mode, layout, roomId, room, roomComputers]);

  const validation = useMemo(() => validateMatrix(rows), [rows]);
  const effCheck = currentCheck(validation, check);
  const availOk = rowAvailability(rows, topics ?? [], effCheck).every((a) => a.ok) && (effCheck ? effCheck.ok : true);
  const bankReady = source === 'bank' && validation.ok && availOk;

  const reset = () => {
    setTitle('');
    setDuration('15');
    setFileName(null);
    setQuestions([]);
    setPickCount(null);
    setExtra({});
    setFileIssues([]);
    setMetaIssues([]);
    setBusy(false);
    setRows([blankRow()]);
    setCheck(null);
    setMode('PER_MACHINE');
    setVariantCount(4);
    setLayout(null);
    setBankError(null);
  };

  const readFile = async (f: File) => {
    setFileName(f.name);
    setQuestions([]);
    setPickCount(null);
    if (!f.name.toLowerCase().endsWith('.json')) {
      setFileIssues([{ index: null, message: 'Chỉ nhận file .json.' }]);
      return;
    }
    try {
      const text = (await f.text()).replace(/^﻿/, '');
      const r = validateExamData(JSON.parse(text));
      setFileIssues(r.issues);
      setQuestions(r.issues.length ? [] : r.questions);
      setPickCount(r.issues.length ? null : r.pickCount);
      setExtra(r.issues.length ? {} : { sections: r.sections, variants: r.variants, source: r.source });
      if (!title.trim()) setTitle(f.name.replace(/\.json$/i, '').replace(/[_-]+/g, ' '));
    } catch (e) {
      setFileIssues([{ index: null, message: `File không phải JSON hợp lệ: ${(e as Error).message}` }]);
    }
  };

  const submit = async () => {
    const meta = validateMeta({ title, durationMinutes: Number(duration) });
    setMetaIssues(meta);
    if (meta.length) return;
    if (source === 'bank') return submitBank();
    if (!questions.length || fileIssues.length) return;
    setBusy(true);
    try {
      const examData: ExamData = pickCount != null ? { pickCount, questions } : { questions };
      if (extra.sections) examData.sections = extra.sections;
      if (extra.variants) examData.variants = extra.variants;
      if (extra.source) examData.source = extra.source;
      const r = await api.createExam({
        roomId,
        title: title.trim(),
        durationMinutes: Number(duration),
        examData,
      });
      toast(
        'success',
        `Đã tạo ${t.exam}`,
        `${title.trim()} · ${pickCount != null ? `${pickCount}/${questions.length}` : questions.length} câu · ${duration} phút`,
      );
      reset();
      onCreated(r.id);
    } catch (e) {
      toast('error', `Tạo ${t.exam} thất bại`, errorMessage(e));
      setBusy(false);
    }
  };

  const submitBank = async () => {
    if (!bankReady) return;
    setBusy(true);
    setBankError(null);
    try {
      const r = await api.createExamFromBank({
        roomId,
        title: title.trim(),
        durationMinutes: Number(duration),
        matrix: validation.matrix,
        mode,
        ...(mode === 'VARIANTS' ? { variantCount } : {}),
      });
      toast(
        'success',
        `Đã tạo ${t.exam}`,
        `${title.trim()} · mỗi máy ${validation.totalQuestions} câu · ${mode === 'VARIANTS' ? `${variantCount} mã đề (${variantCodes(variantCount).join(', ')})` : MODE_LABEL.PER_MACHINE.toLowerCase()}`,
      );
      reset();
      onCreated(r.id);
    } catch (e) {
      setBankError(errorMessage(e));
      toast('error', `Tạo ${t.exam} thất bại`, errorMessage(e));
      setBusy(false);
    }
  };

  const summary = useMemo(() => (questions.length ? summarizeExam(questions, pickCount) : null), [questions, pickCount]);
  const showType = summary ? summary.byType.SINGLE !== summary.total : false;

  const close = () => {
    reset();
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title={`Tạo ${t.exam}`}
      icon={<ClipboardList />}
      subtitle={roomName}
      width={source === 'bank' ? 'max-w-5xl' : 'max-w-3xl'}
      footer={
        <>
          <span className="mr-auto self-center text-xs text-muted">{t.Exam} được lưu ở trạng thái “Chưa bắt đầu” – bạn chủ động bấm Bắt đầu khi sẵn sàng.</span>
          <Button onClick={close}>Hủy</Button>
          <Button
            variant="primary"
            loading={busy}
            disabled={source === 'bank' ? !bankReady : !questions.length}
            title={
              source === 'bank'
                ? !bankReady
                  ? 'Hoàn thiện ma trận đề (đủ câu trong kho) trước'
                  : undefined
                : !questions.length
                  ? fileIssues.length
                    ? 'File đề có lỗi – sửa rồi tải lên lại'
                    : 'Chọn file đề JSON hợp lệ trước'
                  : undefined
            }
            onClick={submit}
          >
            Tạo {t.exam}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-[1fr_160px] gap-4">
        <div>
          <label className="label" htmlFor="ex-title">
            Tiêu đề
          </label>
          <input id="ex-title" className="input" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ví dụ: Kiểm tra 15 phút – Mạng máy tính" />
        </div>
        <div>
          <label className="label" htmlFor="ex-dur">
            Thời lượng (phút)
          </label>
          <input id="ex-dur" className="input num" type="number" min={1} max={300} value={duration} onChange={(e) => setDuration(e.target.value)} />
        </div>
      </div>
      {metaIssues.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-xs text-crit">
          {metaIssues.map((i, k) => (
            <li key={k}>{i.message}</li>
          ))}
        </ul>
      )}

      {bankState !== 'unsupported' && (
        <Tabs
          className="-mx-5 mt-4 px-4"
          value={source}
          onChange={setSource}
          items={[
            { key: 'bank', label: 'Từ ngân hàng câu hỏi', icon: <Library /> },
            { key: 'json', label: 'Từ file JSON', icon: <FileJson /> },
          ]}
        />
      )}

      {source === 'bank' && (
        <div className="mt-4">
          {bankState === 'loading' ? (
            <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted">
              <Spinner /> Đang tải ngân hàng câu hỏi...
            </div>
          ) : bankState === 'error' ? (
            <div className="py-6 text-center text-sm text-crit">Không tải được ngân hàng câu hỏi – thử đóng rồi mở lại hộp thoại.</div>
          ) : !topics?.some((x) => x.total > 0) ? (
            <div className="rounded-xl border border-dashed border-line-strong bg-surface2/50 px-4 py-6 text-center text-sm">
              <div className="font-semibold">Ngân hàng câu hỏi chưa có câu nào</div>
              <div className="mt-1 text-xs text-muted">
                Soạn hoặc nhập câu hỏi ở trang{' '}
                <Link to="/question-bank" className="link" onClick={close}>
                  Ngân hàng câu hỏi
                </Link>
                , hoặc dùng tab “Từ file JSON”.
              </div>
            </div>
          ) : (
            <BankExamBuilder
              topics={topics}
              rows={rows}
              onRows={setRows}
              validation={validation}
              check={check}
              onCheck={setCheck}
              mode={mode}
              onMode={setMode}
              variantCount={variantCount}
              onVariantCount={setVariantCount}
              computers={roomComputers}
              layout={layout}
            />
          )}
          {bankError && (
            <div className="mt-3 flex items-start gap-2 rounded-lg border border-crit/30 bg-crit/[0.06] px-3 py-2 text-xs text-crit" role="alert">
              <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" /> {bankError}
            </div>
          )}
        </div>
      )}

      {source === 'json' && (
        <>
          <div className="mt-5">
            <div className="label">Đề thi (file JSON)</div>
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDrag(true);
              }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDrag(false);
                const f = e.dataTransfer.files[0];
                if (f) void readFile(f);
              }}
              className={cx(
                'flex items-center gap-3 rounded-xl border border-dashed px-4 py-3',
                drag ? 'border-accent bg-accent/10' : 'border-line-strong bg-surface2/60',
              )}
            >
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent">
                <FileJson className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1 text-xs">
                {fileName ? (
                  <span className="font-mono text-[13px] text-ink">{fileName}</span>
                ) : (
                  <span className="text-ink/85">Kéo thả file .json vào đây, hoặc chọn file từ máy.</span>
                )}
                <div className="text-muted">
                  Cấu trúc: <span className="font-mono">{'{ "questions": [ { "id", "question", "options": ["A. …"], "correctAnswer": "A" } ] }'}</span>
                </div>
                <div className="text-muted">
                  Tùy chọn: <span className="font-mono">"type"</span> (SINGLE · MULTIPLE · TRUE_FALSE · SHORT), <span className="font-mono">"points"</span>,{' '}
                  <span className="font-mono">"image"</span> (PNG/JPEG ≤ 512 KB), <span className="font-mono">"pickCount"</span> (rút ngẫu nhiên), <span className="font-mono">"sections"</span> / <span className="font-mono">"variants"</span> (phần đề, mã đề) – xem “Đề mẫu nâng cao”.
                </div>
              </div>
              <div className="flex shrink-0 flex-col gap-1.5">
                <Button size="sm" icon={<Upload className="h-3.5 w-3.5" />} onClick={() => inputRef.current?.click()}>
                  Chọn file
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  title="Nạp đề mẫu 5 câu chọn 1 đáp án (samples/exam_sample_5q.json)"
                  onClick={() => void readFile(new File([JSON.stringify(sampleExam)], 'Đề mẫu 5 câu.json', { type: 'application/json' }))}
                >
                  Đề mẫu 5 câu
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  title="Nạp đề mẫu có đủ 4 loại câu (chọn 1, chọn nhiều, Đúng/Sai, trả lời ngắn), điểm theo câu và ngân hàng câu hỏi (samples/exam_sample_nang_cao.json)"
                  onClick={() => void readFile(new File([JSON.stringify(sampleAdvanced)], 'Đề mẫu nâng cao.json', { type: 'application/json' }))}
                >
                  Đề mẫu nâng cao
                </Button>
              </div>
              <input
                ref={inputRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void readFile(f);
                  e.target.value = '';
                }}
              />
            </div>
          </div>

          {fileIssues.length > 0 && (
            <div className="mt-3 rounded-xl border border-crit/30 bg-crit/[0.08]">
              <div className="flex items-center gap-2 border-b border-crit/30 px-3 py-2 text-xs font-semibold text-crit">
                <AlertTriangle className="h-3.5 w-3.5" />
                File đề có {fileIssues.length} lỗi – sửa lại rồi tải lên lần nữa
              </div>
              <ul className="max-h-48 overflow-y-auto px-3 py-2 text-xs text-crit">
                {fileIssues.map((i, k) => (
                  <li key={k} className="py-0.5">
                    {i.index != null && <b className="mr-1">Câu {i.index}:</b>}
                    {i.message}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {questions.length > 0 && summary && (
            <div className="mt-3">
              <div className="mb-2 rounded-xl border border-ok/30 bg-ok/[0.06] px-3 py-2">
                <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-ok">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  File hợp lệ
                </div>
                <ExamSummaryStrip s={summary} termUser={t.user} />
                {summary.pickCount != null && !summary.uniformPoints && (
                  <div className="mt-1 text-2xs text-muted">
                    Các câu có điểm khác nhau: điểm hệ 10 của mỗi máy tính trên tổng điểm của đúng các câu máy đó nhận.
                  </div>
                )}
              </div>
              <div className="mb-1.5 text-xs text-muted">Xem trước (đáp án đúng tô xanh, không gửi xuống máy {t.user}):</div>
              <ol className="max-h-[300px] divide-y divide-line overflow-y-auto rounded-xl border border-line bg-surface2/40">
                {questions.map((q, i) => (
                  <li key={q.id} className="px-3 py-2">
                    <div className="flex items-start justify-between gap-3 text-sm">
                      <span>
                        <span className="tnum mr-1.5 text-muted">{i + 1}.</span>
                        {q.question}
                      </span>
                      <QuestionMeta q={q} showType={showType} />
                    </div>
                    {q.image && (
                      <div className="mt-1 pl-5">
                        <QuestionImage src={q.image} compact />
                      </div>
                    )}
                    <div className="mt-1 pl-5">
                      <QuestionAnswers q={q} compact />
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
