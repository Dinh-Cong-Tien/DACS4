// v1.17 – Server có ngân hàng câu hỏi không (GET /question-bank/topics: 404 = Server cũ → ẩn trang & tab "Từ ngân hàng câu hỏi").
import { create } from 'zustand';
import { api } from '../api/endpoints';
import { apiError } from '../api/http';
import { useAuth } from './authStore';

interface QbankState {
  /** null = chưa biết; false = Server cũ (404/405). */
  supported: boolean | null;
  probe: () => Promise<boolean | null>;
  setSupported: (v: boolean) => void;
  reset: () => void;
}

let inflight: Promise<boolean | null> | null = null;

export const isUnsupported = (e: unknown) => {
  const s = apiError(e).status;
  return s === 404 || s === 405;
};

export const useQbank = create<QbankState>((set, get) => ({
  supported: null,
  probe: () => {
    if (get().supported != null) return Promise.resolve(get().supported);
    inflight ??= api
      .bankTopics()
      .then(() => {
        set({ supported: true });
        return true;
      })
      .catch((e) => {
        // Lỗi mạng / 5xx: chưa kết luận (thử lại lần sau), không ẩn trang.
        if (isUnsupported(e)) set({ supported: false });
        return get().supported;
      })
      .finally(() => {
        inflight = null;
      });
    return inflight;
  },
  setSupported: (v) => set({ supported: v }),
  reset: () => set({ supported: null }),
}));

// Đăng xuất / đổi tài khoản / đổi Server → hỏi lại.
useAuth.subscribe((s, prev) => {
  if (s.token !== prev.token) useQbank.getState().reset();
});
