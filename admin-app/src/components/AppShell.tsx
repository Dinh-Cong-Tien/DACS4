import { Database, RotateCw, WifiOff } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { api } from '../api/endpoints';
import { realtime, useConnection } from '../api/realtime';
import { useExamWatcher, useRoomFeed } from '../hooks/useRoomFeed';
import { initRoomAccess, refreshAccess } from '../lib/accessSync';
import { emitComputerEvent, failSafeNotice, type ComputerEvent } from '../lib/computerEvents';
import { noRoomState } from '../lib/roomAccess';
import { usbNotice } from '../lib/usb';
import { loadSettings, rememberPage, saveSettings } from '../lib/settings';
import { navFor } from './layout/nav';
import type { ResourceAlertEvent } from '../api/types';
import { useAlerts } from '../store/alertStore';
import { isAdmin, useAuth } from '../store/authStore';
import { initBroadcastSync, stopBroadcast } from '../store/broadcastStore';
import { applyPowerEvent, onStatusChange, useComputers } from '../store/computerStore';
import { markRead } from '../store/messageReceiptStore';
import { setTerms } from '../store/termsStore';
import { onWakeStatus } from '../store/wakeTrackerStore';
import { useRoomExtrasFeed } from '../store/roomExtrasStore';
import { useConversationFeed } from '../store/conversationStore';
import { useStaffScreenUpload } from '../store/staffScreen';
import { MessagesDrawer } from './Conversation';
import { AlertStack } from './AlertPopup';
import { ClassroomActionHost } from './ClassroomActionDialogs';
import { BroadcastControl } from './BroadcastControl';
import { Header } from './layout/Header';
import { Sidebar } from './layout/Sidebar';
import { MessageReceipts } from './MessageReceipts';
import { WakeTracker } from './WakeTracker';
import { NoRoomAssigned } from './NoRoomAssigned';
import { ChangePasswordDialog } from './ChangePasswordDialog';
import { CommandPalette } from './CommandPalette';
import { dbHealthNotice } from '../lib/connectionStatus';
import { toast } from './ui';

function ConnectionBanner() {
  const { state, since } = useConnection();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (state !== 'reconnecting' && state !== 'connecting') return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [state]);
  // FT-13: CSDL (Neon ở xa) – hỏi 30 giây/lần khi realtime đang nối; Server cũ không có /system/health → bỏ qua.
  const [db, setDb] = useState<{ db: string; dbLatencyMs?: number } | null>(null);
  useEffect(() => {
    if (state !== 'connected') return;
    let alive = true;
    let unsupported = false;
    const poll = () => {
      if (unsupported) return;
      api
        .health()
        .then((h) => alive && setDb(h))
        .catch((e) => {
          const st: number | undefined = e?.response?.status;
          if (st === 404) unsupported = true;
          // Chỉ lỗi 5xx mới là dấu hiệu CSDL hỏng (vd. bộ lọc JWT không đọc được tài khoản). 401/403 (hết phiên) hay
          // rớt mạng không nói gì về CSDL → bỏ dòng báo, dòng "Mất kết nối" / đăng xuất đã lo phần đó.
          else if (alive) setDb(st != null && st >= 500 ? { db: 'DOWN' } : null);
        });
    };
    poll();
    const t = setInterval(poll, 30_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [state]);
  // Chập chờn < 5 giây (đổi Wi-Fi, Server khởi động lại nhanh) → không báo, tránh nhấp nháy.
  const stuck = (state === 'reconnecting' || state === 'connecting') && now - since > 5000;
  const dbNotice = state === 'connected' ? dbHealthNotice(db) : null;
  if (!stuck && !dbNotice) return null;
  if (!stuck && dbNotice) {
    return (
      <div className="flex h-8 shrink-0 items-center gap-2.5 border-b border-warn/30 bg-warn/[0.09] px-5 text-xs text-warn lg:px-7" role="status">
        <Database className="h-3.5 w-3.5" />
        <span className="font-medium">{dbNotice}</span>
      </div>
    );
  }
  const secs = Math.max(0, Math.round((now - since) / 1000));
  return (
    <div className="flex h-9 shrink-0 items-center gap-2.5 border-b border-crit/30 bg-crit/[0.08] px-5 text-xs text-crit lg:px-7" role="alert">
      <WifiOff className="h-3.5 w-3.5" />
      <span className="font-medium">Mất kết nối tới máy chủ</span>
      <span className="text-ink/70">
        <span className="num">{secs}</span> giây · tự thử lại mỗi 3 giây · số liệu trên màn hình đang dừng ở lúc mất kết nối
      </span>
      <button
        type="button"
        onClick={() => realtime.retryNow()}
        className="ml-auto inline-flex items-center gap-1.5 rounded-md border border-crit/40 px-2 py-0.5 font-medium hover:bg-crit/10"
      >
        <RotateCw className="h-3 w-3" />
        Thử lại ngay
      </button>
    </div>
  );
}

export default function AppShell() {
  const token = useAuth((s) => s.token)!;
  const mustChangePassword = useAuth((s) => s.mustChangePassword);
  const roomId = useComputers((s) => s.roomId);
  const roomsLoaded = useComputers((s) => s.roomsLoaded);
  const roomCount = useComputers((s) => s.rooms.length);
  const admin = isAdmin(useAuth((s) => s.user));
  const { pathname } = useLocation();
  // FT-09: nhớ trang đang mở (chỉ trang trên thanh bên – trang chi tiết có thể không còn tồn tại lần sau)
  useEffect(() => rememberPage(admin, pathname, navFor(admin).map((n) => n.to)), [admin, pathname]);
  const noRoom = noRoomState(pathname, admin, roomsLoaded, roomCount);
  const [collapsed, setCollapsed] = useState(() => loadSettings().sidebarCollapsed);
  const toggleCollapse = useCallback(() => {
    setCollapsed((c) => {
      saveSettings({ sidebarCollapsed: !c });
      return !c;
    });
  }, []);

  useEffect(() => {
    realtime.start(token);
    const offB = initBroadcastSync();
    return () => {
      offB();
      // Đăng xuất (bấm tay, token hết hạn, đổi Server...) khi đang phát → dừng phát, không để
      // màn hình đăng nhập bị phát tới cả phòng máy.
      void stopBroadcast(true);
      realtime.stop();
    };
  }, [token]);

  // v1.5: /auth/me + /rooms (đã lọc theo phân công) → phòng được phép, fallback lastRoomId, bộ lọc topic STOMP.
  // initRoomAccess: nơi duy nhất xử lý 403 ROOM_FORBIDDEN / STOMP ERROR (toast + tải lại).
  useEffect(() => {
    const offForbidden = initRoomAccess();
    const load = () => void refreshAccess();
    const off = realtime.onConnected(load);
    if (!realtime.isConnected) load();
    return () => {
      off();
      offForbidden();
    };
  }, []);

  // Cảnh báo tài nguyên (v1.3) → chuông thông báo ở mọi trang: sự kiện live + nạp cảnh báo đang mở khi đăng nhập
  // / kết nối lại (để chuông không trống sau khi mở lại app; khử trùng theo id trong alertStore).
  useEffect(() => {
    const off = realtime.subscribe('/topic/alerts', (e: ResourceAlertEvent) => useAlerts.getState().pushResource(e));
    let cancelled = false;
    const LIMIT = 100;
    const seed = () =>
      api
        .alerts({ status: 'OPEN', limit: LIMIT })
        .then((open) => !cancelled && useAlerts.getState().seedResource(open, open.length < LIMIT))
        .catch(() => {
          /* chuông vẫn nhận sự kiện live; thử lại ở lần kết nối sau */
        });
    const offConn = realtime.onConnected(seed);
    if (!realtime.isConnected) void seed();
    return () => {
      cancelled = true;
      off();
      offConn();
    };
  }, []);

  // v1.7: bộ từ hiển thị ("Môi trường sử dụng") – nạp khi đăng nhập và mỗi lần kết nối lại (quản trị viên có thể vừa đổi)
  useEffect(() => {
    const load = () =>
      void api
        .getTerminology()
        .then(setTerms)
        .catch(() => {
          /* Server cũ chưa có API → giữ bộ đang lưu / bộ Chung */
        });
    const off = realtime.onConnected(load);
    if (!realtime.isConnected) load();
    return off;
  }, []);

  // v1.7: sự kiện từng máy (Fail-safe, đã xem tin nhắn, lệnh tắt máy chờ / hủy; v1.12: USB) – 1 subscription cho cả app.
  useEffect(
    () =>
      realtime.subscribe('/topic/computers/events', (e: ComputerEvent) => {
        if (e.type === 'FAILSAFE') {
          const n = failSafeNotice(e);
          toast('warning', n.title, n.body);
        } else if (e.type === 'POWER_SCHEDULED') {
          applyPowerEvent(e.computerId, e.executeAt ? { action: e.action, executeAt: e.executeAt } : null);
        } else if (e.type === 'POWER_CANCELLED') {
          applyPowerEvent(e.computerId, null);
        } else if (e.type === 'MESSAGE_READ') {
          markRead(e.messageId, e.computerId);
        } else if (e.type === 'USB') {
          // v1.12: cắm thiết bị không phải bàn phím / chuột (WARN / CRIT) → thông báo nổi + chuông + huy hiệu thẻ máy
          if (useAlerts.getState().pushUsb(e)) {
            toast(e.severity === 'CRIT' ? 'error' : 'warning', usbNotice(e), e.severity === 'CRIT' ? 'Thiết bị mạng có thể dùng để vượt kiểm soát mạng của phòng.' : undefined);
          }
        }
        emitComputerEvent(e);
      }),
    [],
  );

  // v1.7: máy được gửi Wake-on-LAN trực tuyến lại → cập nhật bảng theo dõi
  useEffect(() => {
    const off = onStatusChange((e) => onWakeStatus(e.computerId, e.status));
    return () => void off();
  }, []);

  useRoomFeed(roomId);
  useExamWatcher(roomId);
  // v1.6: chế độ tập trung (F5) + buổi học (F4) của phòng đang xem – sống ở mọi trang (badge, banner).
  useRoomExtrasFeed(roomsLoaded ? roomId : null);
  // v1.11: tin nhắn 2 chiều & giơ tay của phòng đang xem (thẻ máy, nút Tin nhắn, bảng Cần hỗ trợ).
  // v1.22: tin nhắn tách theo người nhận – ADMIN có hội thoại RIÊNG với máy (Server chỉ trả tin của quản trị viên);
  // giơ tay vẫn là việc giảng dạy → ADMIN không nạp hàng chờ.
  useConversationFeed(roomsLoaded ? roomId : null, !admin);
  // v1.22: app giảng viên gửi ảnh màn hình máy mình cho quản trị viên (không cần LabAgent) – docs/03 Mục 7.9
  useStaffScreenUpload(!admin);

  return (
    <div className="flex h-full">
      <Sidebar collapsed={collapsed} onToggleCollapse={toggleCollapse} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Header />
        <ConnectionBanner />
        <BroadcastControl />
        <main id="main-scroll" className="relative min-h-0 flex-1 overflow-y-auto">
          {noRoom ? <NoRoomAssigned kind={noRoom} /> : <Outlet />}
        </main>
      </div>
      <AlertStack />
      <ClassroomActionHost />
      <ChangePasswordDialog open={mustChangePassword} forced onClose={() => {}} />
      {!mustChangePassword && <CommandPalette />}
      <MessagesDrawer />
      {/* v1.7: bảng theo dõi góc dưới trái (bật máy, đã xem tin nhắn) */}
      <div className="pointer-events-none fixed bottom-5 left-5 z-[55] flex flex-col gap-2.5">
        <WakeTracker />
        <MessageReceipts />
      </div>
    </div>
  );
}
