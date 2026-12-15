// v1.22 (docs/03 Mục 7.9): quản trị viên xem màn hình máy giảng viên (ảnh app giảng viên gửi mỗi 5 s) – không cần LabAgent.
import { Monitor } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api/endpoints';
import { apiError } from '../api/http';
import type { AdminUser } from '../api/types';
import { fmtAgo, fmtDateTime } from '../lib/format';
import { Button, Modal, Spinner } from './ui';

const POLL_MS = 3000;

export function StaffScreenModal({ user, online, onClose }: { user: AdminUser; online: boolean; onClose: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [meta, setMeta] = useState<{ capturedAt: string | null; host: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    let current: string | null = null;
    const load = async () => {
      try {
        const r = await api.userScreen(user.id);
        if (cancelled) return;
        const next = URL.createObjectURL(r.blob);
        if (current) URL.revokeObjectURL(current);
        current = next;
        setUrl(next);
        setMeta({ capturedAt: r.capturedAt, host: r.host });
        setError(null);
      } catch (e) {
        if (cancelled) return;
        const a = apiError(e);
        setError(a.status === 404 ? 'Chưa nhận được ảnh màn hình. Giảng viên cần đăng nhập bằng app trên máy tính (bản mới).' : a.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    const t = setInterval(() => void load(), POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(t);
      if (current) URL.revokeObjectURL(current);
    };
  }, [user.id]);

  const status = !online ? 'Ngoại tuyến – đang hiện ảnh cuối cùng' : 'Đang trực tuyến – tự cập nhật mỗi vài giây';
  return (
    <Modal
      open
      onClose={onClose}
      title={`Màn hình của ${user.fullName}`}
      subtitle={`${user.username}${meta?.host ? ` · máy ${meta.host}` : ''} · ${status}`}
      icon={<Monitor />}
      width="max-w-5xl"
      footer={<Button onClick={onClose}>Đóng</Button>}
    >
      {loading && !url ? (
        <div className="grid h-64 place-items-center">
          <Spinner />
        </div>
      ) : url ? (
        <figure>
          <img src={url} alt={`Màn hình của ${user.fullName}`} className="w-full rounded-lg border border-line bg-black object-contain" />
          <figcaption className="mt-2 text-xs text-muted">
            {meta?.capturedAt ? `Chụp lúc ${fmtDateTime(meta.capturedAt)} (${fmtAgo(meta.capturedAt)})` : null}
            {error ? ` · ${error}` : null}
          </figcaption>
        </figure>
      ) : (
        <p className="py-10 text-center text-sm text-muted">{error}</p>
      )}
    </Modal>
  );
}
