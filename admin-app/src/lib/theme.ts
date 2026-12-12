// Giao diện tối / sáng / theo hệ thống (docs/06 Mục 6). Lưu trong settings; public/theme-init.js
// áp cùng quy tắc trước lần vẽ đầu tiên để không nháy màu.
import { create } from 'zustand';
import { FONT_SCALE_PX, loadSettings, saveSettings, type FontScale, type ThemePref } from './settings';

export type ResolvedTheme = 'dark' | 'light';

const media = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

export function resolveTheme(pref: ThemePref): ResolvedTheme {
  if (pref === 'system') return media && !media.matches ? 'light' : 'dark';
  return pref === 'light' ? 'light' : 'dark';
}

function apply(resolved: ResolvedTheme) {
  if (typeof document !== 'undefined') document.documentElement.setAttribute('data-theme', resolved);
}

function applyFont(scale: FontScale) {
  if (typeof document !== 'undefined') document.documentElement.style.fontSize = `${FONT_SCALE_PX[scale] ?? 16}px`;
}

function applyContrast(on: boolean) {
  if (typeof document !== 'undefined') document.documentElement.toggleAttribute('data-contrast', on);
}

interface ThemeState {
  pref: ThemePref;
  resolved: ResolvedTheme;
  setPref: (p: ThemePref) => void;
  fontScale: FontScale;
  setFontScale: (s: FontScale) => void;
  highContrast: boolean;
  setHighContrast: (v: boolean) => void;
}

const initial = loadSettings().theme;

export const useTheme = create<ThemeState>((set) => ({
  pref: initial,
  resolved: resolveTheme(initial),
  fontScale: loadSettings().fontScale,
  highContrast: loadSettings().highContrast,
  setHighContrast: (highContrast) => {
    saveSettings({ highContrast });
    applyContrast(highContrast);
    set({ highContrast });
  },
  setFontScale: (fontScale) => {
    saveSettings({ fontScale });
    applyFont(fontScale);
    set({ fontScale });
  },
  setPref: (pref) => {
    saveSettings({ theme: pref });
    const resolved = resolveTheme(pref);
    apply(resolved);
    set({ pref, resolved });
  },
}));

apply(useTheme.getState().resolved);
applyFont(useTheme.getState().fontScale);
applyContrast(useTheme.getState().highContrast);

// Đang chọn "Theo hệ thống" mà Windows đổi chế độ màu → đổi theo ngay.
media?.addEventListener?.('change', () => {
  const { pref } = useTheme.getState();
  if (pref !== 'system') return;
  const resolved = resolveTheme(pref);
  apply(resolved);
  useTheme.setState({ resolved });
});

export const THEME_LABEL: Record<ThemePref, string> = { dark: 'Tối', light: 'Sáng', system: 'Theo hệ thống' };
