// v1.12 (docs/06 Mục 10): tên thân thiện của ứng dụng đang dùng + rút gọn tiêu đề cửa sổ (hàm thuần, có test).
import { fold } from './roomSearch';

/** Tên tiến trình (chữ thường) → tên hiển thị. Ứng dụng không có trong bảng: bỏ đuôi `.exe`. */
const FRIENDLY: Record<string, string> = {
  'code.exe': 'VS Code',
  'chrome.exe': 'Chrome',
  'msedge.exe': 'Edge',
  'firefox.exe': 'Firefox',
  'opera.exe': 'Opera',
  'brave.exe': 'Brave',
  'coccoc.exe': 'Cốc Cốc',
  'browser.exe': 'Cốc Cốc',
  'devenv.exe': 'Visual Studio',
  'idea64.exe': 'IntelliJ IDEA',
  'idea.exe': 'IntelliJ IDEA',
  'pycharm64.exe': 'PyCharm',
  'pycharm.exe': 'PyCharm',
  'webstorm64.exe': 'WebStorm',
  'clion64.exe': 'CLion',
  'rider64.exe': 'Rider',
  'studio64.exe': 'Android Studio',
  'eclipse.exe': 'Eclipse',
  'netbeans64.exe': 'NetBeans',
  'devcpp.exe': 'Dev-C++',
  'codeblocks.exe': 'Code::Blocks',
  'notepad.exe': 'Notepad',
  'notepad++.exe': 'Notepad++',
  'zalo.exe': 'Zalo',
  'discord.exe': 'Discord',
  'telegram.exe': 'Telegram',
  'messenger.exe': 'Messenger',
  'teams.exe': 'Teams',
  'ms-teams.exe': 'Teams',
  'zoom.exe': 'Zoom',
  'winword.exe': 'Word',
  'powerpnt.exe': 'PowerPoint',
  'excel.exe': 'Excel',
  'onenote.exe': 'OneNote',
  'outlook.exe': 'Outlook',
  'acrord32.exe': 'Adobe Reader',
  'acrobat.exe': 'Adobe Acrobat',
  'explorer.exe': 'File Explorer',
  'cmd.exe': 'Command Prompt',
  'powershell.exe': 'PowerShell',
  'windowsterminal.exe': 'Windows Terminal',
  'wt.exe': 'Windows Terminal',
  'mspaint.exe': 'Paint',
  'calc.exe': 'Máy tính',
  'calculatorapp.exe': 'Máy tính',
  'ssms.exe': 'SQL Server Management Studio',
  'mysqlworkbench.exe': 'MySQL Workbench',
  'packettracer.exe': 'Packet Tracer',
  'wireshark.exe': 'Wireshark',
  'vlc.exe': 'VLC',
  'spotify.exe': 'Spotify',
  'steam.exe': 'Steam',
  'labagent.exe': 'LabAgent',
};

/** "Code.exe" → "VS Code"; "Unity.exe" → "Unity"; rỗng → "Không rõ". */
export function friendlyAppName(process: string | null | undefined): string {
  const p = (process ?? '').trim();
  if (!p) return 'Không rõ';
  const base = p.replace(/^.*[\\/]/, '');
  return FRIENDLY[base.toLowerCase()] ?? (base.replace(/\.exe$/i, '') || base);
}

/** Hậu tố tên ứng dụng thường gặp ở cuối tiêu đề cửa sổ (bỏ đi cho gọn, tên ứng dụng đã hiện riêng). */
const TITLE_SUFFIX = /\s+[-–—|]\s+(Visual Studio Code|Google Chrome|Microsoft​? ?Edge|Mozilla Firefox|Microsoft Visual Studio|IntelliJ IDEA|PyCharm|Word|Excel|PowerPoint|Notepad\+\+|Notepad|Zalo|Opera|Cốc Cốc)(\s.*)?$/i;

/** Tiêu đề rút gọn: bỏ hậu tố tên ứng dụng, cắt còn `max` ký tự (thêm "…"). */
export function shortTitle(title: string | null | undefined, max = 40): string {
  let t = (title ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  const cut = t.replace(TITLE_SUFFIX, '').trim();
  if (cut) t = cut;
  return t.length > max ? `${t.slice(0, Math.max(1, max - 1)).trimEnd()}…` : t;
}

/** "VS Code · main.cpp" (tiêu đề trống → chỉ tên ứng dụng). */
export function activeAppLine(app: { process: string; title?: string | null } | null | undefined, max = 40): string | null {
  if (!app || !app.process) return null;
  const name = friendlyAppName(app.process);
  const t = shortTitle(app.title, max);
  return t && t.toLowerCase() !== name.toLowerCase() ? `${name} · ${t}` : name;
}

/**
 * v1.22: các ứng dụng đang mở của máy – `openApps` (Agent mới: mọi cửa sổ trên màn hình) nếu có, không thì chỉ cửa sổ
 * phía trước (Agent cũ). Máy ngoại tuyến → rỗng.
 */
export function appsOf(c: {
  status?: string;
  activeApp?: { process: string; title?: string | null } | null;
  openApps?: { process: string; title?: string | null }[] | null;
}): { process: string; title?: string | null }[] {
  if (c.status === 'OFFLINE') return [];
  if (c.openApps?.length) return c.openApps.filter((a) => !!a?.process);
  return c.activeApp?.process ? [c.activeApp] : [];
}

/** v1.22: tên thân thiện các ứng dụng đang mở (mỗi tên 1 lần, theo thứ tự), trừ ứng dụng phía trước nếu `skipActive`. */
export function openAppNames(
  c: Parameters<typeof appsOf>[0],
  skipActive = false,
): string[] {
  const skip = skipActive && c.activeApp?.process ? friendlyAppName(c.activeApp.process) : null;
  const out: string[] = [];
  for (const a of appsOf(c)) {
    const n = friendlyAppName(a.process);
    if (n !== skip && !out.includes(n)) out.push(n);
  }
  return out;
}

/**
 * Ô tìm kiếm lưới máy: khớp tên máy, IP, tên ứng dụng (cả tên tiến trình) và tiêu đề cửa sổ.
 * v1.19: không phân biệt dấu tiếng Việt – "coc coc" ra Cốc Cốc, "bai tap" ra cửa sổ "Bài tập.docx".
 */
export function matchesComputerQuery(
  c: {
    computerName: string;
    ipAddress: string;
    status?: string;
    activeApp?: { process: string; title?: string | null } | null;
    openApps?: { process: string; title?: string | null }[] | null;
  },
  query: string,
): boolean {
  const q = fold(query.trim());
  if (!q) return true;
  if (fold(c.computerName).includes(q) || c.ipAddress.includes(q)) return true;
  // v1.22: tìm trong mọi ứng dụng đang mở (không chỉ cửa sổ phía trước)
  const apps = c.openApps?.length ? c.openApps : c.activeApp ? [c.activeApp] : [];
  return apps.some(
    (a) => !!a?.process && (fold(friendlyAppName(a.process)).includes(q) || fold(a.process).includes(q) || fold(a.title ?? '').includes(q)),
  );
}

/** Ngưỡng "đang rảnh" (giây) – thẻ máy hiện "Rảnh N phút", bộ lọc "Đang rảnh". */
export const IDLE_BADGE_SECONDS = 300;

/** Số phút rảnh để hiện huy hiệu (null = không hiện). Máy ngoại tuyến không tính. */
export function idleMinutes(c: { status: string; idleSeconds?: number | null }): number | null {
  if (c.status === 'OFFLINE' || c.idleSeconds == null || c.idleSeconds < IDLE_BADGE_SECONDS) return null;
  return Math.floor(c.idleSeconds / 60);
}
