// v1.22 – "Quét nhanh" trang Giám sát: gom máy theo ứng dụng đang dùng + danh sách ứng dụng cần để ý (lib/appWatch).
// Thay vì nhìn 40–50 màn hình: thấy ngay "VS Code · 20, Chrome · 4, Zalo · 1"; bấm 1 nhóm → lưới chỉ còn các máy đó.
import { AlertTriangle, AppWindow, Eye, Settings2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { DEFAULT_WATCH, MAX_WATCH, parseWatchList, type AppGroup } from '../lib/appWatch';
import { Button, Modal, cx } from './ui';

const SHOWN = 10;

export function AppScanBar({
  groups,
  active,
  onPick,
  watchCount,
  watchList,
  onWatchChange,
}: {
  groups: AppGroup[];
  /** Nhãn nhóm đang lọc, null = không lọc. */
  active: string | null;
  onPick: (label: string | null) => void;
  /** Số máy đang mở ứng dụng cần để ý. */
  watchCount: number;
  watchList: string[];
  onWatchChange: (list: string[]) => void;
}) {
  const [all, setAll] = useState(false);
  const [editing, setEditing] = useState(false);
  if (!groups.length) return null;
  const shown = all ? groups : groups.slice(0, SHOWN);

  return (
    <div className="card mb-4 flex flex-wrap items-center gap-2 px-3 py-2.5" aria-label="Ứng dụng đang dùng trên các máy">
      <span className="flex shrink-0 items-center gap-1.5 text-xs font-semibold text-ink">
        <Eye className="h-3.5 w-3.5 text-accent" /> Đang dùng
      </span>
      {shown.map((g) => {
        const on = active === g.label;
        return (
          <button
            key={g.label}
            type="button"
            aria-pressed={on}
            onClick={() => onPick(on ? null : g.label)}
            title={
              (on ? 'Bỏ lọc – hiện lại mọi máy' : `Chỉ hiện ${g.ids.length} máy đang dùng ${g.label}`) +
              (g.watched ? ' · có trong danh sách ứng dụng cần để ý' : g.rare ? ' · khác với số đông trong phòng' : '')
            }
            className={cx(
              'flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs transition',
              on
                ? 'border-accent bg-accent text-white'
                : g.watched
                  ? 'border-crit/50 bg-crit/10 text-crit hover:bg-crit/15'
                  : g.rare
                    ? 'border-warn/50 bg-warn/10 text-warn hover:bg-warn/15'
                    : 'border-line bg-surface2 text-ink/85 hover:border-line-strong hover:text-ink',
            )}
          >
            {(g.watched || g.rare) && !on && <AlertTriangle className="h-3 w-3" />}
            <span className="max-w-[10rem] truncate">{g.label}</span>
            <span className={cx('num rounded-full px-1.5 text-2xs', on ? 'bg-white/20' : 'bg-black/10 dark:bg-white/10')}>{g.ids.length}</span>
          </button>
        );
      })}
      {groups.length > SHOWN && (
        <button type="button" onClick={() => setAll((v) => !v)} className="text-xs text-muted hover:text-ink">
          {all ? 'Thu gọn' : `+${groups.length - SHOWN} ứng dụng khác`}
        </button>
      )}
      {active && (
        <Button size="sm" variant="ghost" icon={<X className="h-3.5 w-3.5" />} onClick={() => onPick(null)}>
          Bỏ lọc
        </Button>
      )}
      <div className="ml-auto flex items-center gap-2">
        {watchCount > 0 && (
          <span className="flex items-center gap-1 text-xs font-medium text-crit">
            <AlertTriangle className="h-3.5 w-3.5" /> {watchCount} máy mở ứng dụng cần để ý
          </span>
        )}
        <Button size="sm" variant="ghost" icon={<Settings2 className="h-3.5 w-3.5" />} onClick={() => setEditing(true)} title="Sửa danh sách ứng dụng / trang web cần để ý">
          Ứng dụng cần để ý ({watchList.length})
        </Button>
      </div>
      <WatchListDialog open={editing} list={watchList} onClose={() => setEditing(false)} onSave={onWatchChange} />
    </div>
  );
}

function WatchListDialog({ open, list, onClose, onSave }: { open: boolean; list: string[]; onClose: () => void; onSave: (l: string[]) => void }) {
  const [text, setText] = useState('');
  useEffect(() => {
    if (open) setText(list.join('\n')); // mở hộp → nạp danh sách hiện tại
  }, [open, list]);
  const parsed = parseWatchList(text);
  return (
    <Modal
      open={open}
      onClose={onClose}
      icon={<AppWindow />}
      title="Ứng dụng cần để ý"
      subtitle="Máy đang mở ứng dụng / trang web khớp danh sách sẽ hiện ở hàng Cần chú ý (chỉ báo, không tắt ứng dụng)."
      footer={
        <>
          <Button variant="ghost" onClick={() => setText(DEFAULT_WATCH.join('\n'))}>
            Khôi phục mặc định
          </Button>
          <div className="ml-auto flex gap-2">
            <Button onClick={onClose}>Hủy</Button>
            <Button
              variant="primary"
              onClick={() => {
                onSave(parsed);
                onClose();
              }}
            >
              Lưu ({parsed.length})
            </Button>
          </div>
        </>
      }
    >
      <label className="block text-xs text-muted" htmlFor="watch-list">
        Mỗi dòng 1 từ khóa (tối đa {MAX_WATCH}). Khớp tên chương trình (vd. <b>Zalo</b>) hoặc tiêu đề cửa sổ / tab trình duyệt (vd. <b>ChatGPT</b>, <b>YouTube</b>). Không
        phân biệt hoa thường, có dấu hay không dấu.
      </label>
      <textarea id="watch-list" rows={12} className="field mt-2 !h-56 min-h-[14rem] resize-y font-mono text-xs" value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />
      <p className="mt-2 text-2xs text-muted">Danh sách lưu trên máy này (mỗi giảng viên tự đặt). Để trống = không theo dõi ứng dụng nào.</p>
    </Modal>
  );
}
