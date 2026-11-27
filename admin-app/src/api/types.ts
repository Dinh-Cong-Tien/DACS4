// Kiểu dữ liệu theo docs/03 (REST & WebSocket v1.1).

export type Role = 'ROLE_ADMIN' | 'ROLE_TEACHER';
export interface User {
  id: number;
  username: string;
  fullName: string;
  role: Role;
}
/** GET /auth/me (v1.5): phòng được phân công; ADMIN → mọi phòng + `allRooms: true`. */
export interface MeResponse extends User {
  roomIds?: number[];
  allRooms?: boolean;
}
export interface LoginResponse {
  accessToken: string;
  tokenType: 'Bearer';
  expiresInSeconds: number;
  user: User;
}

export interface Room {
  id: number;
  roomName: string;
  ipSubnet: string;
  description?: string | null;
  computerCount: number;
  onlineCount: number;
  /** v1.5: tên đăng nhập giáo viên phụ trách – chỉ Server trả cho ADMIN (giáo viên: null / không có). */
  teacherUsernames?: string[] | null;
  /** v1.6 (F2): kích thước sơ đồ phòng (1..20, mặc định 5 × 8). Server cũ: không có. */
  layoutRows?: number;
  layoutCols?: number;
}

export type ComputerStatus = 'ONLINE' | 'OFFLINE' | 'LOCKED' | 'IN_EXAM';
export interface Metrics {
  cpuPercent: number;
  ramPercent: number;
  diskPercent: number;
}
export interface Computer {
  id: number;
  /** Có trong ComputerDto của Server (v1.3 dùng để mở trang chi tiết máy ở phòng khác). */
  roomId?: number;
  computerName: string;
  ipAddress: string;
  macAddress: string;
  status: ComputerStatus;
  /** JSON tự do do Agent gửi lúc handshake (Server lưu nguyên `specs_info`) – mọi trường đều có thể thiếu. */
  specs: { os?: string; cpu?: string; ramGb?: number; diskGb?: number } | null;
  agentVersion?: string | null;
  lastHeartbeat: string | null;
  latestMetrics: Metrics | null;
  /** v1.6 (F2): chỗ ngồi trên sơ đồ phòng (0-based); null = chưa xếp chỗ. */
  seatRow?: number | null;
  seatCol?: number | null;
  /** v1.6 (F4): tài khoản Windows của lần handshake gần nhất. */
  windowsUser?: string | null;
  /** v1.7: khóa có thời hạn – thời điểm Server tự mở khóa (null = không hẹn). */
  autoUnlockAt?: string | null;
  /** v1.7: lệnh khởi động lại / tắt máy đang đếm ngược trên máy. */
  pendingPower?: PendingPower | null;
  /** v1.8.4: ý định khóa đã lưu trên máy chủ – máy ngoại tuyến có cờ này sẽ bị khóa ngay khi bật lên. */
  lockRequested?: boolean | null;
  /** v1.7: chất lượng nhận trình chiếu gần nhất + thời điểm nhận (epoch ms, theo máy giảng viên). */
  broadcastRx?: (BroadcastRx & { at: number }) | null;
}

export interface PendingPower {
  action: 'REBOOT' | 'SHUTDOWN';
  executeAt: string;
}

export type CommandType = 'LOCK_SCREEN' | 'UNLOCK_SCREEN' | 'REBOOT' | 'SHUTDOWN';
export const MESSAGE_MAX = 500;
export const MESSAGE_DURATIONS = [10, 15, 30, 60] as const;
export interface CommandResult {
  success: boolean;
  dispatched: number[];
  skippedOffline: number[];
  skippedInExam: number[];
  /** v1.3: máy đang bật bị bỏ qua khi Wake-on-LAN (lệnh khác: mảng rỗng; Server cũ: không có). */
  skippedOnline?: number[];
  message: string;
  /** v1.7: khóa có thời hạn → thời điểm tự mở khóa. */
  autoUnlockAt?: string | null;
  /** v1.7: REBOOT / SHUTDOWN có đếm ngược → thời điểm máy tắt / khởi động lại. */
  executeAt?: string | null;
  /** v1.7: SEND_MESSAGE → mã tin nhắn để theo dõi "đã xem". */
  messageId?: string | null;
}

/** v1.7: tùy chọn lệnh – đếm ngược trước khi tắt / khởi động lại (giây). durationMinutes (khóa có thời hạn) Admin App không gửi nữa từ v1.8.4. */
export interface CommandOptions {
  durationMinutes?: number;
  delaySeconds?: number;
}
export const POWER_DELAYS = [5, 30, 60, 120, 300] as const;

export interface ProcessInfo {
  pid: number;
  processName: string;
  memoryMb: number;
  /** v1.7: % CPU của cả máy (đo 0,5 s); null/thiếu = Agent cũ hoặc không đo được. */
  cpuPercent?: number | null;
  /** v1.7: tiêu đề cửa sổ chính (null = chạy nền). */
  windowTitle?: string | null;
  /** v1.7: Agent từ chối kết thúc (tiến trình hệ thống / bộ gõ / chính Agent). */
  isProtected?: boolean;
}

export type ExamStatus = 'DRAFT' | 'ACTIVE' | 'ENDING' | 'FINISHED';
export interface ExamQuestion {
  id: number;
  question: string;
  options: string[];
  correctAnswer: string;
}
export interface ExamSummary {
  id: number;
  title: string;
  durationMinutes: number;
  status: ExamStatus;
  startedAt: string | null;
  endedAt: string | null;
  submissionCount: number;
}
export interface ExamDetail extends ExamSummary {
  roomId: number;
  examData: { questions: ExamQuestion[] };
}
export interface Submission {
  computerId: number;
  computerName: string;
  studentCode: string;
  studentName: string;
  correctCount: number;
  totalQuestions: number;
  score: number;
  autoSubmitted: boolean;
  submittedAt: string;
}
export type ViolationType = 'VM_DETECTED' | 'MULTI_MONITOR' | 'FOCUS_LOST' | 'AGENT_DISCONNECTED';
export interface Violation {
  computerId: number;
  computerName: string;
  violationType: ViolationType;
  details: string | null;
  detectedAt: string;
}
export interface ExamResults {
  examId: number;
  title: string;
  status: ExamStatus;
  submissions: Submission[];
  violations: Violation[];
  notSubmitted: { computerId: number; computerName: string }[];
}

// --- Quản trị (docs/03 Mục 7, chỉ ADMIN) ---
export interface AdminUser {
  id: number;
  username: string;
  fullName: string;
  role: Role;
  createdAt: string | null;
  /** v1.5: phòng được phân công (ADMIN: có thể có nhưng không có tác dụng). */
  roomIds?: number[];
}
export interface UserRooms {
  userId: number;
  roomIds: number[];
}
export interface UserInput {
  username?: string;
  fullName?: string;
  password?: string;
  role?: Role;
}
export interface RoomInput {
  roomName: string;
  ipSubnet?: string;
  description?: string;
}

export interface AuditLog {
  id: number;
  username: string;
  action: string;
  /** Có từ v1.3 (AuditController.AuditLogDto) – null khi thao tác không nhắm vào một máy. */
  targetComputerId?: number | null;
  targetComputerName: string | null;
  details: string | null;
  createdAt: string;
}

// --- v1.3: lịch sử chỉ số, cảnh báo tài nguyên, lịch sử lệnh ---
export type MetricRange = '1h' | '6h' | '24h' | '7d';
export interface MetricPoint {
  /** ISO-8601 không múi giờ (giờ Server), đầu bucket. */
  t: string;
  /** Có thể null nếu bucket thiếu chỉ số đó. */
  cpu: number | null;
  ram: number | null;
  disk: number | null;
  cpuMax?: number | null;
  ramMax?: number | null;
}
export interface MetricHistory {
  computerId: number;
  range: MetricRange;
  bucketSeconds: number;
  points: MetricPoint[];
}

export type AlertMetric = 'CPU' | 'RAM' | 'DISK';
export interface ResourceAlert {
  id: number;
  computerId: number;
  computerName: string;
  roomId: number | null;
  metric: AlertMetric;
  thresholdPercent: number;
  peakPercent: number;
  status: 'OPEN' | 'RESOLVED';
  startedAt: string;
  resolvedAt: string | null;
  acknowledgedBy: string | null;
  acknowledgedAt: string | null;
}
export interface ResourceAlertEvent {
  event: 'OPENED' | 'RESOLVED' | 'ACKED';
  alert: ResourceAlert;
}
export interface AlertRule {
  metric: AlertMetric;
  thresholdPercent: number;
  durationSeconds: number;
  enabled: boolean;
}

export interface CommandHistoryEntry extends AuditLog {
  targetComputerId: number | null;
}

export interface ApiError {
  timestamp?: string;
  status: number;
  error: string;
  message: string;
  path?: string;
  ownerUsername?: string;
  roomId?: number;
}

// --- STOMP payloads ---
export interface StatusEvent {
  computerId: number;
  roomId: number;
  computerName: string;
  status: ComputerStatus;
  ipAddress: string;
  timestamp: string;
  /** v1.7: có khi status = LOCKED và khóa có thời hạn. */
  autoUnlockAt?: string | null;
  /** v1.8.4: có khi khóa / mở khóa một máy ngoại tuyến (ý định khóa áp dụng lúc máy bật lên). */
  lockRequested?: boolean;
}
export interface MetricsEvent extends Metrics {
  computerId: number;
  timestamp: string;
  /** v1.7: máy đang được trình chiếu báo chất lượng nhận hình (chỉ có khi đang chiếu tới máy đó). */
  broadcast?: BroadcastRx | null;
}

/** v1.7: chất lượng nhận trình chiếu Multicast của 1 máy (METRICS_REPORT.broadcast). */
export interface BroadcastRx {
  fps: number;
  lossPercent: number;
  lastFrameAgeMs: number | null;
  state: 'OK' | 'DEGRADED' | 'NO_SIGNAL';
}
export interface AlertEvent extends Violation {
  examId: number;
}
export interface SubmissionEvent extends Submission {
  examId: number;
}
export interface BroadcastEvent {
  active: boolean;
  roomId: number;
  ownerUsername: string;
  /** v1.6: chỉ chiếu cho các máy này; null = cả phòng. */
  computerIds?: number[] | null;
  /** v1.6 (F1): nguồn hình – màn hình giáo viên hoặc màn hình 1 máy sinh viên (Student Showcase). */
  source?: BroadcastSource;
  sourceComputerId?: number | null;
  sourceComputerName?: string | null;
  timestamp: string;
}
export type BroadcastSource = 'TEACHER' | 'STUDENT';
export interface BroadcastStartResponse {
  dispatched: number;
  group: string;
  port: number;
  source?: BroadcastSource;
  sourceComputerId?: number | null;
  sourceComputerName?: string | null;
}
export interface ExamStatusEvent {
  examId: number;
  roomId: number;
  status: ExamStatus;
  timestamp: string;
}
/** Ảnh màn hình thu nhỏ của lưới giám sát (docs/03 Mục 2.7, v1.2). */
export interface ThumbnailEvent {
  computerId: number;
  jpegBase64: string;
  timestamp: string;
}
export interface RemoteFrame {
  computerId: number;
  seq: number;
  jpegBase64: string;
}
export type InputEvent =
  | { type: 'mouse'; action: 'move'; x: number; y: number }
  | { type: 'mouse'; action: 'down' | 'up'; btn: number; x: number; y: number }
  | { type: 'mouse'; action: 'wheel'; delta: number; x: number; y: number }
  | { type: 'key'; action: 'down' | 'up'; code: string }
  /** v1.7: gõ cả đoạn văn bản (Unicode, kể cả tiếng Việt) vào cửa sổ đang mở trên máy sinh viên, ≤ 500 ký tự. */
  | { type: 'text'; text: string };

// ---------------- v1.6 ----------------

/** F2: sơ đồ phòng – GET/PUT /rooms/{id}/layout, /topic/rooms/{id}/layout. Hàng/cột 0-based. */
export interface Seat {
  computerId: number;
  row: number;
  col: number;
}
export interface RoomLayout {
  roomId?: number;
  rows: number;
  cols: number;
  seats: Seat[];
}

/** F3: hẹn giờ tự động. */
export type ScheduleAction =
  | 'WAKE_ON_LAN'
  | 'SHUTDOWN'
  | 'LOCK_SCREEN'
  | 'UNLOCK_SCREEN'
  | 'START_EXAM'
  | 'END_EXAM'
  | 'START_SESSION'
  | 'END_SESSION'
  | 'FOCUS_ON'
  | 'FOCUS_OFF';
export interface ScheduleParams {
  /** LOCK_SCREEN */
  message?: string | null;
  /** START_SESSION */
  title?: string | null;
  /** FOCUS_ON */
  mode?: AppPolicyMode;
  processes?: string[];
}
export interface Schedule {
  id: number;
  roomId: number;
  name: string;
  action: ScheduleAction;
  /** 1 = T2 … 7 = CN; null = hẹn 1 lần. */
  daysOfWeek: number[] | null;
  /** "2026-11-20" – hẹn 1 lần; null = hằng tuần. */
  runDate: string | null;
  /** "07:00" (giờ địa phương của Server). */
  runTime: string;
  examId: number | null;
  examTitle?: string | null;
  params: ScheduleParams | null;
  enabled: boolean;
  nextRunAt: string | null;
  lastRunAt: string | null;
  lastResult: string | null;
  createdByUsername?: string | null;
  createdAt?: string | null;
}
export type ScheduleInput = Pick<Schedule, 'roomId' | 'name' | 'action' | 'daysOfWeek' | 'runDate' | 'runTime' | 'examId' | 'params' | 'enabled'>;
/** /topic/schedules: sau mỗi lần chạy / đổi lịch; xóa lịch → `{scheduleId, roomId, deleted: true}`. */
export interface ScheduleRunEvent {
  scheduleId: number;
  roomId: number;
  lastRunAt?: string | null;
  lastResult?: string | null;
  enabled?: boolean;
  nextRunAt?: string | null;
  deleted?: boolean;
}

/** F4: buổi học & điểm danh. */
export interface ClassSession {
  id: number;
  roomId: number;
  roomName?: string | null;
  title: string;
  startedAt: string;
  endedAt: string | null;
  startedByUsername?: string | null;
  endedByUsername?: string | null;
  durationMinutes?: number | null;
  /** Số máy có mặt (gồm cả trễ) / đang online / tổng số máy của phòng. */
  presentCount?: number | null;
  onlineCount?: number | null;
  totalComputers?: number | null;
  /** v1.8: lớp gắn với buổi (null = không gắn lớp). */
  classId?: number | null;
  className?: string | null;
  /** v1.8: mã phòng "K7M-2QX" khi buổi đang mở; null khi đã kết thúc (mã hết hạn). */
  roomCode?: string | null;
  /** v1.8: số người đã vào / đang chờ / trong danh sách lớp (0 nếu không gắn lớp). */
  participantCount?: number | null;
  pendingCount?: number | null;
  rosterCount?: number | null;
}
/** /topic/rooms/{id}/session */
export interface SessionEvent {
  active: boolean;
  roomId?: number;
  session: ClassSession | null;
  presentCount: number;
  onlineCount?: number;
  totalComputers?: number;
}
export type AttendanceStatus = 'PRESENT' | 'LATE' | 'ABSENT' | 'EXCUSED';
export interface AttendanceRow {
  computerId: number;
  computerName: string;
  ipAddress: string | null;
  seat: string | null;
  windowsUser: string | null;
  status: AttendanceStatus;
  firstSeen: string | null;
  lastSeen: string | null;
  onlineMinutes: number;
  online: boolean;
  /** v1.7: trạng thái hệ thống tự tính; khác `status` khi người quản lý đã sửa tay. */
  autoStatus?: AttendanceStatus;
  overridden?: boolean;
  note?: string | null;
  overriddenBy?: string | null;
  overriddenAt?: string | null;
}
/** v1.7 – PUT /sessions/{id}/attendance. status 'AUTO' = bỏ sửa tay. */
export interface AttendanceEdit {
  computerId: number;
  windowsUser: string | null;
  status: AttendanceStatus | 'AUTO';
  note?: string | null;
}
export interface SessionReport {
  session: ClassSession;
  summary: {
    totalComputers: number;
    present: number;
    absent: number;
    late: number;
    alerts: number;
    violations: number;
    appBlocks: number;
    commands: number;
    /** v1.7: số máy vắng có phép (Server cũ không gửi). */
    excused?: number;
  };
  attendance: AttendanceRow[];
  alerts: { time: string; computerName: string; metric: string; value: number | null; status: string }[];
  violations: { time: string; computerName: string; examTitle: string | null; type: string; detail: string | null }[];
  appBlocks: { time: string; computerName: string; processName: string; windowTitle: string | null; action: string }[];
  commands: { time: string; username: string | null; action: string; target: string | null; details: string | null }[];
  /** v1.8: điểm danh theo danh sách lớp – null khi buổi không gắn lớp và không có ai vào buổi (Server cũ: không có). */
  roster?: RosterReport | null;
}

// ---------------- v1.8: danh sách lớp, mã phòng, phòng chờ (docs/03 Mục 14) ----------------

/** ClassDto – lớp do giáo viên tạo (ADMIN thấy mọi lớp). */
export interface ClassGroup {
  id: number;
  name: string;
  /** "ABCD-EFGH" – đưa cho người dùng để kích hoạt lần đầu. */
  activationCode: string;
  ownerUsername?: string | null;
  studentCount: number;
  activatedCount: number;
  createdAt?: string | null;
}
/** StudentDto – không bao giờ có PIN / hash. */
export interface Student {
  id: number;
  studentCode: string;
  fullName: string;
  activated: boolean;
  activatedAt: string | null;
}
export interface StudentInput {
  studentCode: string;
  fullName: string;
}
export interface StudentImportResult {
  added: number;
  updated: number;
  removed: number;
  skipped: { row: number; studentCode: string | null; reason: string }[];
}
export type ParticipantStatus = 'PENDING' | 'ADMITTED' | 'REJECTED';
/** ParticipantDto – người vào buổi (kể cả đang chờ / bị từ chối). */
export interface Participant {
  id: number;
  studentCode: string;
  fullName: string;
  status: ParticipantStatus;
  /** Có trong danh sách lớp của buổi. */
  inRoster: boolean;
  /** Đã xác thực bằng PIN (false = vào bằng mã phòng). */
  verified: boolean;
  computerId: number | null;
  computerName: string | null;
  joinedAt: string | null;
  admittedAt: string | null;
  decidedBy: string | null;
  leftAt: string | null;
}
/** /topic/rooms/{roomId}/participants – đủ cả danh sách; kết thúc buổi → participants: []. */
export interface ParticipantsEvent {
  sessionId: number | null;
  participants: Participant[];
}
export type RosterStatus = 'PRESENT' | 'LATE' | 'ABSENT' | 'PENDING' | 'REJECTED';
export interface RosterRow {
  studentCode: string;
  fullName: string;
  inRoster: boolean;
  verified: boolean;
  status: RosterStatus;
  computerName: string | null;
  joinedAt: string | null;
  admittedAt: string | null;
  leftAt: string | null;
}
export interface RosterReport {
  summary: { total: number; present: number; late: number; absent: number; guests: number; pending: number; rejected: number };
  rows: RosterRow[];
}

/** F5: chế độ tập trung. */
export type AppPolicyMode = 'OFF' | 'BLACKLIST' | 'WHITELIST';
export interface AppPolicy {
  roomId?: number;
  mode: AppPolicyMode;
  processes: string[];
  message: string | null;
  updatedByUsername?: string | null;
  updatedAt?: string | null;
}
export interface AppBlockEvent {
  id: number;
  computerId: number;
  computerName: string;
  roomId: number | null;
  processName: string;
  windowTitle: string | null;
  action: 'KILLED' | 'FAILED';
  error: string | null;
  createdAt: string;
}
