// Kiểu dữ liệu theo docs/03 (REST & WebSocket). Chỉ phần app điện thoại dùng – cùng tên trường với admin-app/src/api/types.ts.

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
  teacherUsernames?: string[] | null;
}

export type ComputerStatus = 'ONLINE' | 'OFFLINE' | 'LOCKED' | 'IN_EXAM';
export interface Metrics {
  cpuPercent: number;
  ramPercent: number;
  diskPercent: number;
}
export interface ActiveApp {
  process: string;
  title: string | null;
}
export type PowerAction = 'REBOOT' | 'SHUTDOWN' | 'LOGOFF';
export interface PendingPower {
  action: PowerAction;
  executeAt: string;
}
export interface Computer {
  id: number;
  roomId?: number;
  computerName: string;
  ipAddress: string;
  macAddress: string;
  status: ComputerStatus;
  specs: { os?: string; cpu?: string; ramGb?: number; diskGb?: number } | null;
  agentVersion?: string | null;
  lastHeartbeat: string | null;
  latestMetrics: Metrics | null;
  seatRow?: number | null;
  seatCol?: number | null;
  windowsUser?: string | null;
  pendingPower?: PendingPower | null;
  lockRequested?: boolean | null;
  activeApp?: ActiveApp | null;
  idleSeconds?: number | null;
}

export type CommandType = 'LOCK_SCREEN' | 'UNLOCK_SCREEN' | 'REBOOT' | 'SHUTDOWN' | 'LOGOFF';
export interface CommandResult {
  success: boolean;
  dispatched: number[];
  skippedOffline: number[];
  skippedInExam: number[];
  skippedOnline?: number[];
  message: string;
  executeAt?: string | null;
  messageId?: string | null;
}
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
export const SEND_FILE_MAX_BYTES = 50 * 1024 * 1024;
export const MESSAGE_MAX = 500;

export interface ProcessInfo {
  pid: number;
  processName: string;
  memoryMb: number;
  cpuPercent?: number | null;
  windowTitle?: string | null;
  isProtected?: boolean;
}

export type ExamStatus = 'DRAFT' | 'ACTIVE' | 'ENDING' | 'FINISHED';
export interface ExamSummary {
  id: number;
  roomId?: number;
  title: string;
  durationMinutes: number;
  status: ExamStatus;
  startedAt: string | null;
  endedAt: string | null;
  submissionCount: number;
  createdAt?: string | null;
  createdByUsername?: string | null;
}
export type RiskLevel = 'NONE' | 'LOW' | 'MEDIUM' | 'HIGH';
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
  riskScore?: number;
  riskLevel?: RiskLevel;
  finalScore?: number | null;
  variantCode?: number | null;
}
export interface Violation {
  computerId: number;
  computerName: string;
  violationType: string;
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

export interface CommandHistoryEntry {
  id: number;
  username: string;
  action: string;
  targetComputerId: number | null;
  targetComputerName: string | null;
  details: string | null;
  createdAt: string;
}

export type MessageDirection = 'TEACHER' | 'STUDENT';
export type MessageLevel = 'INFO' | 'WARNING' | 'URGENT';
export interface RoomMessage {
  id: number;
  roomId: number;
  computerId: number;
  computerName: string;
  sessionId: number | null;
  direction: MessageDirection;
  messageId: string | null;
  replyTo: string | null;
  senderName: string | null;
  studentCode: string | null;
  studentName: string | null;
  level: MessageLevel | null;
  body: string;
  readAt: string | null;
  createdAt: string;
}
export interface RaisedHand {
  computerId: number;
  computerName: string;
  studentCode: string | null;
  studentName: string | null;
  note: string | null;
  raisedAt: string;
  position: number;
}

export interface ApiErrorBody {
  timestamp?: string;
  status: number;
  error: string;
  message: string;
  path?: string;
}

// ---- STOMP payloads (docs/03 Mục 6) ----
export interface StatusEvent {
  computerId: number;
  roomId: number;
  computerName: string;
  status: ComputerStatus;
  ipAddress: string;
  timestamp: string;
  lockRequested?: boolean;
}
export interface MetricsEvent extends Metrics {
  computerId: number;
  timestamp: string;
  activeApp?: ActiveApp | null;
  idleSeconds?: number | null;
}
export interface ComputerEvent {
  type: string;
  computerId: number;
  roomId: number;
  computerName: string;
  timestamp: string;
  action?: PowerAction;
  executeAt?: string;
  delaySeconds?: number;
  messageId?: string;
  launchId?: string;
  transferId?: string;
  ok?: boolean;
  error?: string | null;
  fileName?: string;
  state?: 'SAVED' | 'FAILED';
  detail?: string | null;
}
export interface ResourceAlertEvent {
  event: 'OPENED' | 'RESOLVED' | 'ACKED';
  alert: ResourceAlert;
}
export interface ExamAlertEvent extends Violation {
  examId: number;
  severity?: 'INFO' | 'WARN' | 'HIGH';
  riskScore?: number;
  riskLevel?: RiskLevel;
}
export interface ExamStatusEvent {
  examId: number;
  roomId: number;
  status: ExamStatus;
  timestamp: string;
}
export interface ThumbnailEvent {
  computerId: number;
  jpegBase64: string;
  timestamp?: string;
}
export interface RemoteFrame {
  computerId: number;
  seq: number;
  jpegBase64: string;
}
export type RoomMessageEvent =
  | { event: 'NEW'; message: RoomMessage }
  | { event: 'READ'; computerId: number; ids: number[] };
export type HandEvent =
  | { event: 'RAISED'; hand: RaisedHand }
  | { event: 'LOWERED'; computerId: number; reason?: string | null };
