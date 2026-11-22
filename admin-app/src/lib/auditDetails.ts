// Chuyển chuỗi "details" kỹ thuật của audit_logs (Server ghi dạng "roomId=1, mode=BLACKLIST, n=6")
// thành câu tiếng Việt dễ đọc. Chỉ định dạng ở client → áp dụng được cho cả bản ghi cũ.
// Không nhận ra định dạng → trả nguyên văn (không bao giờ làm mất thông tin).
import { getTerms } from '../store/termsStore';
import { AUDIT_ACTION_LABEL } from './format';
import { fmtScheduleResult } from './schedule';

export type RoomNameOf = (roomId: number) => string | undefined;

const MODE: Record<string, string> = { BLACKLIST: 'chặn danh sách', WHITELIST: 'chỉ cho phép danh sách', OFF: 'tắt' };
const KILL_RESULT: Record<string, string> = {
  OK: 'đã kết thúc',
  NOT_FOUND: 'tiến trình không còn chạy',
  ACCESS_DENIED: 'không đủ quyền',
  PROTECTED_PROCESS: 'tiến trình hệ thống được bảo vệ',
  UNKNOWN: 'không rõ kết quả',
};
const VIA: Record<string, string> = { 'run-now': 'chạy ngay' };
const FAILSAFE_STATE: Record<string, string> = { EXAM: 'đang thi', LOCKED: 'đang khóa', BROADCAST: 'đang xem trình chiếu', UNKNOWN: 'không rõ' };
const FLAG: Record<string, string> = {
  RELOCKED: 'đã khóa lại khi kết nối lại',
  AUTO: 'tự động',
  FORCE: 'buộc dừng phiên của người khác',
  REVOKED: 'do bị thu hồi quyền phòng',
};

/** Tách "a=1, b=x, y, AUTO" theo dấu phẩy chỉ khi phía sau là "khóa=" hoặc cờ viết hoa – giữ nguyên dấu phẩy trong tiêu đề, danh sách [1, 2]. */
export function splitTokens(details: string): string[] {
  return details
    .split(/,\s*(?=[A-Za-z]+=|AUTO\b|FORCE\b|REVOKED\b|OFFLINE\b|RELOCKED\b)/)
    .map((t) => t.trim())
    .filter(Boolean);
}

function room(id: string, roomNameOf?: RoomNameOf): string {
  const n = Number(id);
  const name = Number.isFinite(n) ? roomNameOf?.(n) : undefined;
  return name ?? `phòng #${id}`;
}

function token(t: string, roomNameOf?: RoomNameOf): string {
  if (FLAG[t]) return FLAG[t];
  // "AUTO, sau 15 phút" (v1.7 tự mở khóa): cờ + ghi chú tự do
  const fm = /^(AUTO|FORCE|REVOKED|RELOCKED),\s*(.+)$/s.exec(t);
  if (fm) return `${FLAG[fm[1]]} · ${fm[2]}`;
  const m = /^([A-Za-z]+)=(.*)$/s.exec(t);
  if (!m) return t;
  const [, k, v] = m;
  switch (k) {
    case 'roomId':
      return room(v, roomNameOf);
    case 'mode':
      return MODE[v] ?? v;
    case 'n':
      return `${v} ứng dụng`;
    case 'dispatched':
      return `đã gửi ${v} máy`;
    case 'computers': {
      const n = v.replace(/[[\]\s]/g, '').split(',').filter(Boolean).length;
      return `${n} máy được chọn`;
    }
    case 'source':
      return `nguồn: ${v}`;
    case 'sessionId':
      return `${getTerms().session} #${v}`;
    // v1.8: "class=#3 \"DACS4 – Nhóm 1\"", "class=#3, 2251220001"; "session=#12, 2251220001 Nguyễn Văn An"
    case 'class':
    case 'session': {
      const m = /^#(\d+)\s*(?:"(.*?)")?\s*(?:,\s*(.*))?$/s.exec(v);
      if (!m) return t;
      const head = k === 'class' ? `lớp #${m[1]}` : `${getTerms().session} #${m[1]}`;
      return [head + (m[2] ? ` “${m[2]}”` : ''), m[3]?.trim() || null].filter(Boolean).join(' · ');
    }
    case 'added':
      return `thêm ${v}`;
    case 'updated':
      return `cập nhật ${v}`;
    case 'removed':
      return `xóa ${v}`;
    case 'skipped':
      return `bỏ qua ${v}`;
    case 'title':
      return `“${v}”`;
    case 'examId':
      return `${getTerms().exam} #${v}`;
    case 'seats':
      return `${v} máy đã xếp chỗ`;
    case 'MAC':
      return `MAC ${v}`;
    case 'subnet':
      return `mạng ${v}`;
    case 'pid': {
      // "1234 → NOT_FOUND"
      const k = /^(\d+)\s*→\s*([A-Z_]+)$/.exec(v);
      return k ? `PID ${k[1]} – ${KILL_RESULT[k[2]] ?? k[2]}` : `PID ${v.replace('→', '–')}`;
    }
    case 'threshold':
      return `ngưỡng ${v}`;
    case 'duration':
      return `kéo dài ${v.replace(/s$/, ' giây')}`;
    case 'enabled':
      return v === 'true' ? 'đang bật' : 'đã tắt';
    case 'action':
      return AUDIT_ACTION_LABEL[v] ?? v;
    case 'autoUnlock':
      return `tự mở khóa sau ${v.replace(/m$/, ' phút')}`;
    case 'delay':
      return `đếm ngược ${v.replace(/s$/, ' giây')}`;
    case 'level':
      return v === 'URGENT' ? 'mức khẩn' : v === 'WARNING' ? 'mức nhắc nhở' : 'mức thông báo';
    case 'silence':
      return `mất kết nối ${v.replace(/s$/, ' giây')}`;
    case 'states':
      return `khi ${v.split('+').map((x) => FAILSAFE_STATE[x] ?? x).join(' + ')}`;
    case 'count':
      return Number(v) > 1 ? `${v} lần` : '1 lần';
    case 'at':
      return `lúc ${v.replace(/^\d{4}-\d{2}-\d{2}T(\d{2}:\d{2}:\d{2}).*$/, '$1')}`;
    case 'result':
      return `kết quả: ${fmtScheduleResult(v)}`;
    case 'schedule': {
      // "#5", "#5 (run-now)" hoặc "#5, LOCK_SCREEN, Tên lịch" (CREATE/UPDATE_SCHEDULE)
      const s = /^#(\d+)(?:\s*\(([\w-]+)\))?(?:,\s*([A-Z_]+))?(?:,\s*(.*))?$/s.exec(v);
      if (!s) return `lịch ${v}`;
      return [
        `lịch hẹn giờ #${s[1]}`,
        s[2] ? VIA[s[2]] ?? s[2] : null,
        s[3] ? AUDIT_ACTION_LABEL[s[3]] ?? s[3] : null,
        s[4] ? `“${s[4]}”` : null,
      ]
        .filter(Boolean)
        .join(' · ');
    }
    case 'user':
      return `tài khoản ${v.replace(/\s*rooms=\[(.*)\]$/, (_, r: string) => (r ? ` → phòng ${r.split(',').join(', ')}` : ' → không còn phòng nào'))}`;
    default:
      return t;
  }
}

/** Định dạng "details" của một bản ghi nhật ký. `roomNameOf` (tùy chọn) đổi roomId → tên phòng. */
export function fmtAuditDetails(action: string, details: string | null | undefined, roomNameOf?: RoomNameOf): string | null {
  if (!details) return null;
  const d = details.trim();
  if (!d) return null;
  if (action === 'MOVE_COMPUTER') {
    const m = /^phòng (\d+|null) → (\d+)$/.exec(d);
    if (m) return `${m[1] === 'null' ? 'chưa có phòng' : room(m[1], roomNameOf)} → ${room(m[2], roomNameOf)}`;
  }
  if (action === 'UPDATE_LAYOUT') {
    // "roomId=1, 5x7, seats=28"
    return d
      .split(/,\s*/)
      .map((t) => (/^\d+x\d+$/.test(t) ? `${t.split('x')[0]} hàng × ${t.split('x')[1]} cột` : token(t, roomNameOf)))
      .join(' · ');
  }
  if (action === 'UPDATE_ALERT_RULE') {
    // "CPU: threshold=90%, duration=60s, enabled=true"
    const m = /^([A-Z]+):\s*(.*)$/s.exec(d);
    if (m) return [m[1], ...splitTokens(m[2]).map((t) => token(t, roomNameOf))].join(' · ');
  }
  if (action === 'ACK_ALERT') {
    const m = /^([A-Z]+) #(\d+)$/.exec(d);
    if (m) return `cảnh báo ${m[1]} #${m[2]}`;
  }
  if (action === 'END_EXAM' && d === 'AUTO') return 'tự động khi hết giờ';
  if (action === 'EDIT_ATTENDANCE') {
    // "session=#9, user=sv01, ABSENT -> EXCUSED, note=Xin nghỉ qua mail"
    const st: Record<string, string> = { PRESENT: 'Đúng giờ', LATE: 'Đi trễ', ABSENT: 'Vắng', EXCUSED: 'Vắng có phép', AUTO: 'Tự động' };
    const m = /^session=#(\d+)(?:, user=([^,]*))?, ([A-Z]+) -> ([A-Z]+)(?:, note=(.*))?$/s.exec(d);
    if (m) {
      const parts = [`${getTerms().session} #${m[1]}`];
      if (m[2]) parts.push(`tài khoản ${m[2]}`);
      parts.push(`${st[m[3]] ?? m[3]} → ${st[m[4]] ?? m[4]}`);
      if (m[5]) parts.push(`“${m[5]}”`);
      return parts.join(' · ');
    }
  }
  if (!/[A-Za-z]+=|^(AUTO|FORCE|REVOKED|RELOCKED)\b/.test(d)) return d.replace(/^OFFLINE – /, 'Máy ngoại tuyến – ');
  return splitTokens(d)
    .map((t) => token(t, roomNameOf))
    .join(' · ')
    .replace(/^OFFLINE – /, 'Máy ngoại tuyến – ');
}
