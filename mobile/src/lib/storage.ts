// Lưu cấu hình nhỏ trên máy: điện thoại → expo-secure-store (mã hóa, giữ JWT an toàn); web (chạy thử) → localStorage.
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

const isWeb = Platform.OS === 'web';

export async function getItem(key: string): Promise<string | null> {
  try {
    if (isWeb) return globalThis.localStorage?.getItem(key) ?? null;
    return await SecureStore.getItemAsync(key);
  } catch {
    return null;
  }
}

export async function setItem(key: string, value: string): Promise<void> {
  try {
    if (isWeb) globalThis.localStorage?.setItem(key, value);
    else await SecureStore.setItemAsync(key, value);
  } catch {
    /* bộ nhớ đầy / bị chặn – bỏ qua, lần sau đăng nhập lại */
  }
}

export async function removeItem(key: string): Promise<void> {
  try {
    if (isWeb) globalThis.localStorage?.removeItem(key);
    else await SecureStore.deleteItemAsync(key);
  } catch {
    /* bỏ qua */
  }
}

/** Khóa SecureStore chỉ cho phép chữ, số, ".", "-", "_". */
export const KEYS = {
  server: 'labmaster.server',
  token: 'labmaster.token',
  tokenExp: 'labmaster.tokenExp',
  user: 'labmaster.user',
  lastUsername: 'labmaster.lastUsername',
} as const;
