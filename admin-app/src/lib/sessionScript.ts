// FT-06 – kịch bản "Bắt đầu / Kết thúc buổi học": gộp các lệnh lặp lại mỗi buổi thành một lần bấm.
// Lựa chọn lưu theo từng tài khoản giảng viên (localStorage của máy giảng viên).
import { APP_PRESETS } from './appPolicy';

export interface SessionScript {
  start: {
    /** Mở khóa mọi máy của phòng (máy khóa từ buổi trước). */
    unlockAll: boolean;
    /** Bật chặn ứng dụng theo danh sách `blockList`. */
    blockApps: boolean;
    blockList: string[];
  };
  end: {
    /** Thu mọi bài tập đang chạy của phòng. */
    collectWorkspaces: boolean;
    /** Khóa mọi máy với lời nhắn kết thúc buổi. */
    lockAll: boolean;
    /** Tắt chặn ứng dụng (trả máy về bình thường cho buổi sau). */
    policyOff: boolean;
  };
}

export const DEFAULT_SCRIPT: SessionScript = {
  start: { unlockAll: true, blockApps: false, blockList: APP_PRESETS.find((p) => p.key === 'social')?.apps ?? [] },
  end: { collectWorkspaces: true, lockAll: false, policyOff: true },
};

export const END_LOCK_MESSAGE = 'Buổi học đã kết thúc';

const key = (userId: number | null | undefined) => `labmaster.sessionScript.${userId ?? 'anon'}`;

export function loadScript(userId: number | null | undefined): SessionScript {
  try {
    const raw = localStorage.getItem(key(userId));
    if (!raw) return structuredClone(DEFAULT_SCRIPT);
    const p = JSON.parse(raw) as Partial<SessionScript>;
    return {
      start: { ...DEFAULT_SCRIPT.start, ...p.start },
      end: { ...DEFAULT_SCRIPT.end, ...p.end },
    };
  } catch {
    return structuredClone(DEFAULT_SCRIPT);
  }
}

export function saveScript(userId: number | null | undefined, s: SessionScript) {
  try {
    localStorage.setItem(key(userId), JSON.stringify(s));
  } catch {
    /* bộ nhớ bị chặn: chỉ dùng trong phiên */
  }
}

export interface StepResult {
  label: string;
  ok: boolean;
  detail?: string;
}

/** Chạy lần lượt từng bước; bước lỗi không chặn bước sau. */
export async function runSteps(steps: { label: string; run: () => Promise<string | void> }[]): Promise<StepResult[]> {
  const out: StepResult[] = [];
  for (const s of steps) {
    try {
      const detail = await s.run();
      out.push({ label: s.label, ok: true, detail: detail || undefined });
    } catch (e) {
      out.push({ label: s.label, ok: false, detail: e instanceof Error ? e.message : String(e) });
    }
  }
  return out;
}

/** Câu tóm tắt cho thông báo sau khi chạy kịch bản. */
export function summarizeSteps(r: StepResult[]): { ok: boolean; body: string } {
  const failed = r.filter((x) => !x.ok);
  if (!r.length) return { ok: true, body: '' };
  if (!failed.length) return { ok: true, body: r.map((x) => (x.detail ? `${x.label}: ${x.detail}` : x.label)).join(' · ') };
  return { ok: false, body: `Chưa làm được: ${failed.map((x) => `${x.label}${x.detail ? ` (${x.detail})` : ''}`).join('; ')}` };
}

/**
 * Chính sách chặn khi bắt đầu buổi: GỘP danh sách mạng xã hội / game vào chính sách hiện có, không ghi đè.
 * - Phòng đang OFF → bật danh sách đen chỉ gồm `list`.
 * - Đang danh sách đen → thêm các tiến trình còn thiếu, giữ thông báo riêng của phòng.
 * - Đang danh sách trắng (chỉ cho phép vài ứng dụng) → đã chặt hơn → null (bỏ qua bước này).
 */
export const MAX_POLICY_PROCESSES = 200;

export function mergeBlockPolicy(
  current: { mode: 'OFF' | 'BLACKLIST' | 'WHITELIST'; processes: string[]; message: string | null } | null,
  list: string[],
): { mode: 'BLACKLIST'; processes: string[]; message: string | null } | null {
  if (current?.mode === 'WHITELIST') return null;
  const base = current?.mode === 'BLACKLIST' ? current.processes : [];
  const seen = new Set(base.map((p) => p.toLowerCase()));
  const add = list.filter((p) => !seen.has(p.toLowerCase()));
  // Đã chặn đủ → không gửi lại (tránh ghi audit thừa)
  if (current?.mode === 'BLACKLIST' && !add.length) return null;
  // Server nhận tối đa MAX_POLICY_PROCESSES tiến trình (AppPolicyService) → giữ danh sách sẵn có, thêm đến khi đủ
  return { mode: 'BLACKLIST', processes: [...base, ...add].slice(0, Math.max(base.length, MAX_POLICY_PROCESSES)), message: current?.message ?? null };
}
