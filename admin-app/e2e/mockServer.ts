// FT-14 – máy chủ giả cho kiểm thử giao diện: chặn mọi request REST bằng page.route và thay WebSocket bằng bản giả
// trả lời khung STOMP CONNECTED. Server URL trỏ tới host không tồn tại → request nào lọt lưới cũng thất bại, không bao giờ
// tới Server thật (cổng 8080) hay CSDL.
import type { Page, Route } from '@playwright/test';

export const MOCK_ORIGIN = 'http://labmaster-mock.invalid';
/** 08:30 ngày 12/12/2026 – mọi ảnh chụp dùng chung một thời điểm. */
export const FIXED_NOW = new Date('2026-12-12T08:30:00+07:00');

const iso = (minAgo: number) => new Date(FIXED_NOW.getTime() - minAgo * 60_000).toISOString();

export function makeComputers(n = 16) {
  return Array.from({ length: n }, (_, i) => {
    const id = i + 1;
    const status = id === 3 || id === 11 ? 'OFFLINE' : id === 5 ? 'LOCKED' : 'ONLINE';
    const on = status !== 'OFFLINE';
    return {
      id,
      roomId: 1,
      computerName: `LAB01-PC${String(id).padStart(2, '0')}`,
      ipAddress: `10.0.0.${10 + id}`,
      macAddress: `00:11:22:33:44:${String(id).padStart(2, '0')}`,
      status,
      specs: { os: 'Windows 11 Pro', cpu: 'Intel Core i5-12400', ramGb: 16, diskGb: 512 },
      agentVersion: '1.19.0',
      lastHeartbeat: on ? iso(0) : iso(90),
      latestMetrics: on ? { cpuPercent: id === 7 ? 93 : 12 + ((id * 7) % 40), ramPercent: 35 + ((id * 5) % 40), diskPercent: 48 } : null,
      seatRow: Math.floor(i / 8),
      seatCol: i % 8,
      windowsUser: on ? `sv${id}` : null,
      lockRequested: false,
      activeApp: on ? { process: id % 2 ? 'code.exe' : 'chrome.exe', title: id % 2 ? 'main.c – Visual Studio Code' : 'Tài liệu môn học' } : null,
      openApps: on ? [{ process: id % 2 ? 'code.exe' : 'chrome.exe', title: id % 2 ? 'main.c – Visual Studio Code' : 'Tài liệu môn học' }, { process: 'explorer.exe', title: 'Bai tap' }, ...(id % 2 ? [{ process: 'chrome.exe', title: 'Tài liệu môn học' }] : [])] : null,
      idleSeconds: on ? (id === 9 ? 600 : 5) : null,
    };
  });
}

export interface MockState {
  mustChangePassword: boolean;
  computers: ReturnType<typeof makeComputers>;
  commands: { ids: number[]; command: string }[];
  unmocked: string[];
}

const EXAM = {
  id: 41,
  roomId: 1,
  title: 'Kiểm tra giữa kỳ – Cấu trúc dữ liệu',
  durationMinutes: 45,
  status: 'FINISHED',
  startedAt: iso(120),
  endedAt: iso(70),
  submissionCount: 3,
  createdAt: iso(2000),
  createdByUsername: 'teacher',
  mode: 'SAME',
  variantCount: null,
};
const EXAM_DETAIL = {
  ...EXAM,
  examData: {
    questions: Array.from({ length: 10 }, (_, i) => ({ id: `q${i + 1}`, question: `Câu hỏi ${i + 1}`, options: ['A', 'B', 'C', 'D'] })),
  },
};
const RESULTS = {
  examId: 41,
  title: EXAM.title,
  status: 'FINISHED',
  submissions: [
    { computerId: 1, computerName: 'LAB01-PC01', studentCode: '22IT001', studentName: 'Nguyễn Văn An', correctCount: 9, totalQuestions: 10, score: 9, autoSubmitted: false, submittedAt: iso(80) },
    { computerId: 2, computerName: 'LAB01-PC02', studentCode: '22IT002', studentName: 'Trần Thị Bình', correctCount: 7, totalQuestions: 10, score: 7, autoSubmitted: false, submittedAt: iso(78) },
    { computerId: 4, computerName: 'LAB01-PC04', studentCode: '22IT004', studentName: 'Lê Minh Châu', correctCount: 5, totalQuestions: 10, score: 5, autoSubmitted: true, submittedAt: iso(75) },
  ],
  violations: [{ computerId: 2, computerName: 'LAB01-PC02', violationType: 'FOCUS_LOST', details: 'Chuyển sang cửa sổ khác 3 lần', detectedAt: iso(95) }],
  notSubmitted: [{ computerId: 6, computerName: 'LAB01-PC06' }],
};
const TERMS = { preset: 'EDUCATION', manager: 'giảng viên', user: 'sinh viên', session: 'buổi học', exam: 'bài kiểm tra', userCode: 'mã sinh viên' };

function json(route: Route, body: unknown, status = 200) {
  return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
}

/** Bản WebSocket giả: trả CONNECTED cho khung CONNECT, bỏ qua SUBSCRIBE / SEND. */
const FAKE_WS = `
(() => {
  class FakeWS {
    static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3;
    constructor(url, protocols) {
      this.url = url; this.protocol = Array.isArray(protocols) ? (protocols[0] || '') : (protocols || '');
      this.readyState = 0; this.binaryType = 'blob'; this.bufferedAmount = 0; this.extensions = '';
      this.onopen = null; this.onmessage = null; this.onclose = null; this.onerror = null;
      setTimeout(() => { this.readyState = 1; this.onopen && this.onopen({ type: 'open' }); }, 10);
    }
    send(data) {
      const s = typeof data === 'string' ? data : '';
      if (s.startsWith('CONNECT') || s.startsWith('STOMP')) {
        setTimeout(() => this.onmessage && this.onmessage({ data: 'CONNECTED\\nversion:1.2\\nheart-beat:0,0\\n\\n\\u0000' }), 10);
      }
    }
    close() { this.readyState = 3; setTimeout(() => this.onclose && this.onclose({ code: 1000, reason: '', wasClean: true }), 0); }
    addEventListener() {} removeEventListener() {}
  }
  window.WebSocket = FakeWS;
})();
`;

export async function installMock(
  page: Page,
  opts: { mustChangePassword?: boolean; tourDone?: boolean; liveSession?: boolean; lastPage?: string; admin?: boolean; thumbnails?: boolean; resourceAlert?: boolean } = {},
): Promise<MockState> {
  const state: MockState = { mustChangePassword: !!opts.mustChangePassword, computers: makeComputers(), commands: [], unmocked: [] };
  await page.clock.setFixedTime(FIXED_NOW);
  await page.addInitScript(
    ({ origin, tourDone, lastPage, thumbnails }) => {
      // Chỉ ghi cấu hình ở lần nạp đầu của phiên thử (nạp lại trang phải giữ được bộ lọc / trang đã nhớ)
      if (sessionStorage.getItem('e2e.seeded')) return;
      sessionStorage.setItem('e2e.seeded', '1');
      localStorage.setItem(
        'labmaster.settings',
        JSON.stringify({ serverUrl: origin, theme: 'dark', lastRoomId: 1, showThumbnails: !!thumbnails, desktopNotify: false, ...(lastPage ? { lastPage: { teacher: lastPage } } : {}) }),
      );
      if (tourDone) for (const uid of [1, 2]) localStorage.setItem(`labmaster.tourDone.${uid}`, '1');
    },
    { origin: MOCK_ORIGIN, tourDone: opts.tourDone !== false, lastPage: opts.lastPage, thumbnails: opts.thumbnails },
  );
  await page.addInitScript(FAKE_WS);

  const ME = opts.admin
    ? { id: 1, username: 'admin', fullName: 'Quản trị viên IT', role: 'ROLE_ADMIN' }
    : { id: 2, username: 'teacher', fullName: 'Giảng viên Thực hành', role: 'ROLE_TEACHER' };
  await page.route(`${MOCK_ORIGIN}/**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const p = url.pathname.replace(/^\/api\/v1/, '');
    const m = req.method();

    if (p === '/auth/login' && m === 'POST')
      return json(route, {
        accessToken: 'h.' + Buffer.from(JSON.stringify({ exp: Math.floor(FIXED_NOW.getTime() / 1000) + 86400 })).toString('base64') + '.s',
        tokenType: 'Bearer',
        expiresInSeconds: 86400,
        user: ME,
        mustChangePassword: state.mustChangePassword,
      });
    if (p === '/auth/me') return json(route, { ...ME, roomIds: [1], allRooms: !!opts.admin, mustChangePassword: state.mustChangePassword });
    if (p === '/auth/change-password' && m === 'POST') {
      state.mustChangePassword = false;
      return route.fulfill({ status: 204 });
    }
    if (p === '/rooms') return json(route, [{ id: 1, roomName: 'LAB01', ipSubnet: '10.0.0.0/24', computerCount: 16, onlineCount: 14, layoutRows: 2, layoutCols: 8 }]);
    if (p === '/rooms/1/computers') return json(route, state.computers);
    if (p === '/rooms/1/sessions/active')
      return opts.liveSession
        ? json(route, { id: 7, roomId: 1, roomName: 'LAB01', title: 'Thực hành CTDL – Nhóm 2', startedAt: iso(25), endedAt: null, presentCount: 14, onlineCount: 14, totalComputers: 16, classId: null, className: null, roomCode: null })
        : route.fulfill({ status: 204 });
    if (p === '/system/terminology') return json(route, TERMS);
    if (p === '/system/health') return json(route, { db: 'UP', dbLatencyMs: 42 });
    if (p === '/exams' && m === 'GET') {
      // Lọc theo ?status= như Server thật (bài đã kết thúc không được coi là đang thi)
      const want = url.searchParams.get('status');
      return json(route, !want || want.split(',').includes(EXAM.status) ? [EXAM] : []);
    }
    if (p === '/exams/41') return json(route, EXAM_DETAIL);
    if (p === '/exams/41/results') return json(route, RESULTS);
    if (p === '/exams/41/integrity')
      return json(route, { examId: 41, examStatus: 'FINISHED', startedAt: EXAM.startedAt, weights: {}, summary: { high: 0, medium: 1, low: 0, none: 2, pendingReviews: 1, evidenceCount: 0, cheating: 0 }, students: [] });
    if (p === '/rooms/1/hands' && opts.liveSession)
      return json(route, [{ computerId: 6, computerName: 'LAB01-PC06', studentCode: '22IT006', studentName: 'Phạm Gia Huy', note: 'Không chạy được chương trình', raisedAt: iso(3), position: 1 }]);
    if (p === '/rooms/1/hands' || p === '/rooms/1/messages' || p === '/rooms/1/app-blocks' || p === '/question-bank/topics') return json(route, []);
    if (p === '/computers/commands' && m === 'POST') {
      const b = req.postDataJSON() as { targetComputerIds: number[]; command: string };
      state.commands.push({ ids: b.targetComputerIds, command: b.command });
      const off = b.targetComputerIds.filter((id) => state.computers.find((c) => c.id === id)?.status === 'OFFLINE');
      return json(route, { success: true, dispatched: b.targetComputerIds.filter((id) => !off.includes(id)), skippedOffline: off, skippedInExam: [], message: 'ok' });
    }
    if (p === '/alerts')
      return json(
        route,
        opts.resourceAlert
          ? [{ id: 9, computerId: 7, computerName: 'LAB01-PC07', roomId: 1, metric: 'RAM', thresholdPercent: 90, peakPercent: 93, status: 'OPEN', startedAt: iso(53), resolvedAt: null, acknowledgedBy: null, acknowledgedAt: null }]
          : [],
      );
    if (p === '/users')
      return json(route, [
        { id: 1, username: 'admin', fullName: 'Quản trị viên IT', role: 'ROLE_ADMIN', createdAt: iso(50000), roomIds: [1], lastLoginAt: iso(1), mustChangePassword: true, presence: { userId: 1, online: true, desktopSessions: 1, mobileSessions: 0, onlineSince: iso(1), lastSeenAt: null } },
        { id: 2, username: 'teacher', fullName: 'Giảng viên Thực hành', role: 'ROLE_TEACHER', createdAt: iso(50000), roomIds: [1], lastLoginAt: iso(300), mustChangePassword: true, presence: { userId: 2, online: true, desktopSessions: 0, mobileSessions: 1, onlineSince: iso(12), lastSeenAt: null } },
        { id: 3, username: 'gv.nam', fullName: 'Nguyễn Văn Nam (K22)', role: 'ROLE_TEACHER', createdAt: iso(40000), roomIds: [1], lastLoginAt: null, mustChangePassword: false, presence: { userId: 3, online: false, desktopSessions: 0, mobileSessions: 0, onlineSince: null, lastSeenAt: null } },
      ]);
    if (p === '/alert-rules') return json(route, []);
    if (p.startsWith('/rooms/1/app-policy')) return json(route, { roomId: 1, mode: 'OFF', processes: [], message: null, exceptions: [] });

    // Không có dữ liệu mẫu: GET → danh sách rỗng; ghi nhận để test báo nếu cần.
    state.unmocked.push(`${m} ${p}`);
    if (m === 'GET') return json(route, []);
    return route.fulfill({ status: 204 });
  });
  return state;
}

export async function login(page: Page, username = 'teacher') {
  await page.goto('/');
  await page.locator('#u').fill(username);
  await page.locator('#p').fill('Password@123');
  await page.locator('button[type=submit]').click();
  // Chuột không nằm trên thẻ máy nào → ảnh chụp không phụ thuộc trạng thái rê chuột
  await page.mouse.move(0, 0);
}
