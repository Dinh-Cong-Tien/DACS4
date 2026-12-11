// v1.19 – Chạy chương trình / mở trang web & Gửi file tới các máy đã chọn (docs/06 Mục 18). Mở từ menu thẻ máy,
// thanh "Đã chọn N máy" hoặc trang chi tiết máy qua openLaunch / openSendFile; ClassroomActionHost gắn 1 lần ở AppShell.
import { AppWindow, CheckCircle2, Clock, FileUp, Globe, History, Loader2, Paperclip, Star, X, XCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { api } from '../api/endpoints';
import { errorMessage } from '../api/http';
import { SEND_FILE_MAX_BYTES, type Computer, type LaunchKind } from '../api/types';
import {
  PROGRAM_PRESETS,
  SEND_FILE_MAX_COUNT,
  applyResult,
  fileRows,
  filesError,
  launchError,
  loadSaved,
  markNoReply,
  mergeFiles,
  normalizeUrl,
  recordLaunch,
  removeSaved,
  savedLabel,
  setFileState,
  storeSaved,
  tally,
  togglePin,
  type FileSend,
  type FileStates,
  type ResultRow,
  type SavedLaunch,
} from '../lib/classroomActions';
import { onComputerEvent, recentComputerEvents, type ComputerEvent } from '../lib/computerEvents';
import { fmtBytes } from '../lib/workspace';
import { useAuth } from '../store/authStore';
import { useTerms } from '../store/termsStore';
import { Recipients } from './CommandDialogs';
import { Button, Modal, Segmented, cx, toast } from './ui';

type Kind = 'LAUNCH' | 'FILE';
const useActionDialog = create<{ kind: Kind | null; targets: Computer[] }>(() => ({ kind: null, targets: [] }));

/** Mở hộp "Mở chương trình / trang web" cho các máy. */
export function openLaunch(targets: Computer[]) {
  if (targets.length) useActionDialog.setState({ kind: 'LAUNCH', targets });
}

/** Mở hộp "Gửi file" cho các máy. */
export function openSendFile(targets: Computer[]) {
  if (targets.length) useActionDialog.setState({ kind: 'FILE', targets });
}

const close = () => useActionDialog.setState({ kind: null, targets: [] });

export function ClassroomActionHost() {
  const { kind, targets } = useActionDialog();
  if (kind === 'LAUNCH') return <LaunchDialog targets={targets} onClose={close} />;
  if (kind === 'FILE') return <SendFileDialog targets={targets} onClose={close} />;
  return null;
}

/** Hàng chờ cho các máy đã gửi được; máy không trả lời trong `waitMs` → "Chưa phản hồi". */
function useResultRows(targets: Computer[], waitMs: number) {
  const [rows, setRows] = useState<ResultRow[] | null>(null);
  const timer = useRef<number>();
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const start = (dispatched: number[]) => {
    const names = new Map(targets.map((t) => [t.id, t.computerName]));
    setRows(dispatched.map((id) => ({ computerId: id, name: names.get(id) ?? `#${id}`, state: 'PENDING', detail: null })));
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setRows((r) => (r ? markNoReply(r) : r)), waitMs);
  };
  const apply = (computerId: number, ok: boolean, detail: string | null) => setRows((r) => (r ? applyResult(r, computerId, ok, detail) : r));
  return { rows, start, apply };
}

function SkippedNote({ offline, inExam, targets }: { offline: number[]; inExam: number[]; targets: Computer[] }) {
  const tm = useTerms();
  if (!offline.length && !inExam.length) return null;
  const names = (ids: number[]) =>
    ids
      .slice(0, 4)
      .map((id) => targets.find((t) => t.id === id)?.computerName ?? `#${id}`)
      .join(', ') + (ids.length > 4 ? ` và ${ids.length - 4} máy khác` : '');
  return (
    <div className="space-y-1 rounded-lg bg-surface2 px-3 py-2 text-xs text-muted">
      {offline.length > 0 && (
        <div>
          Bỏ qua <b className="text-ink">{offline.length}</b> máy ngoại tuyến: {names(offline)}
        </div>
      )}
      {inExam.length > 0 && (
        <div>
          Bỏ qua <b className="text-ink">{inExam.length}</b> máy đang làm {tm.exam}: {names(inExam)}
        </div>
      )}
    </div>
  );
}

function ResultTable({ rows, okText }: { rows: ResultRow[]; okText: string }) {
  const c = tally(rows);
  return (
    <div className="rounded-xl border border-line">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line px-3 py-2 text-xs" aria-live="polite">
        <span className="text-ok">
          <b className="num">{c.ok}</b>/{c.total} {okText}
        </span>
        {c.failed > 0 && (
          <span className="text-crit">
            <b className="num">{c.failed}</b> lỗi
          </span>
        )}
        {c.pending > 0 && (
          <span className="text-muted">
            <b className="num">{c.pending}</b> đang chờ
          </span>
        )}
        {c.noReply > 0 && (
          <span className="text-warn">
            <b className="num">{c.noReply}</b> chưa phản hồi
          </span>
        )}
      </div>
      <ul className="max-h-56 divide-y divide-line overflow-y-auto">
        {rows.map((r) => (
          <li key={r.computerId} className="flex items-start gap-2 px-3 py-1.5 text-xs">
            {r.state === 'OK' ? (
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ok" />
            ) : r.state === 'FAILED' ? (
              <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-crit" />
            ) : r.state === 'NO_REPLY' ? (
              <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warn" />
            ) : (
              <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-muted" />
            )}
            <span className="w-28 shrink-0 font-mono text-ink">{r.name}</span>
            <span className={cx('min-w-0 flex-1', r.state === 'FAILED' ? 'text-crit' : 'text-muted')}>
              {r.state === 'OK'
                ? okText + (r.detail ? ` · ${r.detail}` : '')
                : r.state === 'FAILED'
                  ? r.detail || 'Lỗi'
                  : r.state === 'NO_REPLY'
                    ? 'Chưa phản hồi' + (r.detail ? ` (${r.detail})` : '')
                    : r.detail ? `${r.detail}…` : 'Đang chờ…'}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ================================================================== Mở chương trình / trang web

/** v1.19+: lệnh đã ghim + dùng gần đây của tài khoản đang đăng nhập (lưu trên máy này). */
function SavedChips({
  items,
  current,
  onUse,
  onPin,
  onRemove,
}: {
  items: SavedLaunch[];
  current: { kind: LaunchKind; target: string; args: string };
  onUse: (x: SavedLaunch) => void;
  onPin: (x: SavedLaunch) => void;
  onRemove: (x: SavedLaunch) => void;
}) {
  if (!items.length) return null;
  return (
    <div>
      <div className="label flex items-center gap-1.5">
        <History className="h-3.5 w-3.5" /> Đã ghim &amp; dùng gần đây
      </div>
      <div className="flex flex-wrap gap-1.5" role="list" aria-label="Lệnh đã ghim và dùng gần đây">
        {items.map((x) => {
          const active = x.target.toLowerCase() === current.target.toLowerCase() && x.args === current.args;
          const full = x.args ? `${x.target} ${x.args}` : x.target;
          return (
            <span
              key={`${x.kind}|${x.target}|${x.args}`}
              role="listitem"
              className={cx(
                'group inline-flex max-w-full items-center rounded-lg border text-2xs transition',
                active ? 'border-accent bg-accent/10 text-ink' : 'border-line bg-surface2 text-muted hover:text-ink',
              )}
            >
              <button
                type="button"
                className={cx('px-1.5 py-1', x.pinned ? 'text-warn' : 'text-muted/60 hover:text-warn')}
                title={x.pinned ? 'Bỏ ghim' : 'Ghim để luôn hiện ở đây'}
                aria-label={x.pinned ? `Bỏ ghim ${full}` : `Ghim ${full}`}
                aria-pressed={x.pinned}
                onClick={() => onPin(x)}
              >
                <Star className={cx('h-3 w-3', x.pinned && 'fill-current')} />
              </button>
              <button type="button" className="min-w-0 truncate py-1 font-mono" title={full} onClick={() => onUse(x)}>
                {savedLabel(x)}
              </button>
              <button
                type="button"
                className="px-1.5 py-1 opacity-60 hover:text-crit group-hover:opacity-100"
                title="Xóa khỏi danh sách"
                aria-label={`Xóa ${full} khỏi danh sách`}
                onClick={() => onRemove(x)}
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          );
        })}
      </div>
    </div>
  );
}

export function LaunchDialog({ targets, onClose }: { targets: Computer[]; onClose: () => void }) {
  const tm = useTerms();
  const [kind, setKind] = useState<LaunchKind>('URL');
  const [url, setUrl] = useState('');
  const [program, setProgram] = useState('');
  const [args, setArgs] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<{ id: string; offline: number[]; inExam: number[] } | null>(null);
  const { rows, start, apply } = useResultRows(targets, 20_000);
  const launchId = sent?.id;
  const username = useAuth((s) => s.user?.username);
  const [saved, setSaved] = useState<SavedLaunch[]>(() => loadSaved(username));
  const updateSaved = (next: SavedLaunch[]) => {
    setSaved(next);
    storeSaved(username, next);
  };
  const pickSaved = (x: SavedLaunch) => {
    if (x.kind === 'URL') setUrl(x.target);
    else {
      setProgram(x.target);
      setArgs(x.args);
    }
  };

  useEffect(() => {
    if (!launchId) return;
    const on = (e: ComputerEvent) => {
      if (e.type === 'LAUNCH_RESULT' && e.launchId === launchId) apply(e.computerId, e.ok, e.error);
    };
    recentComputerEvents(() => true).forEach(on); // kết quả đến trước khi hộp kịp đăng ký
    return onComputerEvent(on);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [launchId]);

  const target = kind === 'URL' ? normalizeUrl(url) : program.trim();
  const error = launchError(kind, target, kind === 'PROGRAM' ? args : '');
  const dirty = kind === 'URL' ? url.trim() !== '' : program.trim() !== '';

  const run = async () => {
    if (error || busy) return;
    setBusy(true);
    try {
      const r = await api.launch(
        targets.map((t) => t.id),
        kind,
        target,
        kind === 'PROGRAM' ? args.trim() : undefined,
      );
      setSent({ id: r.id, offline: r.skippedOffline, inExam: r.skippedInExam });
      start(r.dispatched);
      if (r.dispatched.length) updateSaved(recordLaunch(saved, { kind, target, args: kind === 'PROGRAM' ? args.trim() : '' }, Date.now()));
      else toast('error', 'Không máy nào nhận lệnh', 'Mọi máy đã chọn đang ngoại tuyến hoặc đang thi.');
    } catch (e) {
      toast('error', 'Không gửi được lệnh', errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      icon={kind === 'URL' ? <Globe /> : <AppWindow />}
      title={targets.length === 1 ? `Mở chương trình / trang web – ${targets[0].computerName}` : `Mở chương trình / trang web – ${targets.length} máy`}
      subtitle={`Mở ngay trên màn hình ${tm.user}, giống như ${tm.user} tự mở. Máy đang làm ${tm.exam} được bỏ qua.`}
      width="max-w-xl"
      dismissable={!busy}
      footer={
        sent ? (
          <>
            <Button onClick={() => setSent(null)}>Mở thêm</Button>
            <Button variant="primary" onClick={onClose}>
              Đóng
            </Button>
          </>
        ) : (
          <>
            <Button onClick={onClose} disabled={busy}>
              Hủy
            </Button>
            <Button variant="primary" loading={busy} disabled={!!error} onClick={run} icon={kind === 'URL' ? <Globe className="h-4 w-4" /> : <AppWindow className="h-4 w-4" />}>
              {kind === 'URL' ? 'Mở trang web' : 'Chạy chương trình'}
            </Button>
          </>
        )
      }
    >
      {sent ? (
        <div className="space-y-3">
          <div className="truncate rounded-lg bg-surface2 px-3 py-2 font-mono text-xs text-ink" title={target}>
            {target}
            {kind === 'PROGRAM' && args.trim() ? ` ${args.trim()}` : ''}
          </div>
          {rows && rows.length > 0 && <ResultTable rows={rows} okText="đã mở" />}
          <SkippedNote offline={sent.offline} inExam={sent.inExam} targets={targets} />
        </div>
      ) : (
        <div className="space-y-4">
          <Segmented
            label="Loại"
            value={kind}
            onChange={setKind}
            items={[
              { key: 'URL', label: 'Trang web', title: 'Mở địa chỉ http:// / https:// bằng trình duyệt mặc định của máy' },
              { key: 'PROGRAM', label: 'Chương trình / thư mục', title: 'Tên chương trình như ô Run (Win+R), đường dẫn .exe, thư mục hoặc file' },
            ]}
          />
          <SavedChips
            items={saved.filter((x) => x.kind === kind)}
            current={{ kind, target, args: kind === 'PROGRAM' ? args.trim() : '' }}
            onUse={pickSaved}
            onPin={(x) => updateSaved(togglePin(saved, x))}
            onRemove={(x) => updateSaved(removeSaved(saved, x))}
          />
          {kind === 'URL' ? (
            <div>
              <label className="label" htmlFor="launch-url">
                Địa chỉ trang web
              </label>
              <input
                id="launch-url"
                className="input font-mono"
                placeholder="https://lms.vku.udn.vn/..."
                maxLength={2100}
                value={url}
                autoFocus
                onChange={(e) => setUrl(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void run()}
              />
              <div className="mt-1.5 text-2xs text-muted">Thiếu "https://" sẽ được tự thêm. Trang mở bằng trình duyệt mặc định trên từng máy.</div>
            </div>
          ) : (
            <>
              <div>
                <label className="label" htmlFor="launch-program">
                  Chương trình, thư mục hoặc file
                </label>
                <input
                  id="launch-program"
                  className="input font-mono"
                  placeholder="notepad · C:\Program Files\...\app.exe · %USERPROFILE%\Desktop\BaiTap"
                  maxLength={260}
                  value={program}
                  autoFocus
                  onChange={(e) => setProgram(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && void run()}
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {PROGRAM_PRESETS.map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      className={cx(
                        'rounded-lg border px-2 py-1 text-2xs transition',
                        program === p.target ? 'border-accent bg-accent/10 text-ink' : 'border-line bg-surface2 text-muted hover:text-ink',
                      )}
                      title={p.target}
                      onClick={() => {
                        setProgram(p.target);
                        setArgs(p.args ?? '');
                      }}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="label" htmlFor="launch-args">
                  Tham số (tùy chọn)
                </label>
                <input
                  id="launch-args"
                  className="input font-mono"
                  placeholder="vd. C:\BaiTap\de.txt"
                  maxLength={500}
                  value={args}
                  onChange={(e) => setArgs(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && void run()}
                />
                <div className="mt-1.5 text-2xs text-muted">Gõ giống ô Run (Win+R) của Windows; được dùng biến môi trường như %USERPROFILE%.</div>
              </div>
            </>
          )}
          {dirty && error && <div className="text-xs text-crit">{error}</div>}
          <Recipients targets={targets} />
        </div>
      )}
    </Modal>
  );
}

// ================================================================== Gửi file (v1.19+: nhiều file, gửi lần lượt)

export function SendFileDialog({ targets, onClose }: { targets: Computer[]; onClose: () => void }) {
  const tm = useTerms();
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  /** đang tải lên file thứ `index` (0-based) / `progress` % */
  const [upload, setUpload] = useState<{ index: number; progress: number } | null>(null);
  const [drag, setDrag] = useState(false);
  const [sends, setSends] = useState<FileSend[] | null>(null);
  const [skipped, setSkipped] = useState<{ offline: number[]; inExam: number[] }>({ offline: [], inExam: [] });
  const [states, setStates] = useState<FileStates>({});
  const [timedOut, setTimedOut] = useState(false);
  const [failedUpload, setFailedUpload] = useState<string | null>(null);
  const timer = useRef<number>();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const ids = (sends ?? []).map((s) => s.transferId).join(',');
  useEffect(() => {
    if (!ids) return;
    const mine = new Set(ids.split(','));
    const on = (e: ComputerEvent) => {
      if (e.type === 'FILE_STATUS' && mine.has(e.transferId)) setStates((st) => setFileState(st, e.transferId, e.computerId, e.state === 'SAVED', e.detail));
    };
    recentComputerEvents(() => true).forEach(on); // kết quả đến trước khi hộp kịp đăng ký
    return onComputerEvent(on);
  }, [ids]);

  const error = filesError(files, SEND_FILE_MAX_BYTES);
  const total = files.reduce((n, f) => n + f.size, 0);
  const names = new Map(targets.map((t) => [t.id, t.computerName]));
  const rows = sends ? fileRows(sends, states, names, timedOut) : null;

  const add = (list: FileList | null | undefined) => {
    // Chép NGAY: FileList là đối tượng "sống" – input bị xóa value ngay sau đó, updater chạy muộn sẽ thấy danh sách rỗng
    const picked = list ? Array.from(list) : [];
    if (picked.length) setFiles((cur) => mergeFiles(cur, picked));
  };

  const run = async () => {
    if (!files.length || error || busy) return;
    setBusy(true);
    setFailedUpload(null);
    const done: FileSend[] = [];
    const offline = new Set<number>();
    const inExam = new Set<number>();
    try {
      for (let i = 0; i < files.length; i++) {
        setUpload({ index: i, progress: 0 });
        try {
          const r = await api.sendFile(
            targets.map((t) => t.id),
            files[i],
            (p) => setUpload({ index: i, progress: p }),
          );
          done.push({ transferId: r.transferId, fileName: r.fileName, dispatched: r.dispatched });
          r.skippedOffline.forEach((id) => offline.add(id));
          r.skippedInExam.forEach((id) => inExam.add(id));
          if (!r.dispatched.length) break; // không máy nào nhận → khỏi tải các file sau
        } catch (e) {
          setFailedUpload(`Dừng ở “${files[i].name}”: ${errorMessage(e)}`);
          toast('error', `Không gửi được “${files[i].name}”`, errorMessage(e));
          break;
        }
      }
    } finally {
      setBusy(false);
      setUpload(null);
    }
    if (!done.length) return;
    const got = new Set(done.flatMap((d) => d.dispatched));
    setSkipped({ offline: [...offline].filter((id) => !got.has(id)), inExam: [...inExam].filter((id) => !got.has(id)) });
    setStates({});
    setTimedOut(false);
    setSends(done);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setTimedOut(true), 120_000);
    if (!got.size) toast('error', 'Không máy nào nhận file', 'Mọi máy đã chọn đang ngoại tuyến hoặc đang thi.');
  };

  const reset = () => {
    window.clearTimeout(timer.current);
    setSends(null);
    setFiles([]);
    setStates({});
    setTimedOut(false);
    setFailedUpload(null);
  };

  const sentNames = sends?.map((s) => s.fileName) ?? [];

  return (
    <Modal
      open
      onClose={onClose}
      icon={<FileUp />}
      title={targets.length === 1 ? `Gửi file – ${targets[0].computerName}` : `Gửi file – ${targets.length} máy`}
      subtitle={`File được lưu vào thư mục Desktop\\TaiLieu trên máy ${tm.user} (không ghi đè file cùng tên).`}
      width="max-w-xl"
      dismissable={!busy}
      footer={
        sends ? (
          <>
            <Button onClick={reset}>Gửi file khác</Button>
            <Button variant="primary" onClick={onClose}>
              Đóng
            </Button>
          </>
        ) : (
          <>
            <Button onClick={onClose} disabled={busy}>
              Hủy
            </Button>
            <Button variant="primary" loading={busy} disabled={!files.length || !!error} onClick={run} icon={<FileUp className="h-4 w-4" />}>
              {busy && upload
                ? files.length > 1
                  ? `Đang tải lên ${upload.index + 1}/${files.length} · ${upload.progress}%`
                  : `Đang tải lên ${upload.progress}%`
                : files.length > 1
                  ? `Gửi ${files.length} file`
                  : 'Gửi file'}
            </Button>
          </>
        )
      }
    >
      {sends ? (
        <div className="space-y-3">
          <ul className="space-y-1 rounded-lg bg-surface2 px-3 py-2 text-xs text-ink" aria-label="File đã gửi">
            {sentNames.map((n, i) => (
              <li key={`${n}-${i}`} className="flex items-center gap-2">
                <Paperclip className="h-3.5 w-3.5 shrink-0 text-muted" />
                <span className="truncate">{n}</span>
              </li>
            ))}
          </ul>
          {failedUpload && <div className="text-xs text-crit">{failedUpload} – các file sau chưa được gửi.</div>}
          {rows && rows.length > 0 && <ResultTable rows={rows} okText={sentNames.length > 1 ? 'đã nhận đủ' : 'đã nhận'} />}
          <SkippedNote offline={skipped.offline} inExam={skipped.inExam} targets={targets} />
        </div>
      ) : (
        <div className="space-y-4">
          <button
            type="button"
            disabled={busy}
            className={cx(
              'flex w-full flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed px-4 py-6 text-center transition',
              drag ? 'border-accent bg-accent/10' : 'border-line bg-surface2/60 hover:border-accent/60',
            )}
            onClick={() => input.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              if (!busy) add(e.dataTransfer.files);
            }}
          >
            <FileUp className="h-6 w-6 text-muted" />
            <span className="text-sm font-semibold text-ink">{files.length ? 'Thêm file' : 'Chọn file hoặc kéo thả vào đây'}</span>
            <span className="text-xs text-muted">Tối đa {SEND_FILE_MAX_COUNT} file, mỗi file tối đa 50 MB (tài liệu, đề bài, file .zip…)</span>
          </button>
          <input
            ref={input}
            type="file"
            multiple
            className="hidden"
            aria-label="Chọn file để gửi"
            onChange={(e) => {
              add(e.target.files);
              e.target.value = ''; // chọn lại cùng file vẫn nhận
            }}
          />
          {files.length > 0 && (
            <div className="rounded-xl border border-line">
              <div className="flex items-center justify-between border-b border-line px-3 py-1.5 text-xs text-muted">
                <span>
                  <b className="num text-ink">{files.length}</b> file · {fmtBytes(total)}
                </span>
                {!busy && (
                  <button type="button" className="hover:text-crit" onClick={() => setFiles([])}>
                    Bỏ hết
                  </button>
                )}
              </div>
              <ul className="max-h-44 divide-y divide-line overflow-y-auto">
                {files.map((f, i) => {
                  const bad = f.size === 0 || f.size > SEND_FILE_MAX_BYTES;
                  const state = upload ? (i < upload.index ? 'done' : i === upload.index ? 'now' : 'wait') : null;
                  return (
                    <li key={`${f.name}|${f.size}|${f.lastModified}`} className="flex items-center gap-2 px-3 py-1.5 text-xs">
                      {state === 'done' ? (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-ok" />
                      ) : state === 'now' ? (
                        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-accent" />
                      ) : (
                        <Paperclip className={cx('h-3.5 w-3.5 shrink-0', bad ? 'text-crit' : 'text-muted')} />
                      )}
                      <span className={cx('min-w-0 flex-1 truncate', bad ? 'text-crit' : 'text-ink')} title={f.name}>
                        {f.name}
                      </span>
                      <span className="num shrink-0 text-muted">{state === 'now' ? `${upload!.progress}%` : fmtBytes(f.size)}</span>
                      {!busy && (
                        <button
                          type="button"
                          className="shrink-0 rounded p-0.5 text-muted hover:bg-surface3 hover:text-crit"
                          title="Bỏ file này"
                          aria-label={`Bỏ ${f.name}`}
                          onClick={() => setFiles((cur) => cur.filter((x) => x !== f))}
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {error && <div className="text-xs text-crit">{error}</div>}
          {failedUpload && <div className="text-xs text-crit">{failedUpload}</div>}
          {busy && upload && (
            <div className="h-1.5 overflow-hidden rounded-full bg-surface2" aria-label="Tiến độ tải lên">
              <div
                className="h-full bg-accent transition-all"
                style={{ width: `${Math.round(((upload.index + upload.progress / 100) / files.length) * 100)}%` }}
              />
            </div>
          )}
          <Recipients targets={targets} />
        </div>
      )}
    </Modal>
  );
}
