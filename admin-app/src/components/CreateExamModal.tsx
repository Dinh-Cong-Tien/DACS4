import { AlertTriangle, CheckCircle2, ClipboardList, FileJson, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { api } from '../api/endpoints';
import { errorMessage } from '../api/http';
import type { ExamQuestion } from '../api/types';
import { validateExamData, validateMeta, type ExamIssue } from '../lib/examValidator';
import { useTerms } from '../store/termsStore';
import sampleExam from '../../samples/exam_sample_5q.json';
import { Button, Modal, cx, toast } from './ui';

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
  const [fileIssues, setFileIssues] = useState<ExamIssue[]>([]);
  const [metaIssues, setMetaIssues] = useState<ExamIssue[]>([]);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const reset = () => {
    setTitle('');
    setDuration('15');
    setFileName(null);
    setQuestions([]);
    setFileIssues([]);
    setMetaIssues([]);
    setBusy(false);
  };

  const readFile = async (f: File) => {
    setFileName(f.name);
    setQuestions([]);
    if (!f.name.toLowerCase().endsWith('.json')) {
      setFileIssues([{ index: null, message: 'Chỉ nhận file .json.' }]);
      return;
    }
    try {
      const text = (await f.text()).replace(/^﻿/, '');
      const r = validateExamData(JSON.parse(text));
      setFileIssues(r.issues);
      setQuestions(r.issues.length ? [] : r.questions);
      if (!title.trim()) setTitle(f.name.replace(/\.json$/i, '').replace(/[_-]+/g, ' '));
    } catch (e) {
      setFileIssues([{ index: null, message: `File không phải JSON hợp lệ: ${(e as Error).message}` }]);
    }
  };

  const submit = async () => {
    const meta = validateMeta({ title, durationMinutes: Number(duration) });
    setMetaIssues(meta);
    if (meta.length || !questions.length || fileIssues.length) return;
    setBusy(true);
    try {
      const r = await api.createExam({ roomId, title: title.trim(), durationMinutes: Number(duration), examData: { questions } });
      toast('success', `Đã tạo ${t.exam}`, `${title.trim()} · ${questions.length} câu · ${duration} phút`);
      reset();
      onCreated(r.id);
    } catch (e) {
      toast('error', `Tạo ${t.exam} thất bại`, errorMessage(e));
      setBusy(false);
    }
  };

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
      width="max-w-3xl"
      footer={
        <>
          <span className="mr-auto self-center text-xs text-muted">{t.Exam} được lưu ở trạng thái “Chưa bắt đầu” – bạn chủ động bấm Bắt đầu khi sẵn sàng.</span>
          <Button onClick={close}>Hủy</Button>
          <Button
            variant="primary"
            loading={busy}
            disabled={!questions.length}
            title={!questions.length ? (fileIssues.length ? 'File đề có lỗi – sửa rồi tải lên lại' : 'Chọn file đề JSON hợp lệ trước') : undefined}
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
          </div>
          <div className="flex shrink-0 flex-col gap-1.5">
            <Button size="sm" icon={<Upload className="h-3.5 w-3.5" />} onClick={() => inputRef.current?.click()}>
              Chọn file
            </Button>
            <Button
              size="sm"
              variant="ghost"
              title="Nạp đề mẫu 5 câu đi kèm ứng dụng (samples/exam_sample_5q.json)"
              onClick={() => void readFile(new File([JSON.stringify(sampleExam)], 'Đề mẫu 5 câu.json', { type: 'application/json' }))}
            >
              Dùng đề mẫu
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

      {questions.length > 0 && (
        <div className="mt-3">
          <div className="mb-1.5 flex items-center gap-1.5 text-xs text-ok">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Hợp lệ · {questions.length} câu hỏi. Xem trước (đáp án đúng tô xanh, không gửi xuống máy {t.user}):
          </div>
          <ol className="max-h-[300px] divide-y divide-line overflow-y-auto rounded-xl border border-line bg-surface2/40">
            {questions.map((q, i) => (
              <li key={q.id} className="px-3 py-2">
                <div className="text-sm">
                  <span className="tnum mr-1.5 text-muted">{i + 1}.</span>
                  {q.question}
                </div>
                <div className="mt-1 grid grid-cols-2 gap-x-4 gap-y-0.5 pl-5 text-xs">
                  {q.options.map((o) => (
                    <span key={o} className={o.startsWith(q.correctAnswer + '.') ? 'font-semibold text-ok' : 'text-ink/85'}>
                      {o}
                    </span>
                  ))}
                </div>
              </li>
            ))}
          </ol>
        </div>
      )}
    </Modal>
  );
}
