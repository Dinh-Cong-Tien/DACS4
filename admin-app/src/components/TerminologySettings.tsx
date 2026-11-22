import { Check, Languages } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api/endpoints';
import { errorMessage } from '../api/http';
import { PRESETS, PRESET_LABEL, TERM_MAX, cap, setTerms, useTerms, type Terms, type TermsPreset } from '../store/termsStore';
import { Button, cx, toast } from './ui';

const FIELDS: { key: keyof Omit<Terms, 'preset'>; label: string; hint: string }[] = [
  { key: 'manager', label: 'Người điều khiển các máy', hint: 'vd. giảng viên, quản lý, kỹ thuật viên' },
  { key: 'user', label: 'Người dùng máy trạm', hint: 'vd. sinh viên, nhân viên, học viên' },
  { key: 'session', label: 'Phiên có điểm danh', hint: 'vd. buổi học, ca làm việc, lớp' },
  { key: 'exam', label: 'Bài trắc nghiệm', hint: 'vd. ca thi, bài kiểm tra, bài sát hạch' },
  { key: 'userCode', label: 'Mã người làm bài', hint: 'vd. mã sinh viên, mã nhân viên' },
];

const PRESET_DESC: Record<TermsPreset, string> = {
  GENERAL: 'Dùng cho mọi nơi – từ ngữ trung tính',
  EDUCATION: 'Trường học, trung tâm đào tạo',
  ENTERPRISE: 'Công ty, văn phòng, phòng đào tạo nội bộ',
  CUSTOM: 'Tự đặt tên từng vai trò',
};

/**
 * v1.7 – "Môi trường sử dụng": hệ thống vận hành chung, chỉ cách gọi vai trò / hoạt động thay đổi theo nơi dùng.
 * Quản trị viên chọn bộ có sẵn hoặc tự đặt; áp dụng cho mọi Admin App và mọi máy trạm (Server đẩy ngay tới Agent).
 */
export function TerminologySettings({ admin }: { admin: boolean }) {
  const current = useTerms();
  const [preset, setPreset] = useState<TermsPreset>(current.preset);
  const [custom, setCustom] = useState<Terms>({ ...current, preset: 'CUSTOM' });
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    setPreset(current.preset);
    if (current.preset === 'CUSTOM') setCustom({ ...current, preset: 'CUSTOM' });
  }, [current]);

  const draft: Terms = preset === 'CUSTOM' ? custom : PRESETS[preset];
  const invalid = preset === 'CUSTOM' && FIELDS.some((f) => !custom[f.key].trim() || custom[f.key].trim().length > TERM_MAX);
  const dirty = (['preset', ...FIELDS.map((f) => f.key)] as (keyof Terms)[]).some((k) => draft[k] !== current[k]);

  const save = async () => {
    setSaving(true);
    try {
      const saved = await api.putTerminology(draft);
      setTerms(saved);
      toast('success', 'Đã đổi môi trường sử dụng', `${cap(saved.manager)} / ${cap(saved.user)} – áp dụng ngay cho mọi máy trạm đang kết nối.`);
    } catch (e) {
      toast('error', 'Không lưu được', errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Bộ từ hiển thị">
        {(Object.keys(PRESET_LABEL) as TermsPreset[]).map((p) => {
          const sample = p === 'CUSTOM' ? custom : PRESETS[p];
          const active = preset === p;
          return (
            <button
              key={p}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => setPreset(p)}
              className={cx(
                'rounded-xl border px-3.5 py-2.5 text-left transition disabled:cursor-default',
                active ? 'border-accent bg-accent/[0.08]' : 'border-line hover:border-line-strong disabled:hover:border-line',
              )}
            >
              <div className="flex items-center gap-2 text-sm font-semibold">
                {PRESET_LABEL[p]}
                {active && <Check className="ml-auto h-4 w-4 text-accent" />}
              </div>
              <div className="mt-0.5 text-xs text-muted">{PRESET_DESC[p]}</div>
              <div className="mt-1.5 text-2xs text-ink/75">
                {cap(sample.manager)} · {cap(sample.user)} · {cap(sample.session)} · {cap(sample.exam)}
              </div>
            </button>
          );
        })}
      </div>

      {preset === 'CUSTOM' && (
        <div className="grid gap-3 sm:grid-cols-2">
          {FIELDS.map((f) => (
            <div key={f.key}>
              <label className="label" htmlFor={`term-${f.key}`}>
                {f.label}
              </label>
              <input
                id={`term-${f.key}`}
                className="input"
                maxLength={TERM_MAX}
                value={custom[f.key]}
                placeholder={f.hint}
                onChange={(e) => setCustom((c) => ({ ...c, [f.key]: e.target.value }))}
              />
            </div>
          ))}
        </div>
      )}

      <div className="rounded-xl border border-dashed border-line-strong p-3 text-xs text-muted">
        <div className="eyebrow mb-1.5 flex items-center gap-1.5">
          <Languages className="h-3.5 w-3.5" /> Xem trước trên máy trạm
        </div>
        <p>
          “Máy tính đã được <b className="text-ink">{draft.manager || '…'}</b> tạm khóa.” · “Thông báo từ <b className="text-ink">{draft.manager || '…'}</b>” · Bắt đầu{' '}
          <b className="text-ink">{draft.session || '…'}</b> · Tạo <b className="text-ink">{draft.exam || '…'}</b> · Nhập <b className="text-ink">{draft.userCode || '…'}</b>
        </p>
      </div>

      {admin ? (
        <div className="flex items-center gap-3">
          <Button variant="primary" onClick={save} loading={saving} disabled={!dirty || invalid}>
            Lưu môi trường sử dụng
          </Button>
          {invalid && <span className="text-xs text-crit">Nhập đủ 5 tên (tối đa {TERM_MAX} ký tự mỗi tên).</span>}
        </div>
      ) : (
        <p className="text-xs text-muted">Bạn có thể chọn xem trước cách gọi vai trò ở trên. Chỉ tài khoản Quản trị viên (admin) mới có quyền lưu áp dụng cho toàn hệ thống.</p>
      )}
    </div>
  );
}
