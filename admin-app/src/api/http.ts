import axios, { AxiosError } from 'axios';
import { emitRoomForbidden, isRoomForbidden, parseScope } from '../lib/roomAccess';
import { clientId, loadSettings } from '../lib/settings';
import { useAuth } from '../store/authStore';
import type { ApiError } from './types';

declare module 'axios' {
  interface AxiosRequestConfig {
    /** Request dọn dẹp (stop): 403 ROOM_FORBIDDEN không phát sự kiện (tránh toast/tải lại lặp). */
    silentForbidden?: boolean;
  }
}

export const http = axios.create({ timeout: 15_000 });

export function configureHttp() {
  const s = loadSettings();
  http.defaults.baseURL = s.serverUrl;
}

http.interceptors.request.use((config) => {
  const token = useAuth.getState().token;
  if (token) config.headers.set('Authorization', `Bearer ${token}`);
  config.headers.set('X-Client-Id', clientId);
  return config;
});

http.interceptors.response.use(
  (r) => r,
  (err: AxiosError) => {
    const isLogin = err.config?.url?.includes('/auth/login');
    // 401 → logout, trừ request đăng nhập (sai mật khẩu phải hiện lỗi ngay ở form).
    if (err.response?.status === 401 && !isLogin) useAuth.getState().logout('unauthorized');
    // v1.5: xử lý tập trung 403 ROOM_FORBIDDEN (toast + tải lại phòng/quyền + đóng Remote/lưới) – lib/accessSync.ts.
    if (isRoomForbidden(err.response?.status, err.response?.data) && !err.config?.silentForbidden) {
      const data = err.response?.data as { message?: string } | undefined;
      emitRoomForbidden({ source: 'rest', url: err.config?.url, message: data?.message, ...parseScope(err.config?.url) });
    }
    return Promise.reject(err);
  },
);

/** Lấy thông điệp lỗi theo định dạng docs/03 Mục 0, fallback tiếng Việt. */
export function apiError(err: unknown): ApiError {
  const e = err as AxiosError<ApiError>;
  if (e?.response?.data && typeof e.response.data === 'object' && 'error' in e.response.data) {
    return e.response.data;
  }
  if (e?.response) {
    return { status: e.response.status, error: 'HTTP_' + e.response.status, message: `Máy chủ trả lỗi ${e.response.status}.` };
  }
  if (e?.code === 'ECONNABORTED') return { status: 0, error: 'TIMEOUT', message: 'Máy chủ không phản hồi (quá thời gian chờ).' };
  return { status: 0, error: 'NETWORK', message: 'Không kết nối được tới máy chủ. Kiểm tra địa chỉ máy chủ và kết nối mạng LAN.' };
}

export const errorMessage = (err: unknown) => apiError(err).message;
