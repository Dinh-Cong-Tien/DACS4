// v1.17 – "Nhập câu hỏi" vào ngân hàng (21.7): file đề JSON (v1.9) hoặc Excel theo mẫu; xem trước từng dòng
// (hợp lệ / lỗi + lý do / trùng), chủ đề & độ khó mặc định, Dùng chung → "Nhập N câu" → báo kết quả.
import { AlertTriangle, CheckCircle2, Copy, Download, FileUp, Upload } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import type ExcelJSNs from 'exceljs';
import { api } from '../api/endpoints';
import { errorMessage } from '../api/http';
import type { BankImportResult, Difficulty } from '../api/types';
import {
  DIFFICULTIES,
  DIFFICULTY_LABEL,
  TEMPLATE_FILE_NAME,
  TYPE_LABEL,
  chunk,
  importStatuses,
  parseJsonImport,
  parseTemplateRows,
  shortText,
  templateSheet,
  type ImportRow,
} from '../lib/questionBank';
import { downloadSheetsXlsx } from '../lib/reportXlsx';
import { Badge, Button, Callout, Modal, Toggle, cx, toast } from './ui';

type ExcelModule = typeof ExcelJSNs;

/** Đọc sheet đầu của file .xlsx thành mảng dòng (chỉ số = số dòng − 1). */
async function readXlsx(buf: ArrayBuffer): Promise<unknown[][]> {
  const mod = (await import('exceljs')) as unknown as { default?: ExcelModule } & ExcelModule;
  const Excel = (mod.default ?? mod) as ExcelModule;
  const wb = new Excel.Workbook();
  await wb.xlsx.load(buf);
  const ws = wb.worksheets[0];
  if (!ws) return [];
  const table: unknown[][] = [];
  ws.eachRow({ includeEmpty: false }, (row, n) => {
    const v = row.values as unknown[];
    table[n - 1] = Array.isArray(v) ? v.slice(1) : [];
  });
  for (let i = 0; i < table.length; i++) table[i] ??= [];
  return table;
}

export async function downloadTemplate() {
  try {
    await downloadSheetsXlsx([templateSheet()], TEMPLATE_FILE_NAME);
  } catch (e) {
    toast('error', 'Không tạo được file mẫu', errorMessage(e));
  }
}

interface Outcome extends BankImportResult {
  /** chỉ số trong lô gửi → số dòng file */
  rowOf: number[];
}

export function QuestionImportDialog({ topics, onClose, onImported }: { topics: string[]; onClose: () => void; onImported: () => void }) {
  const [fileName, setFileName] = useState<string | null>(null);
  const [rows, setRows] = useState<ImportRow[] | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [isJson, setIsJson] = useState(false);
  const [defTopic, setDefTopic] = useState('');
  const [defDiff, setDefDiff] = useState<Difficulty | ''>('');
  const [shared, setShared] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [drag, setDrag] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const statuses = useMemo(() => (rows ? importStatuses(rows, defTopic, defDiff || null) : []), [rows, defTopic, defDiff]);
  const okCount = statuses.filter((s) => s.kind === 'ok').length;
  const errCount = statuses.filter((s) => s.kind === 'error').length;
  const dupCount = statuses.filter((s) => s.kind === 'dup').length;

  const readFile = async (f: File) => {
    setFileName(f.name);
    setRows(null);
    setFileError(null);
    setOutcome(null);
    const lower = f.name.toLowerCase();
    setReading(true);
    try {
      if (lower.endsWith('.json')) {
        setIsJson(true);
        const r = parseJsonImport(JSON.parse((await f.text()).replace(/^﻿/, '')));
        if (r.error) setFileError(r.error);
        else {
          setRows(r.rows);
          // Đề JSON v1.9 không có độ khó → chọn sẵn "Trung bình" (vẫn đổi được) thay vì báo lỗi mọi dòng
          if (r.rows.every((x) => !x.difficulty)) setDefDiff((d) => d || 'MEDIUM');
        }
      } else if (lower.endsWith('.xlsx')) {
        setIsJson(false);
        const parsed = parseTemplateRows(await readXlsx(await f.arrayBuffer()));
        if (!parsed.length) setFileError('File Excel không có dòng câu hỏi nào (dòng 1 là tiêu đề cột theo mẫu).');
        else {
          setRows(parsed);
          if (parsed.every((x) => !x.difficulty)) setDefDiff((d) => d || 'MEDIUM');
        }
      } else {
        setFileError('Chỉ nhận file .xlsx (theo mẫu) hoặc .json (đề v1.9).');
      }
    } catch (e) {
      setFileError(`Không đọc được file: ${(e as Error).message}`);
    } finally {
      setReading(false);
    }
  };

  const doImport = async () => {
    if (!rows) return;
    const picked = rows.filter((_, i) => statuses[i].kind === 'ok');
    if (!picked.length) return;
    setBusy(true);
    const total: Outcome = { created: 0, duplicates: [], errors: [], rowOf: [] };
    try {
      let offset = 0;
      for (const part of chunk(picked)) {
        const r = await api.bankImport({
          defaultTopic: defTopic.trim() || undefined,
          defaultDifficulty: defDiff || undefined,
          shared,
          items: part.map((x) => ({ topic: x.topic ?? undefined, difficulty: x.difficulty ?? undefined, content: x.content! })),
        });
        total.created += r.created;
        total.duplicates.push(...r.duplicates.map((d) => ({ ...d, index: d.index + offset })));
        total.errors.push(...r.errors.map((d) => ({ ...d, index: d.index + offset })));
        offset += part.length;
      }
      total.rowOf = picked.map((x) => x.rowNo);
      setOutcome(total);
      onImported();
      toast(total.created ? 'success' : 'warning', `Đã nhập ${total.created} câu hỏi`, total.duplicates.length || total.errors.length ? `${total.duplicates.length} câu trùng · ${total.errors.length} câu lỗi` : undefined);
    } catch (e) {
      // Lô trước đã lưu vẫn giữ (mỗi lô 1 transaction).
      if (total.created) onImported();
      toast('error', 'Nhập câu hỏi thất bại', errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const rowLabel = isJson ? 'Câu' : 'Dòng';

  return (
    <Modal
      open
      onClose={onClose}
      dismissable={!busy}
      title="Nhập câu hỏi"
      icon={<FileUp />}
      subtitle="Từ file đề JSON (v1.9) hoặc Excel theo mẫu – câu lỗi / trùng bị bỏ, câu hợp lệ vẫn được lưu."
      width="max-w-6xl"
      footer={
        outcome ? (
          <Button variant="primary" onClick={onClose}>
            Đóng
          </Button>
        ) : (
          <>
            {rows && (
              <span className="mr-auto text-xs text-muted">
                <b className="num text-ok">{okCount}</b> hợp lệ · <b className="num text-crit">{errCount}</b> lỗi · <b className="num text-warn">{dupCount}</b> trùng trong file
              </span>
            )}
            <Button onClick={onClose} disabled={busy}>
              Hủy
            </Button>
            <Button variant="primary" loading={busy} disabled={!okCount} onClick={() => void doImport()}>
              Nhập {okCount} câu
            </Button>
          </>
        )
      }
    >
      {outcome ? (
        <ImportOutcome o={outcome} rowLabel={rowLabel} />
      ) : (
        <>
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
            className={cx('flex items-center gap-3 rounded-xl border border-dashed px-4 py-3', drag ? 'border-accent bg-accent/10' : 'border-line-strong bg-surface2/60')}
          >
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent">
              <FileUp className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1 text-xs">
              {fileName ? <span className="font-mono text-[13px] text-ink">{fileName}</span> : <span className="text-ink/85">Kéo thả file .xlsx / .json vào đây, hoặc chọn file từ máy.</span>}
              <div className="text-muted">Excel: cột Chủ đề, Độ khó, Loại, Câu hỏi, A–F, Đáp án, Điểm (dòng 1 là tiêu đề). Chọn nhiều: đáp án "AC"; Đúng/Sai: "Đúng" / "Sai"; Trả lời ngắn: các cách viết cách nhau bởi "|".</div>
            </div>
            <div className="flex shrink-0 flex-col gap-1.5">
              <Button size="sm" icon={<Upload className="h-3.5 w-3.5" />} loading={reading} onClick={() => inputRef.current?.click()}>
                Chọn file
              </Button>
              <Button size="sm" variant="ghost" icon={<Download className="h-3.5 w-3.5" />} onClick={() => void downloadTemplate()}>
                Tải file mẫu
              </Button>
            </div>
            <input
              ref={inputRef}
              type="file"
              accept=".xlsx,.json,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void readFile(f);
                e.target.value = '';
              }}
            />
          </div>

          {fileError && (
            <Callout tone="crit" icon={<AlertTriangle />} className="mt-3">
              {fileError}
            </Callout>
          )}

          <div className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_180px_auto] sm:items-end">
            <div>
              <label className="label" htmlFor="imp-topic">
                Chủ đề mặc định (cho dòng không ghi chủ đề)
              </label>
              <input id="imp-topic" className="input" list="imp-topic-list" maxLength={100} value={defTopic} onChange={(e) => setDefTopic(e.target.value)} placeholder="Ví dụ: Mạng máy tính" />
              <datalist id="imp-topic-list">
                {topics.map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="label" htmlFor="imp-diff">
                Độ khó mặc định
              </label>
              <select id="imp-diff" className="input" value={defDiff} onChange={(e) => setDefDiff(e.target.value as Difficulty | '')}>
                <option value="">Không có</option>
                {DIFFICULTIES.map((d) => (
                  <option key={d} value={d}>
                    {DIFFICULTY_LABEL[d]}
                  </option>
                ))}
              </select>
            </div>
            <div className="pb-2">
              <Toggle checked={shared} onChange={setShared}>
                Dùng chung
              </Toggle>
            </div>
          </div>

          {rows && (
            <div className="mt-4 max-h-[420px] overflow-auto rounded-xl border border-line">
              <table className="table-base min-w-[860px]">
                <thead className="sticky top-0 z-[1] bg-surface2">
                  <tr>
                    <th className="w-16 text-right">{rowLabel}</th>
                    <th>Câu hỏi</th>
                    <th className="w-36">Chủ đề</th>
                    <th className="w-24">Độ khó</th>
                    <th className="w-28">Loại</th>
                    <th className="w-64">Trạng thái</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => {
                    const st = statuses[i];
                    const topic = r.topic ?? (defTopic.trim() || null);
                    const diff = r.difficulty ?? (defDiff || null);
                    return (
                      <tr key={r.rowNo} className={cx('align-top', st.kind === 'error' && 'bg-crit/[0.04]')}>
                        <td className="num text-right text-xs text-muted">{r.rowNo}</td>
                        <td className="text-sm">{r.content ? shortText(r.content.question, 120) : r.questionText ? <span className="text-muted">{shortText(r.questionText, 120)}</span> : <span className="text-muted">—</span>}</td>
                        <td className={cx('text-xs', !r.topic && 'italic text-muted')}>{topic ?? '—'}</td>
                        <td className={cx('text-xs', !r.difficulty && 'italic text-muted')}>{diff ? DIFFICULTY_LABEL[diff] : '—'}</td>
                        <td className="text-xs">{r.content ? TYPE_LABEL[r.content.type] : '—'}</td>
                        <td>
                          {st.kind === 'ok' ? (
                            <Badge size="sm" tone="ok" icon={<CheckCircle2 className="h-3 w-3" />}>
                              Hợp lệ
                            </Badge>
                          ) : st.kind === 'dup' ? (
                            <Badge size="sm" tone="warn" icon={<Copy className="h-3 w-3" />}>
                              Trùng {rowLabel.toLowerCase()} {st.ofRow}
                            </Badge>
                          ) : (
                            <span className="text-xs text-crit">
                              <b>Lỗi:</b> {st.message}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </Modal>
  );
}

function ImportOutcome({ o, rowLabel }: { o: Outcome; rowLabel: string }) {
  return (
    <div className="space-y-3">
      <Callout tone={o.created ? 'ok' : 'warn'} icon={<CheckCircle2 />} title={`Đã nhập ${o.created} câu hỏi`}>
        {o.duplicates.length} câu đã có trong kho của bạn · {o.errors.length} câu bị Máy chủ từ chối.
      </Callout>
      {o.duplicates.length > 0 && (
        <div>
          <div className="label">Câu đã có trong kho (bỏ qua)</div>
          <ul className="max-h-40 overflow-auto rounded-lg border border-line px-3 py-2 text-xs">
            {o.duplicates.map((d) => (
              <li key={d.index}>
                {rowLabel} {o.rowOf[d.index] ?? d.index + 1}: trùng câu #{d.existingId}
              </li>
            ))}
          </ul>
        </div>
      )}
      {o.errors.length > 0 && (
        <div>
          <div className="label">Câu lỗi (bỏ qua)</div>
          <ul className="max-h-40 overflow-auto rounded-lg border border-crit/30 bg-crit/[0.05] px-3 py-2 text-xs text-crit">
            {o.errors.map((d) => (
              <li key={d.index}>
                {rowLabel} {o.rowOf[d.index] ?? d.index + 1}: {d.message}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
