// v1.22 (docs/03 Mục 7.9, docs/06): app GIẢNG VIÊN gửi ảnh màn hình máy mình mỗi 5 s để quản trị viên xem ở
// Quản trị → Tài khoản – không cần LabAgent trên máy giảng viên. Chỉ chạy trong Electron (có captureStaffScreen).
import { useEffect } from 'react';
import { api } from '../api/endpoints';
import { apiError } from '../api/http';

export const STAFF_SCREEN_INTERVAL_MS = 5000;

/** Server cũ chưa có tính năng (404) → thử lại sau khoảng này (Server có thể được cập nhật trong lúc app đang mở). */
export const STAFF_SCREEN_RETRY_MS = 60_000;

/** Gắn trong AppShell: `enabled` = đang đăng nhập tài khoản giảng viên. Server cũ (404) → tạm dừng rồi thử lại. */
export function useStaffScreenUpload(enabled: boolean) {
  useEffect(() => {
    const capture = typeof window !== 'undefined' ? window.labmaster?.captureStaffScreen : undefined;
    if (!enabled || !capture) return;
    let stopped = false;
    let busy = false;
    let pausedUntil = 0;
    const tick = async () => {
      if (stopped || busy || Date.now() < pausedUntil) return;
      busy = true;
      try {
        const shot = await capture();
        if (shot && !stopped) await api.uploadMyScreen(shot.jpeg, shot.host);
      } catch (e) {
        const st = apiError(e).status;
        if (st === 404 || st === 405) pausedUntil = Date.now() + STAFF_SCREEN_RETRY_MS; // Server chưa có tính năng này
      } finally {
        busy = false;
      }
    };
    void tick();
    const t = setInterval(() => void tick(), STAFF_SCREEN_INTERVAL_MS);
    return () => {
      stopped = true;
      clearInterval(t);
    };
  }, [enabled]);
}
