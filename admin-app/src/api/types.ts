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
  /** FT-01: còn dùng mật khẩu mẫu hoặc vừa được quản trị viên đặt lại. */
  mustChangePassword?: boolean;
}
export interface LoginResponse {
  accessToken: string;
  tokenType: 'Bearer';
  expiresInSeconds: number;
  user: User;
  /** FT-01: phải đổi mật khẩu trước khi dùng app. */
  mustChangePassword?: boolean;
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
  /** v1.12 (docs/03 Mục 17.1): ứng dụng đang ở phía trước (null khi offline / Agent cũ; Server cũ: không có). */
  activeApp?: ActiveApp | null;
  /** v1.22: mọi cửa sổ ứng dụng đang mở trên màn hình (phía trước đầu tiên; null / thiếu = Agent hoặc Server cũ). */
  openApps?: ActiveApp[] | null;
  /** v1.12: số giây không thao tác bàn phím / chuột (null khi offline / Agent cũ). */
  idleSeconds?: number | null;
}

/** v1.12: cửa sổ đang ở phía trước của máy trạm. */
export interface ActiveApp {
  process: string;
  title: string | null;
}

/** v1.19: thêm LOGOFF (đăng xuất phiên Windows). */
export type PowerAction = 'REBOOT' | 'SHUTDOWN' | 'LOGOFF';
export interface PendingPower {
  action: PowerAction;
  executeAt: string;
}

export type CommandType = 'LOCK_SCREEN' | 'UNLOCK_SCREEN' | 'REBOOT' | 'SHUTDOWN' | 'LOGOFF';

/** v1.19 – docs/03 Mục 22: chạy chương trình / mở trang web, gửi file. */
export type LaunchKind = 'URL' | 'PROGRAM';
export interface LaunchResult {
  id: string;
  dispatched: number[];
  skippedOffline: number[];
  skippedInExam: number[];
}
export interface FileSendResult {
  transferId: string;
  fileName: string;
  sizeBytes: number;
  dispatched: number[];
  skippedOffline: number[];
  skippedInExam: number[];
}
/** Giới hạn của Server (docs/03 Mục 22.2). */
export const SEND_FILE_MAX_BYTES = 50 * 1024 * 1024;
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
/** v1.9: loại câu hỏi (docs/02 Mục 4). Thiếu = SINGLE. */
export type QuestionType = 'SINGLE' | 'MULTIPLE' | 'TRUE_FALSE' | 'SHORT';
export interface ExamQuestion {
  id: number;
  question: string;
  /** v1.9: thiếu = SINGLE. */
  type?: QuestionType;
  /** SINGLE/MULTIPLE: 2–6 phương án. TRUE_FALSE: Server tự đặt ["A. Đúng","B. Sai"]. SHORT: không có. */
  options?: string[];
  /** SINGLE/TRUE_FALSE: 1 chữ cái; MULTIPLE: chuỗi chữ cái ("AC"); SHORT: mảng cách viết được chấp nhận. */
  correctAnswer: string | string[];
  /** v1.9: trọng số 0.25–100, thiếu = 1. */
  points?: number;
  /** v1.9: data:image/png|jpeg;base64,… (≤ 512 KB sau giải mã). */
  image?: string;
  /** v1.17: chỉ để thống kê / hiển thị – không bao giờ gửi xuống máy. */
  bankId?: number | null;
  topic?: string | null;
  difficulty?: Difficulty | null;
}
/** v1.17: một phần của đề (mỗi máy nhận đúng `pick` câu từ mỗi phần). */
export interface ExamSection {
  name: string;
  pick: number;
  points?: number | null;
  questionIds: number[];
}
/** v1.9: exam_data – `pickCount` = ngân hàng câu hỏi (mỗi máy nhận ngẫu nhiên pickCount câu). v1.17: sections / variants / source. */
export interface ExamData {
  questions: ExamQuestion[];
  pickCount?: number;
  sections?: ExamSection[];
  variants?: { count: number; assignment: 'SEAT' };
  source?: { type: 'BANK' | string; matrix?: MatrixRow[] };
}

// ---------------- v1.17: ngân hàng câu hỏi + ma trận đề + mã đề (docs/03 Mục 21) ----------------
export type Difficulty = 'EASY' | 'MEDIUM' | 'HARD';
export type BankScope = 'mine' | 'shared' | 'all';
/** Nội dung 1 câu định dạng v1.9 KHÔNG có "id". */
export interface BankContent {
  type: QuestionType;
  question: string;
  options?: string[];
  correctAnswer: string | string[];
  points?: number;
  image?: string;
}
export interface BankQuestion {
  id: number;
  ownerId: number | null;
  ownerUsername: string | null;
  mine: boolean;
  topic: string;
  difficulty: Difficulty;
  type: QuestionType;
  shared: boolean;
  content: BankContent;
  timesUsed: number;
  attempts: number;
  /** 0..1 hoặc null (chưa có lượt làm). */
  correctRate: number | null;
  actualDifficulty: Difficulty | null;
  mismatch: boolean;
  createdAt: string | null;
  updatedAt: string | null;
}
export interface BankPage {
  items: BankQuestion[];
  total: number;
  page: number;
  size: number;
}
export interface BankQuery {
  scope?: BankScope;
  topic?: string;
  difficulty?: Difficulty;
  type?: QuestionType;
  q?: string;
  mismatch?: boolean;
  page?: number;
  size?: number;
}
export interface BankTopic {
  topic: string;
  total: number;
  mine: number;
  easy: number;
  medium: number;
  hard: number;
}
export interface BankInput {
  topic: string;
  difficulty: Difficulty;
  shared: boolean;
  content: BankContent;
}
export type BankBulkAction = 'SHARE' | 'UNSHARE' | 'DELETE' | 'SET_TOPIC' | 'SET_DIFFICULTY';
export interface BankImportBody {
  defaultTopic?: string;
  defaultDifficulty?: Difficulty;
  shared: boolean;
  items: { topic?: string; difficulty?: Difficulty; content: BankContent }[];
}
export interface BankImportResult {
  created: number;
  duplicates: { index: number; existingId: number }[];
  errors: { index: number; message: string }[];
}
/** Một dòng ma trận đề: difficulty null = mọi độ khó; points thiếu = giữ điểm từng câu. */
export interface MatrixRow {
  topic: string;
  difficulty: Difficulty | null;
  count: number;
  points?: number | null;
}
export interface MatrixCheck {
  rows: { index: number; available: number; ok: boolean; message: string | null }[];
  totalQuestions: number;
  totalPoints: number;
  ok: boolean;
}
export type ExamMode = 'LEGACY' | 'PER_MACHINE' | 'VARIANTS';
export interface FromBankBody {
  roomId: number;
  title: string;
  durationMinutes: number;
  matrix: MatrixRow[];
  mode: 'PER_MACHINE' | 'VARIANTS';
  variantCount?: number;
}
export interface VariantAssignment {
  computerId: number;
  computerName: string;
  variantCode: number;
  seatRow: number | null;
  seatCol: number | null;
  planned?: boolean;
}
export interface ExamVariants {
  mode: ExamMode;
  count: number;
  sections: { name: string; pick: number; poolSize: number }[];
  assignments: VariantAssignment[];
  layout: { rows: number; cols: number } | null;
  /** true = chưa bắt đầu – phân bổ dự kiến theo sơ đồ hiện tại. */
  planned?: boolean;
}
export interface PreviewQuestion {
  displayIndex: number;
  id: number;
  type: QuestionType;
  question: string;
  options?: string[] | null;
  correctAnswer: string | string[];
  points: number;
  topic?: string | null;
  difficulty?: Difficulty | null;
  image?: string | null;
}
export interface ExamPreview {
  variantCode: number | null;
  questions: PreviewQuestion[];
}
export interface ExamSummary {
  id: number;
  /** Có trong ExamSummary của Server (dùng khi gộp nhiều phòng – "Giám sát đào tạo"). */
  roomId?: number;
  title: string;
  durationMinutes: number;
  status: ExamStatus;
  startedAt: string | null;
  endedAt: string | null;
  submissionCount: number;
  createdAt?: string | null;
  /** v1.18: tên đăng nhập người tạo (Server cũ / tài khoản đã xóa: null → hiện giảng viên phụ trách phòng). */
  createdByUsername?: string | null;
  /** v1.17: cách phát đề + số mã đề (Server cũ: không có). */
  mode?: ExamMode;
  variantCount?: number | null;
}
export interface ExamDetail extends ExamSummary {
  roomId: number;
  examData: ExamData;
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
  // v1.15 – chống gian lận (docs/03 4.6). Server cũ không gửi → undefined.
  riskScore?: number;
  riskLevel?: RiskLevel;
  verdict?: IntegrityVerdict | null;
  voidScore?: boolean;
  finalScore?: number | null;
  /** v1.17: mã đề (null nếu không phải chế độ MÃ ĐỀ). */
  variantCode?: number | null;
}
export type ViolationType = 'VM_DETECTED' | 'MULTI_MONITOR' | 'FOCUS_LOST' | 'AGENT_DISCONNECTED' | 'TOOL_BLOCKED' | 'USB_DEVICE';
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

// --- v1.9: phân tích sau thi (docs/03 Mục 4.7) ---
export interface ExamAnalyticsQuestion {
  id: number;
  type: QuestionType;
  question: string;
  points: number;
  /** Số bài nộp CÓ câu này (ngân hàng câu hỏi: mỗi máy một tập). */
  attempts: number;
  correct: number;
  blank: number;
  /** 0..1 */
  correctRate: number;
  correctAnswer: string | string[];
  /** Câu chọn: số lần mỗi chữ cái GỐC được chọn. */
  distribution: Record<string, number>;
  /** Câu SHORT: ≤ 5 câu trả lời SAI phổ biến nhất. */
  topAnswers: { text: string; count: number }[];
  /** v1.17 (null nếu câu không từ ngân hàng). */
  topic?: string | null;
  difficulty?: Difficulty | null;
  bankId?: number | null;
}
export interface ExamAnalyticsAnswer {
  value: string | null;
  correct: boolean;
}
export interface ExamAnalyticsRow {
  computerName: string;
  studentCode: string;
  studentName: string;
  score: number;
  durationSeconds: number | null;
  /** Khóa = id câu (chuỗi). Thiếu khóa = máy không nhận câu đó (ngân hàng câu hỏi). */
  answers: Record<string, ExamAnalyticsAnswer>;
}
export interface ExamAnalytics {
  examId: number;
  submissions: number;
  maxPoints: number;
  avgScore: number;
  medianScore: number;
  minScore: number;
  maxScore: number;
  avgDurationSeconds: number;
  /** 10 khoảng điểm [0,1) … [9,10]. */
  histogram: { from: number; to: number; count: number }[];
  /** Sắp theo correctRate tăng dần (câu khó nhất trước). */
  questions: ExamAnalyticsQuestion[];
  rows: ExamAnalyticsRow[];
  /** v1.17: so sánh giữa các mã đề (rỗng nếu không MÃ ĐỀ). */
  byVariant?: { variantCode: number; submissions: number; avgScore: number; minScore: number; maxScore: number }[];
  /** v1.17: tỉ lệ đúng theo chủ đề. */
  byTopic?: { topic: string; attempts: number; correctRate: number }[];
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
  /** v1.21: lần đăng nhập gần nhất (null = chưa đăng nhập lần nào; undefined = Server cũ). */
  lastLoginAt?: string | null;
  /** v1.21: còn dùng mật khẩu mặc định / do quản trị viên cấp → sẽ bị buộc đổi ở lần đăng nhập tới. */
  mustChangePassword?: boolean;
  /** v1.21: đang mở app hay không (undefined = Server cũ chưa hỗ trợ). */
  presence?: UserPresence | null;
}
/** v1.21: payload của /users[].presence và /topic/presence (chỉ ADMIN). */
export interface UserPresence {
  userId: number;
  online: boolean;
  desktopSessions: number;
  mobileSessions: number;
  /** Kết nối sớm nhất còn mở. */
  onlineSince: string | null;
  /** Lúc kết nối cuối đóng (null = chưa thấy kể từ khi Server khởi động). */
  lastSeenAt: string | null;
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
  /** v1.12 (docs/03 Mục 17.1): Server cũ không gửi → giữ giá trị trước. */
  activeApp?: ActiveApp | null;
  idleSeconds?: number | null;
  /** v1.22: thiếu = Agent / Server cũ → giữ giá trị trước. */
  openApps?: ActiveApp[] | null;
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
  // v1.15 (tùy chọn – Server cũ không gửi)
  violationId?: number | null;
  eventId?: string | null;
  /** INFO = chỉ ghi nhận (không tính điểm, không hú còi). Thiếu = WARN. */
  severity?: ViolationSeverity;
  /** Điểm / mức rủi ro MỚI của máy đó sau vi phạm này. */
  riskScore?: number;
  riskLevel?: RiskLevel;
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
  /** v1.11 (docs/03 Mục 16.5): tin nhắn 2 chiều & giơ tay trong buổi (Server cũ: không có). */
  communication?: SessionCommunication | null;
  /** v1.13 (docs/03 Mục 18.5): 5 ứng dụng dùng nhiều nhất của buổi (Server cũ: không có). */
  topApps?: AppUsageApp[] | null;
}

// ---------------- v1.13: chuyên cần lớp, thống kê, thời gian dùng ứng dụng, ngoại lệ (docs/03 Mục 18) ----------------

/** Trạng thái 1 người ở 1 buổi có lớp (EXCUSED = vắng có phép – chỉ có khi sửa tay). */
export type ClassAttendanceStatus = 'PRESENT' | 'LATE' | 'ABSENT' | 'EXCUSED';
export interface ClassAttendanceCell {
  status: ClassAttendanceStatus;
  overridden: boolean;
  note: string | null;
}
export interface ClassAttendanceSession {
  id: number;
  title: string;
  startedAt: string;
  endedAt: string | null;
}
export interface ClassAttendanceStudent {
  studentCode: string;
  fullName: string;
  /** key = sessionId (chuỗi). Thiếu ô = chưa có dữ liệu (coi như vắng). */
  cells: Record<string, ClassAttendanceCell>;
  present: number;
  late: number;
  absent: number;
  excused: number;
  /** 0..1; null khi chưa có buổi tính được. */
  rate: number | null;
  atRisk: boolean;
}
/** 18.1 – sessions cũ → mới. */
export interface ClassAttendance {
  classId: number;
  className: string;
  sessions: ClassAttendanceSession[];
  students: ClassAttendanceStudent[];
  summary: { sessions: number; students: number; avgRate: number | null; atRisk: number };
}
/** 18.2 – body; status null = xóa ghi đè (trở lại tự động). */
export interface RosterAttendanceEdit {
  studentCode: string;
  status: ClassAttendanceStatus | null;
  note?: string | null;
}
export interface RosterAttendanceCellResult {
  studentCode: string;
  sessionId: number;
  status: ClassAttendanceStatus;
  overridden: boolean;
  note: string | null;
}
/** 18.3 */
export interface StudentProfile {
  studentCode: string;
  fullName: string;
  activated: boolean;
  stats: {
    sessions: number;
    present: number;
    late: number;
    absent: number;
    excused: number;
    rate: number | null;
    atRisk: boolean;
    avgScore: number | null;
    workspacesSubmitted: number;
    workspacesTotal: number;
  };
  attendance: {
    sessionId: number;
    title: string;
    startedAt: string;
    status: ClassAttendanceStatus;
    overridden: boolean;
    note: string | null;
    computerName: string | null;
    joinedAt: string | null;
    leftAt: string | null;
  }[];
  exams: { examId: number; title: string; startedAt: string | null; score: number | null; correctCount: number | null; totalQuestions: number | null; submitted: boolean }[];
  workspaces: { workspaceId: number; title: string; startedAt: string | null; submitted: boolean; submittedAt: string | null; lateSeconds: number | null }[];
}
/** 18.4 – 1 buổi trong biểu đồ (cũ → mới). */
export interface ClassStatsSession {
  id: number;
  title: string;
  startedAt: string;
  rosterTotal: number;
  present: number;
  late: number;
  absent: number;
  excused: number;
  rate: number | null;
  exams: { examId: number; title: string; submissions: number; avgScore: number | null }[];
  violations: number;
  appBlocks: number;
  handRaises: number;
  studentMessages: number;
  usbWarnings?: number;
}
export interface ClassStats {
  sessions: ClassStatsSession[];
}
/** 18.5 – policy theo chính sách HIỆN TẠI của phòng. */
export type AppUsagePolicy = 'BLOCKED' | 'ALLOWED' | 'NONE';
export interface AppUsageApp {
  process: string;
  seconds: number;
  computers?: number;
  policy?: AppUsagePolicy;
}
export interface AppUsage {
  sessionId: number;
  totalSeconds: number;
  apps: AppUsageApp[];
  computers: { computerId: number; computerName: string; totalSeconds: number; apps: { process: string; seconds: number }[] }[];
}
/** 18.6 – ngoại lệ kiểm soát ứng dụng theo máy (`exempt` = extraProcesses rỗng = miễn hoàn toàn). */
export interface AppPolicyException {
  computerId: number;
  computerName?: string | null;
  extraProcesses: string[];
  note: string | null;
  exempt?: boolean;
}

export interface SessionCommunication {
  /** Đếm theo message_id (1 tin gửi 30 máy = 1). */
  teacherMessages: number;
  studentMessages: number;
  handRaises: number;
  /** null khi chưa có lần giơ tay nào được hạ. */
  avgHandWaitSeconds: number | null;
}

// ---------------- v1.11: tin nhắn 2 chiều & giơ tay (docs/03 Mục 16) ----------------

export type MessageDirection = 'TEACHER' | 'STUDENT';
export type MessageLevel = 'INFO' | 'WARNING' | 'URGENT';

/** 16.1 – 1 dòng / máy nhận (tin TEACHER gửi N máy = N dòng cùng `messageId`). */
export interface RoomMessage {
  id: number;
  roomId: number;
  computerId: number;
  computerName: string;
  sessionId: number | null;
  direction: MessageDirection;
  /** "m-…" của lệnh SEND_MESSAGE (tin TEACHER); null với tin STUDENT. */
  messageId: string | null;
  /** Tin STUDENT trả lời tin TEACHER nào (messageId). */
  replyTo: string | null;
  /** Tên giảng viên gửi (tin TEACHER). */
  senderName: string | null;
  studentCode: string | null;
  studentName: string | null;
  level: MessageLevel | null;
  body: string;
  /** TEACHER: lúc máy bấm "Đã hiểu"; STUDENT: lúc giảng viên đánh dấu đã đọc. */
  readAt: string | null;
  createdAt: string;
  /** v1.22: hội thoại với giảng viên (TEACHER) hay quản trị viên (ADMIN). Server chỉ trả hội thoại của người đang đăng nhập. */
  audience?: 'TEACHER' | 'ADMIN';
}

export type RoomMessageEvent =
  | { event: 'NEW'; message: RoomMessage }
  | { event: 'READ'; computerId: number; ids: number[] };

/** 16.4 – hàng chờ giơ tay. `position` 1 = giơ tay sớm nhất. */
export interface RaisedHand {
  computerId: number;
  computerName: string;
  studentCode: string | null;
  studentName: string | null;
  note: string | null;
  raisedAt: string;
  position: number;
}

export type HandEvent =
  | { event: 'RAISED'; hand: RaisedHand }
  | { event: 'LOWERED'; computerId: number; reason?: string | null };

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
  /** v1.13 (18.6): ngoại lệ theo máy – undefined = Server cũ chưa hỗ trợ. */
  exceptions?: AppPolicyException[];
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

// ---------------- v1.10: Bài tập thực hành – phát & thu bài (docs/03 Mục 15) ----------------
export type WorkspaceStatus = 'DRAFT' | 'RUNNING' | 'COLLECTING' | 'CLOSED';
/** Trạng thái từng máy (bảng workspace_submissions); null = chưa phát tới máy (máy ngoại tuyến lúc phát). */
export type WorkspaceRowState = 'SENT' | 'READY' | 'DOWNLOAD_FAILED' | 'SUBMITTED' | 'SUBMIT_FAILED';
export interface WorkspaceCounts {
  total: number;
  ready: number;
  submitted: number;
  failed: number;
}
/** 15.2 – một dòng danh sách. */
export interface WorkspaceSummary {
  id: number;
  roomId: number;
  title: string;
  folderName: string;
  durationMinutes: number;
  status: WorkspaceStatus;
  fileName: string | null;
  fileSize: number | null;
  fileCount: number | null;
  createdAt: string;
  startedAt: string | null;
  deadlineAt: string | null;
  collectRequestedAt: string | null;
  closedAt: string | null;
  /** Id tài khoản tạo bài (docs/03 Mục 15.2 – số, không phải tên đăng nhập). */
  createdBy: number | null;
  /** v1.18: tên đăng nhập người tạo (Server cũ / tài khoản đã xóa: không có / null). */
  createdByUsername?: string | null;
  counts: WorkspaceCounts;
  /** v1.16 – bài tập có cấu hình chấm tự động (Server cũ: không có). */
  gradingEnabled?: boolean;
}
/** 15.3 – một máy trong bảng chi tiết. */
export interface WorkspaceRow {
  computerId: number;
  computerName: string;
  online: boolean;
  state: WorkspaceRowState | null;
  detail: string | null;
  studentCode: string | null;
  studentName: string | null;
  downloadedAt: string | null;
  submittedAt: string | null;
  lateSeconds: number | null;
  fileSize: number | null;
  fileCount: number | null;
  fileName: string | null;
  /** v1.16 – điểm máy chấm của bài nộp (null = chưa chấm / không chấm; Server cũ: không có). */
  grade?: WorkspaceRowGrade | null;
}
/** 15.3 – chi tiết = danh sách + giờ Server + từng máy. */
export interface WorkspaceDetail extends WorkspaceSummary {
  serverNow: string;
  rows: WorkspaceRow[];
}
/** 15.4 start / collect. */
export interface WorkspaceDispatch {
  dispatched: number;
  skippedOffline: number[];
}
/** STOMP `/topic/workspaces/{id}/progress` – `row` = null khi bài tập đổi trạng thái / gia hạn. */
export interface WorkspaceProgressEvent {
  workspaceId: number;
  status: WorkspaceStatus;
  deadlineAt: string | null;
  row: WorkspaceRow | null;
}

// ---------------- v1.16: chấm tự động Java + phân tích độ giống (docs/03 Mục 20) ----------------
export type GradingCompareMode = 'LINES' | 'TOKENS' | 'EXACT';
export interface GradingTest {
  name: string;
  input: string;
  expected: string;
  points: number;
  /** Chỉ là nhãn hiển thị (giảng viên vẫn thấy hết). */
  hidden: boolean;
}
export interface GradingConfig {
  language: 'JAVA';
  /** null = tự tìm lớp có main. */
  mainClass: string | null;
  maxScore: number;
  timeLimitMs: number;
  compareMode: GradingCompareMode;
  tests: GradingTest[];
}
/** 20.1 / 20.2 */
export interface GradingInfo {
  config: GradingConfig | null;
  javaAvailable: boolean;
  javaVersion: string | null;
}
export type GradeStatus = 'QUEUED' | 'RUNNING' | 'DONE' | 'COMPILE_ERROR' | 'NO_SOURCE' | 'ERROR';
export type TestRunStatus = 'PASSED' | 'WRONG_ANSWER' | 'TIME_LIMIT' | 'RUNTIME_ERROR' | 'OUTPUT_LIMIT' | 'OK';
/** 15.3 rows[].grade */
export interface WorkspaceRowGrade {
  status: GradeStatus | null;
  score: number | null;
  finalScore: number | null;
  maxScore: number | null;
  passed: number | null;
  total: number | null;
}
/** 20.4 – một bài nộp. `finalScore = overrideScore ?? score`. */
export interface GradeRow {
  computerId: number;
  computerName: string;
  studentCode: string | null;
  studentName: string | null;
  /** null = chưa chấm (chưa cấu hình / chưa xếp hàng). */
  status: GradeStatus | null;
  score: number | null;
  finalScore: number | null;
  maxScore: number | null;
  passed: number | null;
  total: number | null;
  gradedAt: string | null;
  overrideScore: number | null;
  overrideNote: string | null;
  overrideBy: string | number | null;
  submittedAt: string | null;
}
export interface GradeSummary {
  graded: number;
  queued: number;
  compileErrors: number;
  avgScore: number | null;
  fullScore: number;
}
export interface WorkspaceGrades {
  maxScore: number | null;
  summary: GradeSummary;
  rows: GradeRow[];
}
export interface GradeTestResult {
  name: string;
  status: TestRunStatus | string;
  points: number | null;
  earned: number | null;
  timeMs: number | null;
  input?: string | null;
  expected?: string | null;
  actual: string | null;
  stderr: string | null;
  hidden?: boolean;
}
/** 20.5 */
export interface GradeDetail extends GradeRow {
  compileOutput: string | null;
  mainClass: string | null;
  results: GradeTestResult[] | null;
}
/** 20.3 */
export interface SolutionFile {
  path: string;
  content: string;
}
export interface RunSolutionBody {
  files?: SolutionFile[];
  code?: string;
  config?: GradingConfig;
}
export interface RunSolutionOutput {
  name: string;
  status: TestRunStatus | string;
  actual: string | null;
  timeMs: number | null;
  stderr: string | null;
}
export interface RunSolutionResult {
  compileOk: boolean;
  compileOutput: string | null;
  mainClass: string | null;
  outputs: RunSolutionOutput[];
}
/** STOMP `/topic/workspaces/{id}/grading`: đổi trạng thái chấm 1 bài, hoặc `type: "SIMILARITY_DONE"`. */
export interface GradingEvent {
  workspaceId: number;
  type?: 'SIMILARITY_DONE' | string;
  computerId?: number;
  status?: GradeStatus;
  score?: number | null;
  passed?: number | null;
  total?: number | null;
}
export type SimilarityLevel = 'NONE' | 'LOW' | 'REVIEW' | 'HIGH';
export type SimilarityReviewStatus = 'PENDING' | 'NOT_COPIED' | 'SUSPECTED';
export type SimilarityStatus = 'NONE' | 'RUNNING' | 'DONE' | 'ERROR';
export interface SimilarityPerson {
  computerId: number;
  computerName: string;
  studentCode: string | null;
  studentName: string | null;
}
export interface SimilarityReason {
  code: 'STRUCTURE' | 'COMMENT' | 'IDENT' | 'LITERAL' | 'VERBATIM' | 'COMMON' | string;
  text: string;
}
export interface SimilarityPair {
  a: SimilarityPerson;
  b: SimilarityPerson;
  structural: number;
  verbatim: number;
  level: SimilarityLevel;
  reasons: SimilarityReason[];
  reviewStatus: SimilarityReviewStatus;
  reviewNote: string | null;
  reviewedBy: string | number | null;
  reviewedAt: string | null;
}
export interface SimilaritySkipped {
  computerId: number;
  computerName: string;
  reason: string;
}
/** 20.9 */
export interface WorkspaceSimilarity {
  status: SimilarityStatus;
  computedAt: string | null;
  compared: number;
  baseline: { median: number; p90: number } | null;
  pairs: SimilarityPair[];
  skipped: SimilaritySkipped[];
  /** Thông báo khi status = ERROR (nếu Server gửi). */
  message?: string | null;
}
export interface SimilarityMatch {
  fileA: string;
  linesA: [number, number];
  fileB: string;
  linesB: [number, number];
}
/** 20.10 */
export interface SimilarityPairDetail extends SimilarityPair {
  filesA: SolutionFile[];
  filesB: SolutionFile[];
  matches: SimilarityMatch[];
}

// ---- v1.12: giám sát chuyên sâu (docs/03 Mục 17) ----
export type ActivitySeverity = 'INFO' | 'WARN' | 'CRIT';
export type ActivityType =
  | 'ONLINE'
  | 'OFFLINE'
  | 'IDLE_START'
  | 'IDLE_END'
  | 'USB_IN'
  | 'USB_OUT'
  | 'LOCK'
  | 'UNLOCK'
  | 'REMOTE_START'
  | 'REMOTE_STOP'
  | 'EXAM_START'
  | 'EXAM_SUBMIT'
  | 'VIOLATION'
  | 'APP_BLOCKED'
  | 'HAND_RAISE'
  | 'MESSAGE';
export interface TimelineEvent {
  type: ActivityType;
  severity: ActivitySeverity;
  detail: string | null;
  at: string;
}
export interface AppUsageSegment {
  process: string;
  title: string | null;
  startedAt: string;
  endedAt: string;
  seconds: number;
}
/** GET /computers/{id}/timeline (17.2). */
export interface ComputerTimeline {
  computerId: number;
  computerName: string;
  from: string;
  to: string;
  events: TimelineEvent[];
  apps: AppUsageSegment[];
  summary: {
    onlineSeconds: number;
    idleSeconds: number;
    topApps: { process: string; seconds: number }[];
    usbCount: number;
    violations: number;
  };
}
export type UsbDeviceClass = 'HID' | 'STORAGE' | 'PHONE' | 'NETWORK' | 'AUDIO' | 'CAMERA' | 'BLUETOOTH' | 'OTHER';
/** GET /rooms/{roomId}/usb-events (17.3). */
export interface UsbEventRow {
  computerId: number;
  computerName: string;
  action: 'INSERT' | 'REMOVE';
  deviceClass: UsbDeviceClass | string;
  name: string | null;
  severity: ActivitySeverity;
  at: string;
}
/** /topic/remote/{id}/info (17.4). */
export interface RemoteMonitor {
  index: number;
  name?: string | null;
  width: number;
  height: number;
  primary?: boolean;
}
/** v1.18 – chế độ chất lượng Điều khiển từ xa (docs/03 Mục 17.4). */
export type RemoteQualityMode = 'AUTO' | 'HIGH' | 'BALANCED' | 'LOW';
/** v1.18 – mức Agent đang áp dụng (REMOTE_INFO.quality – Agent cũ: không có). */
export interface RemoteAgentQuality {
  mode: RemoteQualityMode;
  level: number;
  serverLevel: number | null;
  localLevel: number | null;
  width: number | null;
  height: number | null;
  maxFps: number | null;
}
/** v1.18 – sự kiện QUALITY ≈ 2 s / lần khi có hình (đã kiểm bằng lib/remoteQuality.parseQualityEvent). */
export interface RemoteQualityEvent {
  type: 'QUALITY';
  computerId: number;
  mode: RemoteQualityMode;
  /** Mức Server yêu cầu (0 nét nhất … 4 mạng rất yếu). */
  level: number;
  /** Mức Agent đang áp dụng; Agent cũ → null. */
  agentLevel: number | null;
  width: number | null;
  height: number | null;
  /** Độ trễ khứ hồi Server → Admin → ack (ms); Admin cũ / chưa có mẫu → null. */
  rttMs: number | null;
  queueMs: number | null;
  deliveredFps: number | null;
  droppedPct: number | null;
  kbps: number | null;
  window: number | null;
}
export type RemoteInfoEvent =
  | { type: 'MONITORS'; monitors: RemoteMonitor[]; current: number; quality?: RemoteAgentQuality }
  | { type: 'CLIPBOARD'; text: string; truncated?: boolean }
  | RemoteQualityEvent;

// ---------------- v1.15: chống gian lận – điểm rủi ro, bằng chứng, xem xét (docs/03 Mục 19) ----------------
export type RiskLevel = 'NONE' | 'LOW' | 'MEDIUM' | 'HIGH';
export type ViolationSeverity = 'WARN' | 'INFO';
export type ReviewStatus = 'PENDING' | 'CONFIRMED' | 'DISMISSED';
export type IntegrityVerdict = 'CLEAN' | 'WARNING' | 'CHEATING';
export type EvidenceKind = 'VIOLATION' | 'MANUAL';

/** 1 người (máy) trong 19.1 – cũng là phản hồi của 19.4 / 19.5. */
export interface IntegrityStudent {
  computerId: number;
  computerName: string;
  studentCode: string | null;
  studentName: string | null;
  submitted: boolean;
  score: number | null;
  finalScore: number | null;
  riskScore: number;
  riskLevel: RiskLevel;
  /** Chỉ đếm WARN chưa DISMISSED. */
  counts: Partial<Record<ViolationType, number>>;
  pendingCount: number;
  evidenceCount: number;
  lastViolationAt: string | null;
  verdict: IntegrityVerdict | null;
  voidScore: boolean;
  verdictNote: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
}
export interface IntegritySummary {
  high: number;
  medium: number;
  low: number;
  none: number;
  pendingReviews: number;
  evidenceCount: number;
  cheating: number;
}
/** 19.1 `GET /exams/{id}/integrity`. */
export interface ExamIntegrity {
  examId: number;
  examStatus: ExamStatus;
  startedAt: string | null;
  weights: Partial<Record<ViolationType, number>>;
  summary: IntegritySummary;
  students: IntegrityStudent[];
}
export interface EvidenceItem {
  id: number;
  kind: EvidenceKind;
  capturedAt: string | null;
  foregroundProcess: string | null;
  foregroundTitle: string | null;
  screens: number | null;
  sizeBytes: number;
  /** MANUAL: tên người bấm chụp. */
  requestedBy?: string | null;
  violationType?: ViolationType | null;
}
export interface IntegrityEvent {
  id: number;
  type: ViolationType;
  severity: ViolationSeverity;
  details: string | null;
  detectedAt: string;
  offsetSeconds: number | null;
  reviewStatus: ReviewStatus;
  reviewedBy: string | null;
  reviewedAt: string | null;
  evidence: EvidenceItem[];
}
/** 19.2 `GET /exams/{id}/integrity/{computerId}`. */
export interface IntegrityDetail extends IntegrityStudent {
  breakdown: { type: ViolationType; count: number; points: number }[];
  events: IntegrityEvent[];
  manualEvidence: EvidenceItem[];
}
/** 19.5 body. verdict null = xóa kết luận. */
export interface VerdictBody {
  verdict: IntegrityVerdict | null;
  voidScore: boolean;
  note: string | null;
}
/** 19.6 */
export interface CaptureEvidenceResult {
  dispatched: number[];
  skippedOffline: number[];
  skippedRateLimited: number[];
}
/** `/topic/exams/{id}/evidence` */
export interface EvidenceTopicEvent {
  examId: number;
  computerId: number;
  evidenceId: number;
  violationId: number | null;
  kind: EvidenceKind;
  capturedAt: string | null;
}
/** `/topic/exams/{id}/integrity` (sau xem xét / kết luận). */
export interface IntegrityTopicEvent {
  examId: number;
  computerId: number;
}
