import { http } from './http';
import { contentDispositionFileName } from '../lib/workspace';
import type { Terms } from '../store/termsStore';
import type {
  AlertRule,
  AuditLog,
  CommandHistoryEntry,
  MetricHistory,
  MetricRange,
  ResourceAlert,
  CommandResult,
  CommandType,
  FileSendResult,
  LaunchKind,
  LaunchResult,
  Computer,
  ExamAnalytics,
  ExamIntegrity,
  IntegrityDetail,
  IntegrityStudent,
  ReviewStatus,
  VerdictBody,
  CaptureEvidenceResult,
  ExamData,
  ExamDetail,
  BankBulkAction,
  BankImportBody,
  BankImportResult,
  BankInput,
  BankPage,
  BankQuery,
  BankQuestion,
  BankScope,
  BankTopic,
  ExamPreview,
  ExamVariants,
  FromBankBody,
  MatrixCheck,
  MatrixRow,
  ExamResults,
  ExamStatus,
  ExamSummary,
  LoginResponse,
  MeResponse,
  ProcessInfo,
  Room,
  AdminUser,
  AppBlockEvent,
  AppPolicy,
  BroadcastStartResponse,
  ClassSession,
  ComputerTimeline,
  UsbEventRow,
  RoomLayout,
  Schedule,
  ScheduleInput,
  SessionReport,
  RoomInput,
  ThumbnailEvent,
  UserInput,
  UserRooms,
  CommandOptions,
  AttendanceEdit,
  ClassGroup,
  Participant,
  Student,
  StudentImportResult,
  StudentInput,
  WorkspaceDetail,
  WorkspaceDispatch,
  WorkspaceStatus,
  WorkspaceSummary,
  GradeDetail,
  GradeRow,
  GradingConfig,
  GradingInfo,
  RunSolutionBody,
  RunSolutionResult,
  SimilarityPair,
  SimilarityPairDetail,
  SimilarityReviewStatus,
  WorkspaceGrades,
  WorkspaceSimilarity,
  MessageLevel,
  RaisedHand,
  RoomMessage,
  AppPolicyException,
  AppUsage,
  ClassAttendance,
  ClassStats,
  RosterAttendanceCellResult,
  RosterAttendanceEdit,
  StudentProfile,
} from './types';

const V1 = '/api/v1';

export const api = {
  /** v1.22 (docs/03 Mục 7.9): app giảng viên gửi ảnh màn hình máy mình. */
  uploadMyScreen: (jpeg: ArrayBuffer, host: string) =>
    http.post(`${V1}/me/screen`, jpeg, { headers: { 'Content-Type': 'image/jpeg', 'X-Client-Host': host }, timeout: 15_000 }).then(() => undefined),
  /** v1.22: ảnh màn hình mới nhất của tài khoản (ADMIN); capturedAt / host từ header. */
  userScreen: (id: number) =>
    http.get<Blob>(`${V1}/users/${id}/screen`, { responseType: 'blob', timeout: 15_000 }).then((r) => ({
      blob: r.data,
      capturedAt: (r.headers['x-captured-at'] as string | undefined) ?? null,
      host: (r.headers['x-client-host'] as string | undefined) ?? null,
    })),
  login: (username: string, password: string) =>
    http.post<LoginResponse>(`${V1}/auth/login`, { username, password }).then((r) => r.data),
  me: () => http.get<MeResponse>(`${V1}/auth/me`).then((r) => r.data),
  /** v1.3: sai mật khẩu hiện tại → 400 (không phải 401, để không bị đăng xuất); quá nhiều lần → 429. */
  changePassword: (currentPassword: string, newPassword: string) =>
    http.post(`${V1}/auth/change-password`, { currentPassword, newPassword }).then(() => undefined),

  rooms: () => http.get<Room[]>(`${V1}/rooms`).then((r) => r.data),
  computers: (roomId: number) => http.get<Computer[]>(`${V1}/rooms/${roomId}/computers`).then((r) => r.data),
  /** v1.3: 1 máy trạm (cùng ComputerDto với danh sách theo phòng); không tồn tại → 404. */
  computer: (id: number) => http.get<Computer>(`${V1}/computers/${id}`).then((r) => r.data),

  command: (targetComputerIds: number[], command: CommandType, message?: string, opts?: CommandOptions) =>
    http
      .post<CommandResult>(`${V1}/computers/commands`, {
        targetComputerIds,
        command,
        message: message || undefined,
        durationMinutes: opts?.durationMinutes,
        delaySeconds: opts?.delaySeconds,
      })
      .then((r) => r.data),

  /** v1.19 – 22.1: mở trang web (URL) hoặc chạy chương trình / mở thư mục, file (PROGRAM) trên các máy đã chọn. */
  launch: (targetComputerIds: number[], kind: LaunchKind, target: string, args?: string) =>
    http
      .post<LaunchResult>(`${V1}/computers/launch`, { targetComputerIds, kind, target, arguments: args || undefined })
      .then((r) => r.data),

  /** v1.19 – 22.2: gửi 1 file (≤ 50 MB) tới các máy đã chọn; máy lưu vào Desktop\TaiLieu. */
  sendFile: (targetComputerIds: number[], file: File, onProgress?: (percent: number) => void) => {
    const fd = new FormData();
    fd.append('file', file, file.name);
    fd.append('targetComputerIds', targetComputerIds.join(','));
    return http
      .post<FileSendResult>(`${V1}/computers/files`, fd, {
        timeout: 0,
        onUploadProgress: (e) => onProgress?.(e.total ? Math.round((e.loaded / e.total) * 100) : 0),
      })
      .then((r) => r.data);
  },

  /** v1.7 (ADMIN): hủy lệnh khởi động lại / tắt máy đang đếm ngược. */
  cancelPower: (targetComputerIds: number[]) =>
    http.post<CommandResult>(`${V1}/computers/commands`, { targetComputerIds, command: 'CANCEL_POWER' }).then((r) => r.data),

  /** Gửi tin nhắn hiện trên máy trạm (message 1–500 ký tự, durationSeconds 5–120, mặc định 15). */
  sendMessage: (targetComputerIds: number[], message: string, durationSeconds = 15, level: 'INFO' | 'WARNING' | 'URGENT' = 'INFO') =>
    http
      .post<CommandResult>(`${V1}/computers/commands`, { targetComputerIds, command: 'SEND_MESSAGE', message, durationSeconds, level })
      .then((r) => r.data),

  /** Wake-on-LAN (v1.3): Server gửi gói magic cho máy OFFLINE, máy đang bật → `skippedOnline`. */
  wakeOnLan: (targetComputerIds: number[]) =>
    http.post<CommandResult>(`${V1}/computers/commands`, { targetComputerIds, command: 'WAKE_ON_LAN' }).then((r) => r.data),

  /** Lịch sử chỉ số đã gộp theo bucket (v1.3): 1h→30s, 6h→120s, 24h→300s, 7d→1800s. */
  metricHistory: (id: number, range: MetricRange) =>
    http.get<MetricHistory>(`${V1}/computers/${id}/metrics`, { params: { range } }).then((r) => r.data),

  /** v1.12 (docs/03 Mục 17.2): dòng thời gian 1 máy – mặc định hôm nay; `sessionId` → khoảng của buổi đó. */
  computerTimeline: (id: number, q: { sessionId?: number; from?: string; to?: string } = {}) =>
    http
      .get<ComputerTimeline>(`${V1}/computers/${id}/timeline`, { params: { sessionId: q.sessionId, from: q.from, to: q.to } })
      .then((r) => r.data),
  /** v1.12 (17.3): cắm / rút thiết bị USB của phòng, mới nhất trước. */
  usbEvents: (roomId: number, limit = 100) =>
    http.get<UsbEventRow[]>(`${V1}/rooms/${roomId}/usb-events`, { params: { limit } }).then((r) => r.data),

  // --- Cảnh báo tài nguyên (v1.3) ---
  alerts: (q: { status?: 'OPEN' | 'ALL'; computerId?: number; limit?: number } = {}) =>
    http
      .get<ResourceAlert[]>(`${V1}/alerts`, { params: { status: q.status ?? 'OPEN', computerId: q.computerId, limit: q.limit ?? 100 } })
      .then((r) => r.data),
  ackAlert: (id: number) => http.post<ResourceAlert>(`${V1}/alerts/${id}/ack`).then((r) => r.data),
  alertRules: () => http.get<AlertRule[]>(`${V1}/alert-rules`).then((r) => r.data),
  updateAlertRule: (rule: AlertRule) =>
    http
      .put<AlertRule>(`${V1}/alert-rules/${rule.metric}`, {
        thresholdPercent: rule.thresholdPercent,
        durationSeconds: rule.durationSeconds,
        enabled: rule.enabled,
      })
      .then((r) => r.data),

  /** Lịch sử lệnh (v1.3): giảng viên chỉ thấy lệnh của mình, ADMIN thấy tất cả. */
  commandHistory: (q: { computerId?: number; limit?: number; page?: number } = {}) =>
    http
      .get<CommandHistoryEntry[]>(`${V1}/commands/history`, { params: { computerId: q.computerId, limit: q.limit ?? 100, page: q.page || undefined } })
      .then((r) => r.data),

  processes: (id: number) => http.get<ProcessInfo[]>(`${V1}/computers/${id}/processes`).then((r) => r.data),
  killProcess: (id: number, pid: number) =>
    http.delete<{ success: boolean; message?: string }>(`${V1}/computers/${id}/processes/${pid}`).then((r) => r.data),

  remoteStart: (id: number) => http.post(`${V1}/computers/${id}/remote/start`),
  /** Dọn dẹp: 403 ROOM_FORBIDDEN ở đây không báo lại (quyền vừa bị thu hồi, Server đã tự dừng). */
  remoteStop: (id: number) => http.post(`${V1}/computers/${id}/remote/stop`, null, { silentForbidden: true }),

  /**
   * v1.6: computerIds = chỉ chiếu cho các máy đã chọn; null/rỗng = cả phòng.
   * F1: sourceComputerId ≠ null → chiếu màn hình máy sinh viên đó (Server tự loại máy nguồn khỏi danh sách nhận).
   */
  broadcastStart: (
    roomId: number,
    computerIds?: number[] | null,
    sourceComputerId?: number | null,
    senders?: { hosts: string[]; port: number } | null,
  ) => {
    const body: { computerIds?: number[]; sourceComputerId?: number; senderHosts?: string[]; senderPort?: number } = {};
    if (computerIds && computerIds.length) body.computerIds = computerIds;
    if (sourceComputerId != null) body.sourceComputerId = sourceComputerId;
    // v1.8.1 (docs/03 Mục 3.1): địa chỉ máy này → Agent khác mạng gửi gói chào về để nhận hình gửi thẳng
    if (senders && senders.hosts.length && senders.port > 0) {
      body.senderHosts = senders.hosts.slice(0, 16);
      body.senderPort = senders.port;
    }
    return http
      // Luôn gửi JSON (cả phòng = {}): body null khiến axios gắn Content-Type x-www-form-urlencoded → Server 500.
      .post<BroadcastStartResponse>(`${V1}/rooms/${roomId}/broadcast/start`, body)
      .then((r) => r.data);
  },
  broadcastStop: (roomId: number, force = false, token?: string | null) =>
    http.post(`${V1}/rooms/${roomId}/broadcast/stop`, null, {
      params: force ? { force: true } : undefined,
      silentForbidden: true,
      // token chụp trước khi đăng xuất (interceptor không ghi đè khi store đã xóa token)
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    }),

  // --- Lưới giám sát màn hình (v1.2, docs/03 Mục 2.7); X-Client-Id do interceptor gắn ---
  thumbnails: (roomId: number) => http.get<ThumbnailEvent[]>(`${V1}/rooms/${roomId}/thumbnails`).then((r) => r.data),
  thumbnailsStart: (roomId: number) => http.post(`${V1}/rooms/${roomId}/thumbnails/start`),
  thumbnailsStop: (roomId: number, token?: string | null) =>
    http.post(`${V1}/rooms/${roomId}/thumbnails/stop`, null, {
      silentForbidden: true,
      // token chụp trước khi đăng xuất (như broadcastStop)
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    }),

  exams: (roomId: number, status?: ExamStatus[]) =>
    http
      .get<ExamSummary[]>(`${V1}/exams`, { params: { roomId, status: status?.join(',') || undefined } })
      .then((r) => r.data),
  exam: (id: number) => http.get<ExamDetail>(`${V1}/exams/${id}`).then((r) => r.data),
  createExam: (body: { roomId: number; title: string; durationMinutes: number; examData: ExamData }) =>
    http.post<{ id: number; status: ExamStatus }>(`${V1}/exams`, body).then((r) => r.data),
  startExam: (id: number) =>
    http.post<{ dispatched: number; skippedOffline: number[] }>(`${V1}/exams/${id}/start`).then((r) => r.data),
  endExam: (id: number) => http.post(`${V1}/exams/${id}/end`),
  examResults: (id: number) => http.get<ExamResults>(`${V1}/exams/${id}/results`).then((r) => r.data),
  /** v1.9 – phân tích sau thi (docs/03 Mục 4.7). */
  examAnalytics: (id: number) => http.get<ExamAnalytics>(`${V1}/exams/${id}/analytics`).then((r) => r.data),

  // ---- v1.17: ngân hàng câu hỏi + ma trận đề + mã đề (docs/03 Mục 21) – Server cũ → 404 ----
  /** 21.1 */
  bankList: (q: BankQuery) =>
    http
      .get<BankPage>(`${V1}/question-bank`, {
        params: {
          scope: q.scope,
          topic: q.topic || undefined,
          difficulty: q.difficulty,
          type: q.type,
          q: q.q?.trim() || undefined,
          mismatch: q.mismatch ? true : undefined,
          page: q.page ?? 0,
          size: q.size ?? 50,
        },
      })
      .then((r) => r.data),
  /** 21.2 */
  bankTopics: (scope?: BankScope) => http.get<BankTopic[]>(`${V1}/question-bank/topics`, { params: { scope } }).then((r) => r.data),
  /** 21.3 */
  bankCreate: (body: BankInput) => http.post<BankQuestion>(`${V1}/question-bank`, body).then((r) => r.data),
  /** 21.4 */
  bankUpdate: (id: number, body: BankInput) => http.put<BankQuestion>(`${V1}/question-bank/${id}`, body).then((r) => r.data),
  /** 21.5 */
  bankDelete: (id: number) => http.delete(`${V1}/question-bank/${id}`),
  /** 21.6 */
  bankBulk: (ids: number[], action: BankBulkAction, value?: string) =>
    http.post<{ updated: number; skipped: number }>(`${V1}/question-bank/bulk`, { ids, action, value }).then((r) => r.data),
  /** 21.7 */
  bankImport: (body: BankImportBody) => http.post<BankImportResult>(`${V1}/question-bank/import`, body, { timeout: 60_000 }).then((r) => r.data),
  /** 21.9 */
  matrixCheck: (matrix: MatrixRow[]) => http.post<MatrixCheck>(`${V1}/question-bank/matrix-check`, { matrix }).then((r) => r.data),
  /** 21.8 */
  createExamFromBank: (body: FromBankBody) => http.post<{ id: number; status: ExamStatus }>(`${V1}/exams/from-bank`, body).then((r) => r.data),
  /** 21.10 */
  examVariants: (id: number) => http.get<ExamVariants>(`${V1}/exams/${id}/variants`).then((r) => r.data),
  /** 21.11 – `variant` (chế độ MÃ ĐỀ) hoặc `computerId` (mỗi máy một đề). */
  examPreview: (id: number, by: { variant: number } | { computerId: number }) =>
    http.get<ExamPreview>(`${V1}/exams/${id}/preview`, { params: by }).then((r) => r.data),

  // ---- v1.15: chống gian lận (docs/03 Mục 19) ----
  /** 19.1 – Server cũ → 404 (ẩn tab). */
  examIntegrity: (id: number) => http.get<ExamIntegrity>(`${V1}/exams/${id}/integrity`).then((r) => r.data),
  /** 19.2 */
  examIntegrityDetail: (id: number, computerId: number) =>
    http.get<IntegrityDetail>(`${V1}/exams/${id}/integrity/${computerId}`).then((r) => r.data),
  /** 19.3 – ảnh JPEG (có token) → Blob để tạo object URL. */
  evidenceImage: (id: number, evidenceId: number) =>
    http.get<Blob>(`${V1}/exams/${id}/evidence/${evidenceId}/image`, { responseType: 'blob', timeout: 30_000 }).then((r) => r.data),
  /** 19.4 */
  reviewViolation: (id: number, violationId: number, status: ReviewStatus) =>
    http.put<IntegrityStudent>(`${V1}/exams/${id}/violations/${violationId}/review`, { status }).then((r) => r.data),
  /** 19.5 */
  saveVerdict: (id: number, computerId: number, body: VerdictBody) =>
    http.put<IntegrityStudent>(`${V1}/exams/${id}/integrity/${computerId}/verdict`, body).then((r) => r.data),
  /** 19.6 – không truyền computerIds = mọi máy IN_EXAM của phòng. */
  captureEvidence: (id: number, computerIds?: number[]) =>
    http.post<CaptureEvidenceResult>(`${V1}/exams/${id}/evidence/capture`, computerIds ? { computerIds } : {}).then((r) => r.data),

  // --- Quản trị (ADMIN) ---
  users: () => http.get<AdminUser[]>(`${V1}/users`).then((r) => r.data),
  createUser: (body: UserInput) => http.post<AdminUser>(`${V1}/users`, body).then((r) => r.data),
  updateUser: (id: number, body: UserInput) => http.put<AdminUser>(`${V1}/users/${id}`, body).then((r) => r.data),
  deleteUser: (id: number) => http.delete(`${V1}/users/${id}`),
  /** v1.5: phòng được phân công của 1 tài khoản. */
  userRooms: (id: number) => http.get<UserRooms>(`${V1}/users/${id}/rooms`).then((r) => r.data),
  /** v1.5: thay thế toàn bộ phân công; id phòng không tồn tại → 400. */
  setUserRooms: (id: number, roomIds: number[]) => http.put<UserRooms>(`${V1}/users/${id}/rooms`, { roomIds }).then((r) => r.data),
  createRoom: (body: RoomInput) => http.post(`${V1}/rooms`, body).then((r) => r.data),
  updateRoom: (id: number, body: RoomInput) => http.put(`${V1}/rooms/${id}`, body).then((r) => r.data),
  deleteRoom: (id: number) => http.delete(`${V1}/rooms/${id}`),
  moveComputer: (id: number, roomId: number) => http.put(`${V1}/computers/${id}/room`, { roomId }),
  deleteComputer: (id: number) => http.delete(`${V1}/computers/${id}`),

  // --- v1.6 F2: sơ đồ phòng ---
  roomLayout: (roomId: number) => http.get<RoomLayout>(`${V1}/rooms/${roomId}/layout`).then((r) => r.data),
  /** Thay toàn bộ sơ đồ (rows/cols 1..20, không trùng ô/máy, máy thuộc phòng → nếu sai 400). */
  saveRoomLayout: (roomId: number, layout: Omit<RoomLayout, 'roomId'>) =>
    http.put<RoomLayout>(`${V1}/rooms/${roomId}/layout`, { rows: layout.rows, cols: layout.cols, seats: layout.seats }).then((r) => r.data),

  // --- v1.6 F3: hẹn giờ ---
  schedules: (roomId: number) => http.get<Schedule[]>(`${V1}/schedules`, { params: { roomId } }).then((r) => r.data),
  createSchedule: (body: ScheduleInput) => http.post<Schedule>(`${V1}/schedules`, body).then((r) => r.data),
  updateSchedule: (id: number, body: ScheduleInput) => http.put<Schedule>(`${V1}/schedules/${id}`, body).then((r) => r.data),
  deleteSchedule: (id: number) => http.delete(`${V1}/schedules/${id}`),
  runScheduleNow: (id: number) => http.post<Schedule>(`${V1}/schedules/${id}/run-now`).then((r) => r.data),

  // --- v1.6 F4: buổi học & điểm danh ---
  /** v1.8: classId (tùy chọn) gắn buổi với 1 lớp – người trong danh sách lớp vào thẳng, người khác chờ duyệt. */
  startSession: (roomId: number, title: string, classId?: number | null) =>
    http.post<ClassSession>(`${V1}/rooms/${roomId}/sessions`, classId != null ? { title, classId } : { title }).then((r) => r.data),
  endSession: (id: number) => http.post<ClassSession>(`${V1}/sessions/${id}/end`).then((r) => r.data),
  sessions: (roomId: number, limit = 20) => http.get<ClassSession[]>(`${V1}/rooms/${roomId}/sessions`, { params: { limit } }).then((r) => r.data),
  /** 204 (không có buổi đang mở) → null. */
  activeSession: (roomId: number) =>
    http.get<ClassSession | ''>(`${V1}/rooms/${roomId}/sessions/active`).then((r) => (r.status === 204 || !r.data ? null : (r.data as ClassSession))),
  sessionReport: (id: number) => http.get<SessionReport>(`${V1}/sessions/${id}/report`).then((r) => r.data),
  /** v1.7: sửa tay 1 dòng điểm danh (vd. Vắng có phép) → báo cáo mới. */
  editAttendance: (id: number, body: AttendanceEdit) =>
    http.put<SessionReport>(`${V1}/sessions/${id}/attendance`, body).then((r) => r.data),

  // --- v1.8: mã phòng & phòng chờ (docs/03 Mục 14.3–14.4) ---
  /** Đổi mã phòng của buổi đang mở (mã cũ hết dùng) → SessionDto mới; buổi đã kết thúc → 409. */
  rotateRoomCode: (sessionId: number) => http.post<ClassSession>(`${V1}/sessions/${sessionId}/room-code`).then((r) => r.data),
  participants: (sessionId: number) => http.get<Participant[]>(`${V1}/sessions/${sessionId}/participants`).then((r) => r.data),
  admitParticipant: (sessionId: number, pid: number) =>
    http.post<Participant[]>(`${V1}/sessions/${sessionId}/participants/${pid}/admit`).then((r) => r.data),
  rejectParticipant: (sessionId: number, pid: number) =>
    http.post<Participant[]>(`${V1}/sessions/${sessionId}/participants/${pid}/reject`).then((r) => r.data),

  // --- v1.8: lớp & danh sách lớp (docs/03 Mục 14.1–14.2) ---
  classes: () => http.get<ClassGroup[]>(`${V1}/classes`).then((r) => r.data),
  createClass: (name: string) => http.post<ClassGroup>(`${V1}/classes`, { name }).then((r) => r.data),
  updateClass: (id: number, name: string) => http.put<ClassGroup>(`${V1}/classes/${id}`, { name }).then((r) => r.data),
  deleteClass: (id: number) => http.delete(`${V1}/classes/${id}`).then(() => undefined),
  /** Sinh mã kích hoạt mới (mã cũ hết dùng; PIN đã đặt vẫn giữ). */
  rotateClassCode: (id: number) => http.post<ClassGroup>(`${V1}/classes/${id}/activation-code`).then((r) => r.data),
  students: (classId: number) => http.get<Student[]>(`${V1}/classes/${classId}/students`).then((r) => r.data),
  /** Mã trùng trong lớp → 409 DUPLICATE. */
  addStudent: (classId: number, body: StudentInput) => http.post<Student>(`${V1}/classes/${classId}/students`, body).then((r) => r.data),
  /** ≤ 1000 dòng / lần; replace = xóa người không có trong danh sách gửi lên. */
  importStudents: (classId: number, rows: StudentInput[], replace: boolean) =>
    http.post<StudentImportResult>(`${V1}/classes/${classId}/students/import`, { rows, replace }).then((r) => r.data),
  deleteStudent: (classId: number, studentId: number) => http.delete(`${V1}/classes/${classId}/students/${studentId}`).then(() => undefined),
  resetStudentPin: (classId: number, studentId: number) =>
    http.post<Student>(`${V1}/classes/${classId}/students/${studentId}/reset-pin`).then((r) => r.data),

  // --- v1.6 F5: chế độ tập trung ---
  appPolicy: (roomId: number) => http.get<AppPolicy>(`${V1}/rooms/${roomId}/app-policy`).then((r) => r.data),
  saveAppPolicy: (roomId: number, body: Pick<AppPolicy, 'mode' | 'processes' | 'message'>) =>
    http.put<AppPolicy>(`${V1}/rooms/${roomId}/app-policy`, body).then((r) => r.data),
  appBlocks: (roomId: number, limit = 100) =>
    http.get<AppBlockEvent[]>(`${V1}/rooms/${roomId}/app-blocks`, { params: { limit } }).then((r) => r.data),

  auditLogs: (limit = 100, page = 0) => http.get<AuditLog[]>(`${V1}/audit-logs`, { params: { limit, page: page || undefined } }).then((r) => r.data),

  // ---- v1.7: môi trường sử dụng (bộ từ hiển thị) ----
  /** FT-13: tình trạng CSDL (Server cũ chưa có → 404, app bỏ qua). */
  health: () => http.get<{ db: 'UP' | 'DOWN' | 'UNKNOWN'; dbLatencyMs?: number }>(`${V1}/system/health`).then((r) => r.data),
  getTerminology: () => http.get<Terms>(`${V1}/system/terminology`).then((r) => r.data),
  /** ADMIN: preset có sẵn hoặc CUSTOM kèm 5 tên. */
  putTerminology: (t: Terms) => http.put<Terms>(`${V1}/system/terminology`, t).then((r) => r.data),

  // ---- v1.10: bài tập thực hành – phát & thu bài (docs/03 Mục 15) ----
  workspaces: (roomId?: number) => http.get<WorkspaceSummary[]>(`${V1}/workspaces`, { params: { roomId } }).then((r) => r.data),
  workspace: (id: number) => http.get<WorkspaceDetail>(`${V1}/workspaces/${id}`).then((r) => r.data),
  /** 15.1 multipart: `roomId`, `title`, `durationMinutes` + `archive` (1 .zip) HOẶC nhiều phần `files` (tên file = đường dẫn tương đối). */
  createWorkspace: (form: FormData, onProgress?: (fraction: number) => void) =>
    http
      .post<{ id: number; status: WorkspaceStatus }>(`${V1}/workspaces`, form, {
        timeout: 0,
        onUploadProgress: onProgress ? (e) => e.total && onProgress(e.loaded / e.total) : undefined,
      })
      .then((r) => r.data),
  startWorkspace: (id: number) => http.post<WorkspaceDispatch>(`${V1}/workspaces/${id}/start`).then((r) => r.data),
  extendWorkspace: (id: number, minutes: number) => http.post<WorkspaceDetail>(`${V1}/workspaces/${id}/extend`, { minutes }).then((r) => r.data),
  /** Không truyền computerIds = thu (lại) mọi máy chưa nộp; có = chỉ thu lại các máy đó (kể cả đã nộp). */
  collectWorkspace: (id: number, computerIds?: number[]) =>
    http.post<WorkspaceDispatch>(`${V1}/workspaces/${id}/collect`, computerIds ? { computerIds } : {}).then((r) => r.data),
  closeWorkspace: (id: number) => http.post(`${V1}/workspaces/${id}/close`).then(() => undefined),
  deleteWorkspace: (id: number) => http.delete(`${V1}/workspaces/${id}`).then(() => undefined),
  /** 15.5 – tải file nhị phân (zip). `fileName` lấy từ Content-Disposition nếu Server cho đọc header. */
  workspaceStarter: (id: number) => downloadBinary(`${V1}/workspaces/${id}/starter`),
  workspaceSubmission: (id: number, computerId: number) => downloadBinary(`${V1}/workspaces/${id}/submissions/${computerId}`),
  workspaceSubmissionsZip: (id: number) => downloadBinary(`${V1}/workspaces/${id}/submissions.zip`),

  // ---- v1.16: chấm tự động Java + phân tích độ giống (docs/03 Mục 20) ----
  /** 20.1 – Server cũ → 404 (ẩn tab Chấm điểm / Độ giống). */
  workspaceGrading: (id: number) => http.get<GradingInfo>(`${V1}/workspaces/${id}/grading`).then((r) => r.data),
  /** 20.2 – config null = tắt chấm tự động; regrade = chấm lại mọi bài đã nộp. */
  saveWorkspaceGrading: (id: number, config: GradingConfig | null, regrade = false) =>
    http.put<GradingInfo>(`${V1}/workspaces/${id}/grading`, { config, regrade }).then((r) => r.data),
  /** 20.3 – chạy đồng bộ lời giải mẫu (≤ 60 s), không lưu gì. */
  runSolution: (id: number, body: RunSolutionBody) =>
    http.post<RunSolutionResult>(`${V1}/workspaces/${id}/grading/run-solution`, body, { timeout: 90_000 }).then((r) => r.data),
  /** 20.4 */
  workspaceGrades: (id: number) => http.get<WorkspaceGrades>(`${V1}/workspaces/${id}/grades`).then((r) => r.data),
  /** 20.5 – chưa nộp → 404. */
  workspaceGrade: (id: number, computerId: number) => http.get<GradeDetail>(`${V1}/workspaces/${id}/grades/${computerId}`).then((r) => r.data),
  /** 20.6 – không truyền computerIds = mọi bài đã nộp. */
  regradeWorkspace: (id: number, computerIds?: number[]) =>
    http.post<{ queued: number }>(`${V1}/workspaces/${id}/grades/regrade`, computerIds ? { computerIds } : {}).then((r) => r.data),
  /** 20.7 – score null = bỏ sửa tay. */
  overrideGrade: (id: number, computerId: number, score: number | null, note: string | null) =>
    http.put<GradeRow>(`${V1}/workspaces/${id}/grades/${computerId}/override`, { score, note }).then((r) => r.data),
  /** 20.8 – 202 {status:"RUNNING"}; < 2 bài nộp → 409. */
  analyzeSimilarity: (id: number) => http.post<{ status: string }>(`${V1}/workspaces/${id}/similarity/analyze`).then((r) => r.data),
  /** 20.9 */
  workspaceSimilarity: (id: number) => http.get<WorkspaceSimilarity>(`${V1}/workspaces/${id}/similarity`).then((r) => r.data),
  /** 20.10 – thứ tự a/b bất kỳ. */
  similarityPair: (id: number, a: number, b: number) => http.get<SimilarityPairDetail>(`${V1}/workspaces/${id}/similarity/${a}/${b}`).then((r) => r.data),
  /** 20.11 */
  reviewSimilarity: (id: number, a: number, b: number, status: SimilarityReviewStatus, note: string | null) =>
    http.put<SimilarityPair>(`${V1}/workspaces/${id}/similarity/${a}/${b}/review`, { status, note }).then((r) => r.data),

  // ---- v1.11: tin nhắn 2 chiều & giơ tay (docs/03 Mục 16) ----
  /** 16.1 – cũ → mới; `limit` tin mới nhất trước mốc `before` (id). */
  roomMessages: (roomId: number, q: { computerId?: number; sessionId?: number; before?: number; limit?: number } = {}) =>
    http
      .get<RoomMessage[]>(`${V1}/rooms/${roomId}/messages`, { params: { computerId: q.computerId, sessionId: q.sessionId, before: q.before, limit: q.limit ?? 100 } })
      .then((r) => r.data),
  /** 16.2 – đánh dấu đã đọc tin STUDENT của 1 máy (hoặc cả phòng khi không truyền computerId). */
  markMessagesRead: (roomId: number, computerId?: number) =>
    http.post<{ updated: number }>(`${V1}/rooms/${roomId}/messages/read`, computerId != null ? { computerId } : {}).then((r) => r.data),
  /** 16.3 – trả lời 1 máy (1–500 ký tự; máy offline → 409 COMPUTER_OFFLINE). */
  replyMessage: (computerId: number, body: string, level: MessageLevel = 'INFO', replyTo?: string | null) =>
    http.post<{ messageId: string }>(`${V1}/computers/${computerId}/messages`, { body, level, replyTo: replyTo || undefined }).then((r) => r.data),
  /** 16.4 – hàng chờ giơ tay đang mở (cũ → mới). */
  roomHands: (roomId: number) => http.get<RaisedHand[]>(`${V1}/rooms/${roomId}/hands`).then((r) => r.data),
  lowerHand: (computerId: number) => http.post(`${V1}/computers/${computerId}/hand/lower`).then(() => undefined),
  lowerAllHands: (roomId: number) => http.post(`${V1}/rooms/${roomId}/hands/lower-all`).then(() => undefined),

  // ---- v1.13: chuyên cần, thống kê lớp, thời gian dùng ứng dụng, ngoại lệ (docs/03 Mục 18) ----
  /** 18.1 – ma trận người × buổi (buổi cũ → mới). Server cũ → 404. */
  classAttendance: (classId: number, limit = 50) =>
    http.get<ClassAttendance>(`${V1}/classes/${classId}/attendance`, { params: { limit } }).then((r) => r.data),
  /** 18.2 – sửa tay 1 ô (status null = trở lại tự động). */
  editRosterAttendance: (sessionId: number, body: RosterAttendanceEdit) =>
    http.put<RosterAttendanceCellResult>(`${V1}/sessions/${sessionId}/roster-attendance`, body).then((r) => r.data),
  /** 18.3 */
  studentProfile: (classId: number, studentCode: string) =>
    http.get<StudentProfile>(`${V1}/classes/${classId}/students/${encodeURIComponent(studentCode)}/profile`).then((r) => r.data),
  /** 18.4 – số liệu biểu đồ theo buổi (cũ → mới). */
  classStats: (classId: number, limit = 50) => http.get<ClassStats>(`${V1}/classes/${classId}/stats`, { params: { limit } }).then((r) => r.data),
  /** 18.5 */
  sessionAppUsage: (sessionId: number) => http.get<AppUsage>(`${V1}/sessions/${sessionId}/app-usage`).then((r) => r.data),
  /** 18.6 – thay thế toàn bộ ngoại lệ của phòng → AppPolicy (10.1) mới. */
  saveAppPolicyExceptions: (roomId: number, exceptions: Pick<AppPolicyException, 'computerId' | 'extraProcesses' | 'note'>[]) =>
    http.put<AppPolicy>(`${V1}/rooms/${roomId}/app-policy/exceptions`, { exceptions }).then((r) => r.data),
};

async function downloadBinary(url: string): Promise<{ data: ArrayBuffer; fileName: string | null }> {
  const r = await http.get<ArrayBuffer>(url, { responseType: 'arraybuffer', timeout: 0 });
  const cd = r.headers['content-disposition'];
  return { data: r.data, fileName: typeof cd === 'string' ? contentDispositionFileName(cd) : null };
}
