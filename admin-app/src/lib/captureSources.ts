// v1.11 (docs/06 Mục 9.2): chọn nguồn trình chiếu (màn hình / cửa sổ) – phần thuần + nhớ lựa chọn gần nhất.

export type CaptureKind = 'screen' | 'window';

export interface CaptureSource {
  id: string;
  name: string;
  kind: CaptureKind;
  /** data URL ảnh thu nhỏ ~320×180 ('' nếu hệ điều hành không trả ảnh). */
  thumbnail: string;
  /** Màn hình: id của Display (khớp screen.getAllDisplays()) – lớp bút vẽ phủ đúng màn hình này. */
  displayId?: string;
}

/** Lựa chọn truyền cho startBroadcast. */
export interface CaptureChoice {
  id: string;
  name: string;
  kind: CaptureKind;
  displayId?: string;
}

export interface RememberedSource {
  kind: CaptureKind;
  name: string;
}

const KEY = 'labmaster.captureSource';

export function loadRememberedSource(): RememberedSource | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as RememberedSource | null;
    return v && (v.kind === 'screen' || v.kind === 'window') && typeof v.name === 'string' ? v : null;
  } catch {
    return null;
  }
}

export function rememberSource(s: RememberedSource) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ kind: s.kind, name: s.name }));
  } catch {
    /* bộ nhớ bị chặn */
  }
}

/**
 * Nguồn chọn sẵn khi mở hộp chọn: nguồn đã nhớ (cùng loại + cùng tên) nếu còn, nếu không là màn hình đầu tiên
 * (main xếp màn hình chính lên đầu), không có màn hình → nguồn đầu tiên.
 */
export function preselectSource(sources: CaptureSource[], remembered: RememberedSource | null): CaptureSource | null {
  if (remembered) {
    const hit = sources.find((s) => s.kind === remembered.kind && s.name === remembered.name);
    if (hit) return hit;
  }
  return sources.find((s) => s.kind === 'screen') ?? sources[0] ?? null;
}

/** Tên hiển thị cho màn hình: "Màn hình 1" thay vì "Screen 1" / "Entire screen". */
export function screenLabel(index: number, total: number): string {
  if (total <= 1) return 'Toàn màn hình';
  return `Màn hình ${index + 1}${index === 0 ? ' (chính)' : ''}`;
}

export const toChoice = (s: CaptureSource): CaptureChoice => ({ id: s.id, name: s.name, kind: s.kind, displayId: s.displayId });
