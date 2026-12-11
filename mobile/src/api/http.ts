// Gọi REST tới Server (docs/03): JWT + X-Client-Id, lỗi theo định dạng Mục 0, thông báo tiếng Việt.
import * as Crypto from 'expo-crypto';
import type { ApiErrorBody } from './types';

/** UUID ngẫu nhiên mỗi lần mở app (docs/03 Mục 2.6) – gửi kèm REST và STOMP CONNECT. */
export const clientId: string = Crypto.randomUUID();

let baseUrl = '';
let token: string | null = null;
let onUnauthorized: (() => void) | null = null;

export function configureHttp(opts: { baseUrl?: string; token?: string | null; onUnauthorized?: () => void }) {
  if (opts.baseUrl !== undefined) baseUrl = opts.baseUrl;
  if (opts.token !== undefined) token = opts.token;
  if (opts.onUnauthorized !== undefined) onUnauthorized = opts.onUnauthorized;
}

export const getBaseUrl = () => baseUrl;
export const getToken = () => token;

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const NETWORK_MSG = 'Không kết nối được tới máy chủ. Kiểm tra địa chỉ máy chủ và điện thoại có cùng mạng Wi-Fi / LAN với máy chủ.';

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error && err.message) return err.message;
  return 'Đã có lỗi xảy ra.';
}

type Query = Record<string, string | number | boolean | null | undefined>;

function buildUrl(path: string, query?: Query): string {
  let url = baseUrl + path;
  if (query) {
    const qs = Object.entries(query)
      .filter(([, v]) => v !== undefined && v !== null && v !== '')
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
      .join('&');
    if (qs) url += (url.includes('?') ? '&' : '?') + qs;
  }
  return url;
}

function headers(json: boolean): Record<string, string> {
  const h: Record<string, string> = { 'X-Client-Id': clientId, Accept: 'application/json' };
  if (json) h['Content-Type'] = 'application/json; charset=UTF-8';
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
}

async function toApiError(res: Response, isLogin: boolean): Promise<ApiError> {
  let body: Partial<ApiErrorBody> | null = null;
  try {
    body = (await res.json()) as Partial<ApiErrorBody>;
  } catch {
    body = null;
  }
  if (res.status === 401 && !isLogin) onUnauthorized?.();
  const fallback =
    res.status === 401
      ? isLogin
        ? 'Sai tên đăng nhập hoặc mật khẩu.'
        : 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.'
      : res.status === 403
        ? 'Bạn không có quyền thực hiện thao tác này.'
        : `Máy chủ trả lỗi ${res.status}.`;
  return new ApiError(res.status, body?.error ?? 'HTTP_' + res.status, body?.message || fallback);
}

export interface RequestOptions {
  query?: Query;
  body?: unknown;
  timeoutMs?: number;
}

export async function request<T>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, opts: RequestOptions = {}): Promise<T> {
  if (!baseUrl) throw new ApiError(0, 'NO_SERVER', 'Chưa cấu hình địa chỉ máy chủ.');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 15_000);
  let res: Response;
  try {
    res = await fetch(buildUrl(path, opts.query), {
      method,
      headers: headers(opts.body !== undefined),
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: ctrl.signal,
    });
  } catch (e) {
    const aborted = (e as { name?: string })?.name === 'AbortError';
    throw new ApiError(0, aborted ? 'TIMEOUT' : 'NETWORK', aborted ? 'Máy chủ không phản hồi (quá thời gian chờ).' : NETWORK_MSG);
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw await toApiError(res, path.endsWith('/auth/login'));
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

export const get = <T>(path: string, query?: Query) => request<T>('GET', path, { query });
export const post = <T>(path: string, body?: unknown) => request<T>('POST', path, { body: body ?? undefined });
export const del = <T>(path: string) => request<T>('DELETE', path);

/** Tải file lên (multipart) bằng XMLHttpRequest để có tiến độ %. `file` theo định dạng FormData của React Native. */
export function upload<T>(
  path: string,
  fields: Record<string, string>,
  file: { uri: string; name: string; type: string; webFile?: Blob },
  onProgress?: (percent: number) => void,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const fd = new FormData();
    if (file.webFile) fd.append('file', file.webFile, file.name);
    // React Native: FormData nhận {uri, name, type}
    else fd.append('file', { uri: file.uri, name: file.name, type: file.type } as unknown as Blob);
    for (const [k, v] of Object.entries(fields)) fd.append(k, v);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', buildUrl(path));
    xhr.setRequestHeader('X-Client-Id', clientId);
    xhr.setRequestHeader('Accept', 'application/json');
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) onProgress?.(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      let body: (Partial<ApiErrorBody> & T) | null = null;
      try {
        body = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        body = null;
      }
      if (xhr.status >= 200 && xhr.status < 300) return resolve(body as T);
      if (xhr.status === 401) onUnauthorized?.();
      const msg =
        body?.message ||
        (xhr.status === 413 ? 'File quá lớn (tối đa 50 MB).' : `Máy chủ trả lỗi ${xhr.status}.`);
      reject(new ApiError(xhr.status, body?.error ?? 'HTTP_' + xhr.status, msg));
    };
    xhr.onerror = () => reject(new ApiError(0, 'NETWORK', NETWORK_MSG));
    xhr.ontimeout = () => reject(new ApiError(0, 'TIMEOUT', 'Tải file quá thời gian chờ.'));
    xhr.send(fd);
  });
}
