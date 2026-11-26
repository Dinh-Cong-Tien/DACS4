import { http } from './http';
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
  Computer,
  ExamDetail,
  ExamQuestion,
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
} from './types';

const V1 = '/api/v1';

export const api = {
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
  commandHistory: (q: { computerId?: number; limit?: number } = {}) =>
    http
      .get<CommandHistoryEntry[]>(`${V1}/commands/history`, { params: { computerId: q.computerId, limit: q.limit ?? 100 } })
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
  createExam: (body: { roomId: number; title: string; durationMinutes: number; examData: { questions: ExamQuestion[] } }) =>
    http.post<{ id: number; status: ExamStatus }>(`${V1}/exams`, body).then((r) => r.data),
  startExam: (id: number) =>
    http.post<{ dispatched: number; skippedOffline: number[] }>(`${V1}/exams/${id}/start`).then((r) => r.data),
  endExam: (id: number) => http.post(`${V1}/exams/${id}/end`),
  examResults: (id: number) => http.get<ExamResults>(`${V1}/exams/${id}/results`).then((r) => r.data),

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

  auditLogs: (limit = 100) => http.get<AuditLog[]>(`${V1}/audit-logs`, { params: { limit } }).then((r) => r.data),

  // ---- v1.7: môi trường sử dụng (bộ từ hiển thị) ----
  getTerminology: () => http.get<Terms>(`${V1}/system/terminology`).then((r) => r.data),
  /** ADMIN: preset có sẵn hoặc CUSTOM kèm 5 tên. */
  putTerminology: (t: Terms) => http.put<Terms>(`${V1}/system/terminology`, t).then((r) => r.data),
};
