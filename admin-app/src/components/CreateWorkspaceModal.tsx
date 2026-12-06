import { AlertTriangle, ClipboardCheck, FileArchive, FolderOpen, FolderUp } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api/endpoints';
import { apiError, errorMessage } from '../api/http';
import { draftFromConfig, draftToConfig, type GradingDraft } from '../lib/grading';
import { GradingConfigEditor } from './GradingPanel';
import { fmtBytes, titleFromSource, validateWorkspaceForm, WS_MINUTES_MAX, WS_TITLE_MAX } from '../lib/workspace';
import { useTerms } from '../store/termsStore';
import { Button, Callout, Modal, Toggle, cx, toast } from './ui';

type Source =
  | { kind: 'folder'; name: string; files: { path: string; data: ArrayBuffer }[] }
  | { kind: 'zip'; name: string; data: ArrayBuffer };

const sourceBytes = (s: Source) => (s.kind === 'zip' ? s.data.byteLength : s.files.reduce((a, f) => a + f.data.byteLength, 0));

/** "Tạo bài tập" (docs/06 Mục 8): tên, thời gian làm bài, nguồn đề = thư mục hoặc 1 file .zip (đọc ở main process). */
export function CreateWorkspaceModal({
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
  const tm = useTerms();
  const [title, setTitle] = useState('');
  const [minutes, setMinutes] = useState('45');
  const [source, setSource] = useState<Source | null>(null);
  const [pickError, setPickError] = useState<string | null>(null);
  const [issues, setIssues] = useState<string[]>([]);
  const [picking, setPicking] = useState<'folder' | 'zip' | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  // v1.16 – mục tùy chọn "Chấm tự động (Java)": bật → cấu hình test ngay (lưu bằng PUT /grading sau khi tạo).
  const [grade, setGrade] = useState(false);
  const [gradeDraft, setGradeDraft] = useState<GradingDraft>(() => draftFromConfig(null));
  const bridge = typeof window !== 'undefined' ? window.labmaster : undefined;
  const canPick = !!bridge?.workspacePickFolder && !!bridge?.workspacePickZip;

  const reset = () => {
    setTitle('');
    setMinutes('45');
    setSource(null);
    setPickError(null);
    setIssues([]);
    setPicking(null);
    setBusy(false);
    setProgress(null);
    setGrade(false);
    setGradeDraft(draftFromConfig(null));
  };
  const close = () => {
    if (busy) return;
    reset();
    onClose();
  };

  const pick = async (kind: 'folder' | 'zip') => {
    if (!bridge) return;
    setPicking(kind);
    try {
      const r = kind === 'folder' ? await bridge.workspacePickFolder?.() : await bridge.workspacePickZip?.();
      if (!r) return; // hủy hộp thoại
      if ('error' in r) {
        setPickError(r.error);
        return;
      }
      const s: Source = 'files' in r ? { kind: 'folder', name: r.name, files: r.files } : { kind: 'zip', name: r.name, data: r.data };
      setSource(s);
      setPickError(null);
      setIssues([]);
      if (!title.trim()) setTitle(titleFromSource(s.name));
    } catch (e) {
      setPickError((e as Error).message || 'Không đọc được nguồn đề');
    } finally {
      setPicking(null);
    }
  };

  const submit = async () => {
    const g = grade ? draftToConfig(gradeDraft) : null;
    const v = [...validateWorkspaceForm({ title, minutes, hasSource: !!source }), ...(g ? g.errors.map((e) => `Chấm tự động – ${e}`) : [])];
    setIssues(v);
    if (v.length || !source) return;
    const form = new FormData();
    form.append('roomId', String(roomId));
    form.append('title', title.trim());
    form.append('durationMinutes', String(Number(minutes)));
    if (source.kind === 'zip') form.append('archive', new Blob([source.data], { type: 'application/zip' }), source.name);
    else for (const f of source.files) form.append('files', new Blob([f.data]), f.path);
    setBusy(true);
    setProgress(0);
    try {
      const r = await api.createWorkspace(form, setProgress);
      toast('success', 'Đã tạo bài tập', `${title.trim()} · ${Number(minutes)} phút – bấm “Phát đề” khi sẵn sàng`);
      if (g?.config) {
        try {
          await api.saveWorkspaceGrading(r.id, g.config, false);
        } catch (e) {
          toast('warning', 'Chưa lưu được cấu hình chấm tự động', `${apiError(e).message} – cấu hình lại ở tab “Chấm điểm” của bài tập.`);
        }
      }
      reset();
      onCreated(r.id);
    } catch (e) {
      toast('error', 'Tạo bài tập thất bại', errorMessage(e));
      setBusy(false);
      setProgress(null);
    }
  };

  return (
    <Modal
      open={open}
      onClose={close}
      dismissable={!busy}
      title="Tạo bài tập"
      icon={<FolderUp />}
      subtitle={roomName}
      width={grade ? 'max-w-4xl' : 'max-w-2xl'}
      footer={
        <>
          <span className="mr-auto self-center text-xs text-muted">Bài tập được lưu ở trạng thái “Chưa phát” – bạn chủ động bấm Phát đề.</span>
          <Button onClick={close} disabled={busy}>
            Hủy
          </Button>
          <Button variant="primary" loading={busy} disabled={!source} title={!source ? 'Chọn thư mục hoặc file .zip chứa đề trước' : undefined} onClick={() => void submit()}>
            {busy && progress != null && progress < 1 ? `Đang tải lên ${Math.round(progress * 100)}%` : 'Tạo bài tập'}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-[1fr_170px] gap-4">
        <div>
          <label className="label" htmlFor="ws-title">
            Tên bài tập
          </label>
          <input
            id="ws-title"
            className="input"
            maxLength={WS_TITLE_MAX}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Ví dụ: Lab 3 – Danh sách liên kết"
          />
        </div>
        <div>
          <label className="label" htmlFor="ws-min">
            Thời gian làm bài (phút)
          </label>
          <input id="ws-min" className="input num" type="number" min={1} max={WS_MINUTES_MAX} value={minutes} onChange={(e) => setMinutes(e.target.value)} />
        </div>
      </div>

      <div className="mt-5">
        <div className="label">Đề bài</div>
        {!canPick ? (
          <Callout tone="warn" icon={<AlertTriangle />}>
            Chọn thư mục / file .zip chỉ dùng được trong ứng dụng desktop LabMaster Admin.
          </Callout>
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              <Button icon={<FolderOpen className="h-4 w-4" />} loading={picking === 'folder'} disabled={busy || picking != null} onClick={() => void pick('folder')}>
                Chọn thư mục
              </Button>
              <Button icon={<FileArchive className="h-4 w-4" />} loading={picking === 'zip'} disabled={busy || picking != null} onClick={() => void pick('zip')}>
                Chọn file .zip
              </Button>
            </div>
            <p className="mt-1.5 text-xs text-muted">
              Thư mục: tối đa 2 000 file, 50 MB (tự bỏ <span className="font-mono">node_modules, .git, bin, obj, .vs</span>). File .zip: tối đa 50 MB. Máy {tm.user} nhận đề vào{' '}
              <span className="font-mono">Desktop\BaiTap\&lt;Tên bài&gt;</span>.
            </p>
            {source && (
              <div className={cx('mt-3 flex items-center gap-3 rounded-lg border border-line bg-surface2/60 px-3 py-2.5 text-sm')}>
                {source.kind === 'zip' ? <FileArchive className="h-5 w-5 shrink-0 text-accent" /> : <FolderOpen className="h-5 w-5 shrink-0 text-accent" />}
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{source.name}</div>
                  <div className="num text-xs text-muted">
                    {source.kind === 'zip' ? '1 file .zip' : `${source.files.length.toLocaleString('vi-VN')} file`} · {fmtBytes(sourceBytes(source))}
                  </div>
                </div>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => setSource(null)}>
                  Bỏ chọn
                </Button>
              </div>
            )}
            {pickError && <p className="mt-2 text-xs text-crit">{pickError}</p>}
          </>
        )}
      </div>

      <div className="mt-5 rounded-lg border border-line p-3">
        <div className="flex items-center gap-2">
          <ClipboardCheck className="h-4 w-4 text-accent" />
          <Toggle checked={grade} onChange={setGrade} disabled={busy}>
            <span className="text-sm font-medium text-ink">Chấm tự động (Java)</span>
          </Toggle>
          <span className="text-xs text-muted">Không bắt buộc – có thể cấu hình sau ở trang chi tiết bài tập.</span>
        </div>
        {grade && (
          <div className="mt-3">
            <GradingConfigEditor draft={gradeDraft} onChange={setGradeDraft} disabled={busy} />
            <p className="mt-2 text-xs text-muted">“Chạy lời giải mẫu” để điền kết quả mong đợi có trong “Cấu hình chấm” ở trang chi tiết sau khi tạo.</p>
          </div>
        )}
      </div>

      {issues.length > 0 && (
        <ul className="mt-3 space-y-0.5 text-xs text-crit">
          {issues.map((i) => (
            <li key={i}>{i}</li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
