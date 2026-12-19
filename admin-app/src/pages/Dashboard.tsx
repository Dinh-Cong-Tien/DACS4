import { AppWindow, Cast, ChevronUp, ClipboardList, FileUp, Gauge, LayoutGrid, Lock, LogOut, Map as MapIcon, MessageSquareText, Monitor, MoreHorizontal, Power, RotateCcw, Search, Unlock, X, Zap } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useBroadcast } from '../store/broadcastStore';
import { Link, useSearchParams } from 'react-router-dom';
import type { CommandType, Computer, ComputerStatus } from '../api/types';
import { BroadcastButton, BroadcastSelectedButton, ShowcaseDialog } from '../components/BroadcastControl';
import { CommandDialog, MessageDialog, wakeComputers } from '../components/CommandDialogs';
import { openLaunch, openSendFile } from '../components/ClassroomActionDialogs';
import { AttentionQueue, revealComputer } from '../components/AttentionQueue';
import { AppScanBar } from '../components/AppScanBar';
import { groupByApp, loadWatchList, saveWatchList, watchHits } from '../lib/appWatch';
import { OnboardingTour } from '../components/OnboardingTour';
import { EmptyRoomGuide } from '../components/EmptyRoomGuide';
import { ComputerCard, MenuItem, isLockOn } from '../components/ComputerCard';
import { AppBlocksButton, FocusModeButton } from '../components/FocusMode';
import { ProcessModal } from '../components/ProcessModal';
import { SeatMap } from '../components/SeatMap';
import { SessionBanner } from '../components/SessionBanner';
import { RemoteDesktopModal } from '../components/RemoteDesktopModal';
import { Badge, Button, Callout, Empty, ErrorState, Page, PageHeader, Segmented, cx, useDismiss, type Tone } from '../components/ui';
import { useExamWatch } from '../hooks/useRoomFeed';
import { useNow } from '../hooks/useNow';
import { usePageVisible } from '../hooks/usePageVisible';
import { useThumbnailFeed } from '../hooks/useThumbnailFeed';
import { isRecentBlock } from '../lib/appPolicy';
import { idleMinutes, matchesComputerQuery } from '../lib/appNames';
import { activeUsbMark } from '../lib/usb';
import { EXAM_STATUS_LABEL } from '../lib/format';
import { loadSettings, saveSettings } from '../lib/settings';
import { useAlerts } from '../store/alertStore';
import { isAdmin, useAuth } from '../store/authStore';
import { useComputers } from '../store/computerStore';
import { useRoomExtras } from '../store/roomExtrasStore';
import { useTerms } from '../store/termsStore';
import { useThumbs } from '../store/thumbnailStore';
import { useHotkeys } from '../hooks/useHotkeys';
import { useRegisterCommands, type PaletteCommand } from '../store/commandRegistry';
import { columnsOf, nextIndex } from '../lib/gridNav';

/** v1.12: 'IDLE' = máy đang bật nhưng không thao tác ≥ 5 phút. */
type Filter = 'ALL' | ComputerStatus | 'IDLE';
const FILTERS: { key: Filter; label: string; tone: Tone }[] = [
  { key: 'ALL', label: 'Tất cả', tone: 'accent' },
  { key: 'ONLINE', label: 'Trực tuyến', tone: 'ok' },
  { key: 'LOCKED', label: 'Đang khóa', tone: 'warn' },
  { key: 'IN_EXAM', label: 'Đang thi', tone: 'info' },
  { key: 'OFFLINE', label: 'Ngoại tuyến', tone: 'muted' },
  { key: 'IDLE', label: 'Đang rảnh', tone: 'muted' },
];

export default function Dashboard() {
  const tm = useTerms();
  const admin = isAdmin(useAuth((s) => s.user));
  const { rooms, roomId, computers, order, loaded, loadError } = useComputers();
  const flashing = useAlerts((s) => s.flashing);
  const usbMarks = useAlerts((s) => s.usbMarks);
  const exam = useExamWatch((s) => s.exam);

  // FT-09: nhớ bộ lọc trạng thái giữa các lần mở app
  const [filter, setFilterState] = useState<Filter>(() => {
    const f = loadSettings().monitorFilter;
    return FILTERS.some((x) => x.key === f) ? (f as Filter) : 'ALL';
  });
  const setFilter = useCallback((f: Filter) => {
    setFilterState(f);
    saveSettings({ monitorFilter: f });
  }, []);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [remote, setRemote] = useState<Computer | null>(null);
  const [procOf, setProcOf] = useState<Computer | null>(null);
  const [cmd, setCmd] = useState<{ command: CommandType; targets: Computer[] } | null>(null);
  const [msgTargets, setMsgTargets] = useState<Computer[] | null>(null);
  const lastClicked = useRef<number | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  // FT-10: thẻ giữ điểm Tab của lưới
  const [focusId, setFocusId] = useState<number | null>(null);
  // Lưới giám sát màn hình (v1.2): bật mặc định, nhớ lựa chọn trong localStorage.
  const [screens, setScreens] = useState(() => loadSettings().showThumbnails);
  const setScreensMode = (on: boolean) => {
    setScreens(on);
    saveSettings({ showThumbnails: on });
  };
  // v1.7: cửa sổ bị ẩn / thu nhỏ > 10 s → tạm dừng lưới màn hình (Server báo các máy ngừng chụp), hiện lại → chạy lại.
  const pageVisible = usePageVisible();
  useThumbnailFeed(roomId, screens && pageVisible);
  // v1.6 F2: "Lưới" thẻ máy hoặc "Sơ đồ phòng" (nhớ trong settings).
  const [view, setViewState] = useState(() => loadSettings().monitorView);
  const setView = (v: 'grid' | 'map') => {
    setViewState(v);
    saveSettings({ monitorView: v });
    if (v === 'map') {
      // Sơ đồ luôn hiện mọi máy → bỏ bộ lọc ẩn để "Chọn tất cả" không chọn theo bộ lọc cũ.
      setFilter('ALL');
      setQuery('');
    }
  };
  // Liên kết từ trang Tổng quan: /monitor?status=OFFLINE → mở Lưới và lọc sẵn theo trạng thái, rồi xóa tham số khỏi URL.
  const [params, setParams] = useSearchParams();
  const statusParam = params.get('status');
  useEffect(() => {
    if (!statusParam) return;
    const f = FILTERS.find((x) => x.key === statusParam)?.key;
    if (f) {
      // Lọc tạm theo liên kết – không ghi đè bộ lọc đã nhớ (FT-09), lần mở app sau vẫn về bộ lọc người dùng chọn
      setViewState('grid');
      setFilterState(f);
      setQuery('');
    }
    setParams({}, { replace: true });
  }, [statusParam, setParams]);
  const [showcaseOf, setShowcaseOf] = useState<Computer | null>(null);
  const lastBlockAt = useRoomExtras((s) => s.lastBlockAt);
  const now = useNow(30_000);

  const room = rooms.find((r) => r.id === roomId);
  const all = useMemo(() => order.map((id) => computers[id]).filter(Boolean), [order, computers]);

  const counts = useMemo(() => {
    const c: Record<Filter, number> = { ALL: all.length, ONLINE: 0, LOCKED: 0, IN_EXAM: 0, OFFLINE: 0, IDLE: 0 };
    for (const x of all) {
      c[x.status]++;
      if (idleMinutes(x) != null) c.IDLE++;
    }
    return c;
  }, [all]);

  const avgCpu = useMemo(() => {
    const on = all.filter((c) => c.latestMetrics);
    return on.length ? on.reduce((a, c) => a + c.latestMetrics!.cpuPercent, 0) / on.length : null;
  }, [all]);
  const activityRow = useMemo(() => all.some((c) => c.status !== 'OFFLINE' && !!c.activeApp), [all]);
  const hot = useMemo(() => all.filter((c) => (c.latestMetrics?.cpuPercent ?? 0) > 85).length, [all]);

  // v1.22 – Quét nhanh: ứng dụng cần để ý + gom máy theo ứng dụng đang dùng (lọc lưới theo 1 nhóm)
  const [watchList, setWatchListState] = useState<string[]>(() => loadWatchList());
  const setWatchList = useCallback((l: string[]) => {
    setWatchListState(l);
    saveWatchList(l);
  }, []);
  const appHits = useMemo(() => watchHits(all, watchList), [all, watchList]);
  const appGroups = useMemo(() => groupByApp(all, appHits), [all, appHits]);
  const [appFilter, setAppFilter] = useState<string | null>(null);
  const appIds = useMemo(() => {
    const g = appFilter ? appGroups.find((x) => x.label === appFilter) : undefined;
    return g ? new Set(g.ids) : null;
  }, [appFilter, appGroups]);

  const visible = useMemo(() => {
    // v1.12: tìm cả theo tên ứng dụng / tiêu đề cửa sổ đang dùng
    return all.filter(
      (c) =>
        (filter === 'ALL' || (filter === 'IDLE' ? idleMinutes(c) != null : c.status === filter)) &&
        matchesComputerQuery(c, query) &&
        (!appFilter || (appIds?.has(c.id) ?? false)),
    );
  }, [all, filter, query, appFilter, appIds]);

  // Đổi phòng → bỏ chọn (ID của phòng cũ không còn ý nghĩa). v1.5: phòng bị thu hồi → accessSync chuyển phòng
  // → đóng luôn Remote / tiến trình của máy phòng cũ.
  useEffect(() => {
    setSelected(new Set());
    lastClicked.current = null;
    setRemote(null);
    setProcOf(null);
    setShowcaseOf(null);
    setAppFilter(null);
  }, [roomId]);

  // toggle ổn định (không phụ thuộc `visible`) để memo(ComputerCard) không re-render cả 50 thẻ mỗi khung hình
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const toggle = useCallback((id: number, shift: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (shift && lastClicked.current != null) {
        const ids = visibleRef.current.map((c) => c.id);
        const a = ids.indexOf(lastClicked.current);
        const b = ids.indexOf(id);
        if (a >= 0 && b >= 0) {
          for (const x of ids.slice(Math.min(a, b), Math.max(a, b) + 1)) next.add(x);
          return next;
        }
      }
      if (next.has(id)) next.delete(id);
      else next.add(id);
      lastClicked.current = id;
      return next;
    });
  }, []);

  const onLockToggle = useCallback(
    (c: Computer) => setCmd({ command: isLockOn(c) ? 'UNLOCK_SCREEN' : 'LOCK_SCREEN', targets: [c] }),
    [],
  );
  const onMessage = useCallback((c: Computer) => setMsgTargets([c]), []);
  const onCommand = useCallback((c: Computer, command: CommandType) => setCmd({ command, targets: [c] }), []);
  const onWake = useCallback((c: Computer) => void wakeComputers([c]), []);
  const [waking, setWaking] = useState(false);
  const [pickSource, setPickSource] = useState(false);
  const broadcastBusy = useBroadcast((s) => s.phase !== 'idle');
  const onShowcase = useCallback((c: Computer) => setShowcaseOf(c), []);
  const handlers = useMemo(
    () => ({ onRemote: setRemote, onLockToggle, onProcesses: setProcOf, onMessage, onCommand, onWake, onShowcase: admin ? undefined : onShowcase }),
    [admin, onLockToggle, onMessage, onCommand, onWake, onShowcase],
  );

  // Esc bỏ chọn nhanh (khi không có hộp thoại / menu nào đang mở – các thành phần đó tự xử lý Esc).
  const anyDialog = !!(remote || procOf || cmd || msgTargets || showcaseOf);
  useEffect(() => {
    if (!selected.size || anyDialog) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const t = e.target instanceof Element ? e.target : null;
      if (t?.closest('[role=dialog],input,textarea,select') || document.querySelector('[role=menu],[role=dialog]')) return;
      setSelected(new Set());
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected.size, anyDialog]);

  const selectedList = all.filter((c) => selected.has(c.id));
  const selectedOffline = selectedList.filter((c) => c.status === 'OFFLINE');
  const allVisibleSelected = visible.length > 0 && visible.every((c) => selected.has(c.id));
  const online = counts.ALL - counts.OFFLINE;
  const tabId = focusId != null && visible.some((v) => v.id === focusId) ? focusId : (visible[0]?.id ?? null);

  // FT-05: phím tắt + lệnh trong bảng Ctrl+K. L/U/M áp cho máy đang chọn; 1–6 đổi bộ lọc; / tìm máy.
  const selectAllVisible = () => setSelected(new Set(visible.map((c) => c.id)));
  const pickFilter = (f: Filter) => {
    setView('grid');
    setFilter(f);
  };
  const hotkeys: Record<string, () => void> = {
    l: () => selectedList.length && setCmd({ command: 'LOCK_SCREEN', targets: selectedList }),
    u: () => selectedList.length && setCmd({ command: 'UNLOCK_SCREEN', targets: selectedList }),
    m: () => selectedList.length && setMsgTargets(selectedList),
    a: selectAllVisible,
    '/': () => {
      setView('grid');
      setTimeout(() => searchRef.current?.focus(), 0);
    },
  };
  FILTERS.forEach((f, i) => (hotkeys[String(i + 1)] = () => pickFilter(f.key)));
  useHotkeys(hotkeys, !anyDialog);
  const none = !selectedList.length;
  const paletteCmds: PaletteCommand[] = [
    { id: 'pc:lock', label: `Khóa máy đang chọn${none ? '' : ` (${selectedList.length})`}`, group: 'Phòng máy', keys: 'L', disabled: none, run: hotkeys.l },
    { id: 'pc:unlock', label: `Mở khóa máy đang chọn${none ? '' : ` (${selectedList.length})`}`, group: 'Phòng máy', keys: 'U', disabled: none, run: hotkeys.u },
    { id: 'pc:msg', label: 'Gửi tin nhắn tới máy đang chọn', group: 'Phòng máy', keys: 'M', disabled: none, run: hotkeys.m },
    { id: 'pc:all', label: 'Chọn tất cả máy đang hiển thị', group: 'Phòng máy', keys: 'A', run: selectAllVisible },
    { id: 'pc:none', label: 'Bỏ chọn', group: 'Phòng máy', keys: 'Esc', disabled: none, run: () => setSelected(new Set()) },
    { id: 'pc:lockall', label: 'Khóa cả phòng', group: 'Phòng máy', keywords: 'tat ca', disabled: !online, run: () => setCmd({ command: 'LOCK_SCREEN', targets: all }) },
    { id: 'pc:unlockall', label: 'Mở khóa cả phòng', group: 'Phòng máy', keywords: 'tat ca', disabled: !counts.LOCKED, run: () => setCmd({ command: 'UNLOCK_SCREEN', targets: all }) },
    { id: 'pc:search', label: 'Tìm máy', group: 'Phòng máy', keys: '/', run: hotkeys['/'] },
    ...FILTERS.map((f, i) => ({ id: `pc:f:${f.key}`, label: `Lọc: ${f.label}`, group: 'Bộ lọc', keys: String(i + 1), run: () => pickFilter(f.key) })),
    { id: 'pc:view', label: view === 'grid' ? 'Chuyển sang Sơ đồ phòng' : 'Chuyển sang Lưới', group: 'Hiển thị', run: () => setView(view === 'grid' ? 'map' : 'grid') },
    { id: 'pc:screens', label: screens ? 'Ẩn ảnh màn hình (chỉ số)' : 'Hiện ảnh màn hình', group: 'Hiển thị', run: () => setScreensMode(!screens) },
  ];
  useRegisterCommands('monitor', paletteCmds);

  return (
    <Page wide>
      <PageHeader
        title={room?.roomName ?? 'Giám sát phòng máy'}
        subtitle={
          room ? (
            <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <span>
                Mạng <span className="num text-ink/85">{room.ipSubnet || '—'}</span>
              </span>
              <span className="text-line-strong">·</span>
              <span className="inline-flex items-center gap-1.5" title="Gồm máy trực tuyến, đang khóa và đang thi">
                <span className={cx('h-1.5 w-1.5 rounded-full', online ? 'bg-ok' : 'bg-muted/60')} />
                <span className="num text-ink/85">
                  {online}/{counts.ALL}
                </span>{' '}
                máy đang kết nối
              </span>
              {avgCpu != null && (
                <>
                  <span className="text-line-strong">·</span>
                  <span>
                    CPU trung bình <span className="num text-ink/85">{Math.round(avgCpu)}%</span>
                  </span>
                </>
              )}
              {hot > 0 && (
                <Badge tone="crit" size="sm" title="Số máy có mức sử dụng CPU trên 85% (thanh CPU màu đỏ trên thẻ máy)">
                  <span className="num">{hot}</span> máy CPU trên 85%
                </Badge>
              )}
            </span>
          ) : loaded ? (
            'Chưa chọn phòng máy'
          ) : (
            'Đang tải...'
          )
        }
        actions={
          admin ? (
            <>
              <Button
                icon={<Zap className="h-4 w-4" />}
                loading={waking}
                disabled={!counts.OFFLINE}
                onClick={async () => {
                  setWaking(true);
                  await wakeComputers(all.filter((c) => c.status === 'OFFLINE'));
                  setWaking(false);
                }}
              >
                Bật cả phòng{counts.OFFLINE ? ` (${counts.OFFLINE})` : ''}
              </Button>
              {/* UX-04: lệnh phá hủy cả phòng không đứng ngang hàng nút thường – gom vào menu, màu đỏ */}
              <RoomPowerMenu disabled={!online} onCommand={(command) => setCmd({ command, targets: all })} />
              {/* Kiểm soát ứng dụng (app policy) = thao tác giảng dạy → ADMIN chỉ xem nhật ký chặn. */}
              <AppBlocksButton />
            </>
          ) : (
            <>
              <BroadcastButton />
              <FocusModeButton />
              <AppBlocksButton />
            </>
          )
        }
      />

      {!admin && <SessionBanner />}
      {/* FT-15: hướng dẫn lần đầu (giảng viên, khi phòng đã có máy) */}
      {!admin && <OnboardingTour ready={loaded && all.length > 0 && view === 'grid'} />}

      {!admin && exam && (
        <Callout
          tone="info"
          icon={<ClipboardList />}
          className="mb-4"
          action={
            <Link to={`/exams/${exam.id}`} className="link text-sm">
              Mở bảng theo dõi →
            </Link>
          }
        >
          {tm.Exam} <b className="font-semibold text-ink">“{exam.title}”</b> – {EXAM_STATUS_LABEL[exam.status].toLowerCase()}. Vi phạm sẽ được báo bằng còi và thẻ máy
          nhấp nháy đỏ.
        </Callout>
      )}

      {/* FT-03: hàng đợi Cần chú ý – vi phạm, giơ tay, USB, máy rớt mạng khi đang thi/học, tài nguyên, tin chưa đọc */}
      <AttentionQueue
        admin={admin}
        apps={appHits}
        onRemote={setRemote}
        onShowOffline={() => {
          setViewState('grid');
          setFilterState('OFFLINE');
          setQuery('');
        }}
        onReveal={(id) => {
          // Thẻ đang bị ẩn (bộ lọc / tìm kiếm / Sơ đồ phòng) → hiện lại toàn bộ lưới rồi mới cuộn tới
          if (view === 'grid' && visible.some((c) => c.id === id)) return revealComputer(id);
          setViewState('grid');
          setFilterState('ALL');
          setQuery('');
          setAppFilter(null);
          setTimeout(() => revealComputer(id), 80);
        }}
      />

      {/* Thanh công cụ (UX-03): [tìm kiếm · lọc trạng thái] | [kiểu xem phòng · kiểu thẻ] */}
      <div className="mb-4 flex flex-wrap items-center gap-2 lg:flex-nowrap">
        {view === 'grid' && (
        <>
        <div className="relative w-full min-w-[9rem] sm:w-auto sm:max-w-xs sm:flex-1 sm:basis-40">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
          <input
            ref={searchRef}
            className={cx('field pl-8', query && 'pr-8')}
            placeholder="Tìm máy, IP, ứng dụng"
            title="Tìm máy (phím /)"
            aria-label="Tìm máy theo tên, địa chỉ IP hoặc ứng dụng đang dùng"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && query && (e.stopPropagation(), setQuery(''))}
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-1.5 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-md text-muted hover:bg-surface3 hover:text-ink"
              title="Xóa từ khóa (Esc)"
              aria-label="Xóa từ khóa tìm kiếm"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <Segmented
          className="min-w-0"
          label="Lọc theo trạng thái"
          value={filter}
          onChange={setFilter}
          items={FILTERS.map((f, i) => ({ key: f.key, label: f.label, count: counts[f.key], tone: f.tone, title: `${f.key === 'ALL' ? 'Hiện mọi máy trong phòng' : f.key === 'IDLE' ? 'Chỉ hiện máy không có thao tác bàn phím / chuột từ 5 phút trở lên' : `Chỉ hiện máy ${f.label.toLowerCase()}`} (phím ${i + 1})` }))}
        />
        </>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <Segmented
            iconOnly
            label="Kiểu hiển thị phòng"
            value={view}
            onChange={setView}
            items={[
              { key: 'grid', label: 'Lưới', icon: <LayoutGrid />, title: 'Thẻ máy dạng lưới' },
              { key: 'map', label: 'Sơ đồ phòng', icon: <MapIcon />, title: 'Vị trí máy theo chỗ ngồi thật trong phòng' },
            ]}
          />
          <CardModeSwitch screens={screens} onChange={setScreensMode} />
        </div>
      </div>

      {/* UX-03: dòng trạng thái – số máy đang hiện, chọn tất cả, băng thông ảnh (thông tin phụ, tách khỏi thanh công cụ) */}
      {loaded && all.length > 0 && view === 'grid' && (
        <div className="-mt-2 mb-3 flex items-center gap-3 text-xs text-muted">
          <label
            data-tour="select"
            className={cx('flex items-center gap-2 whitespace-nowrap text-xs font-medium text-muted', visible.length ? 'cursor-pointer hover:text-ink' : 'cursor-not-allowed opacity-50')}
            title={visible.length ? 'Chọn tất cả máy đang hiển thị (giữ Shift khi tích để chọn một dải máy)' : 'Không có máy nào để chọn'}
          >
            <input
              type="checkbox"
              disabled={!visible.length}
              checked={allVisibleSelected}
              onChange={() =>
                setSelected((prev) => {
                  const next = new Set(prev);
                  if (allVisibleSelected) visible.forEach((c) => next.delete(c.id));
                  else visible.forEach((c) => next.add(c.id));
                  return next;
                })
              }
            />
            Chọn tất cả {filter !== 'ALL' || query || appFilter ? 'đang hiển thị' : ''}
          </label>
          <span className="num">
            {visible.length === all.length ? `${all.length} máy` : `${visible.length} / ${all.length} máy`}
          </span>
        </div>
      )}

      {/* v1.22 – Quét nhanh: máy đang dùng ứng dụng gì (bấm 1 nhóm để lọc lưới) + ứng dụng cần để ý */}
      {loaded && view === 'grid' && activityRow && (
        <AppScanBar
          groups={appGroups}
          active={appIds ? appFilter : null}
          onPick={setAppFilter}
          watchCount={appHits.size}
          watchList={watchList}
          onWatchChange={setWatchList}
        />
      )}

      {/* Grid */}
      {loadError && !loaded ? (
        <div className="card">
          <ErrorState title="Không tải được danh sách máy" message={`${loadError} Danh sách sẽ tự tải lại khi kết nối được máy chủ.`} />
        </div>
      ) : !loaded ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-4">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="skeleton h-[200px] rounded-xl" />
          ))}
        </div>
      ) : !all.length ? (
        <EmptyRoomGuide roomName={room?.roomName} />
      ) : view === 'map' && room ? (
        <SeatMap
          key={room.id}
          room={room}
          computers={computers}
          order={order}
          admin={admin}
          selected={selected}
          onToggle={toggle}
          handlers={handlers}
          showThumbs={screens}
        />
      ) : !visible.length ? (
        <div className="card">
          <Empty
            icon={<Search />}
            title={query.trim() ? `Không tìm thấy máy khớp “${query.trim()}”` : `Không có máy nào ${FILTERS.find((f) => f.key === filter)?.label.toLowerCase()}`}
            action={
              <Button
                size="sm"
                onClick={() => {
                  setFilter('ALL');
                  setQuery('');
                  setAppFilter(null);
                }}
              >
                Hiện tất cả máy
              </Button>
            }
          >
            {query.trim() ? 'Kiểm tra lại tên máy, địa chỉ IP hoặc tên ứng dụng.' : 'Trạng thái máy cập nhật trực tiếp – danh sách sẽ tự thay đổi khi có máy chuyển trạng thái.'}
          </Empty>
        </div>
      ) : (
        <div
          data-tour="grid"
          role="group"
          aria-label="Lưới máy – dùng phím mũi tên để di chuyển, Space để chọn, Enter để điều khiển"
          onFocus={(e) => {
            const id = Number((e.target as HTMLElement).dataset?.computerId);
            if (id) setFocusId(id);
          }}
          onKeyDown={(e) => {
            const el = e.target as HTMLElement;
            if (!el.dataset?.computerId) return;
            const cards = Array.from(e.currentTarget.querySelectorAll<HTMLElement>(':scope > [data-computer-id]'));
            const idx = cards.indexOf(el);
            const to = nextIndex(e.key, idx, cards.length, columnsOf(cards.map((c) => c.getBoundingClientRect().top)));
            if (to == null || to === idx) return;
            e.preventDefault();
            cards[to].focus();
          }}
          className={cx(
            'grid gap-3 pb-6',
            // Có ảnh màn hình → thẻ rộng hơn để nhìn rõ (≈ 4 cột ở 1440 px, 6 cột ở 1920 px).
            // Thẻ máy ngoại tuyến (không có ảnh) giữ chiều cao tự nhiên, không bị kéo dãn theo thẻ có ảnh cùng hàng
            screens ? 'grid-cols-[repeat(auto-fill,minmax(250px,1fr))] items-start' : 'grid-cols-[repeat(auto-fill,minmax(240px,1fr))]',
          )}
        >
          {visible.map((c) => (
            <ComputerCard
              key={c.id}
              c={c}
              admin={admin}
              selected={selected.has(c.id)}
              violation={!!flashing[c.id]}
              showScreen={screens}
              onToggle={toggle}
              onRemote={setRemote}
              onLockToggle={onLockToggle}
              onProcesses={setProcOf}
              onMessage={onMessage}
              onCommand={onCommand}
              onWake={onWake}
              onShowcase={admin ? undefined : onShowcase}
              blocked={isRecentBlock(lastBlockAt[c.id], now)}
              usb={activeUsbMark(usbMarks[c.id], now)}
              activityRow={activityRow}
              tabStop={tabId === c.id}
            />
          ))}
        </div>
      )}

      {/* Thanh hành động hàng loạt – thanh công cụ ngang trọn chiều rộng, dính đáy vùng cuộn */}
      {selected.size > 0 && (
        <div className="sticky bottom-0 z-30 -mx-5 -mb-5 animate-fadeIn border-t border-line-strong/70 bg-surface/95 px-5 py-2.5 shadow-[0_-8px_24px_-12px_rgba(0,0,0,0.45)] backdrop-blur lg:-mx-7 lg:-mb-6 lg:px-7" role="toolbar" aria-label="Thao tác với máy đã chọn">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-muted">
              Đã chọn <b className="num text-ink">{selected.size}</b> máy
            </span>
            <button onClick={() => setSelected(new Set())} className="link mr-auto text-xs" title="Bỏ chọn (Esc)">
              Bỏ chọn
            </button>
            {!admin && (
              <BroadcastSelectedButton
                hideButton
                open={pickSource}
                onOpenChange={setPickSource}
                computerIds={selectedList.map((c) => c.id)}
                onStarted={() => setSelected(new Set())}
              />
            )}
            <Button size="sm" variant="primary" title="Khóa máy đang chọn (phím L)" icon={<Lock className="h-3.5 w-3.5" />} onClick={() => setCmd({ command: 'LOCK_SCREEN', targets: selectedList })}>
              Khóa
            </Button>
            <Button size="sm" title="Mở khóa máy đang chọn (phím U)" icon={<Unlock className="h-3.5 w-3.5" />} onClick={() => setCmd({ command: 'UNLOCK_SCREEN', targets: selectedList })}>
              Mở khóa
            </Button>
            <Button size="sm" title="Gửi tin nhắn tới máy đang chọn (phím M)" icon={<MessageSquareText className="h-3.5 w-3.5" />} onClick={() => setMsgTargets(selectedList)}>
              Gửi tin nhắn
            </Button>
            {/* Hick: chỉ 3 thao tác hay dùng nằm ngoài; phần còn lại (ít dùng / nguy hiểm) gom vào "Thêm". */}
            <BulkMoreMenu
              admin={admin}
              waking={waking}
              offlineCount={selectedOffline.length}
              onLaunch={() => openLaunch(selectedList)}
              onSendFile={() => openSendFile(selectedList)}
              onWake={async () => {
                setWaking(true);
                await wakeComputers(selectedOffline);
                setWaking(false);
              }}
              onCommand={(command) => setCmd({ command, targets: selectedList })}
              onBroadcast={admin ? undefined : () => setPickSource(true)}
              broadcastBusy={broadcastBusy}
            />
          </div>
        </div>
      )}

      {remote && <RemoteDesktopModal computer={remote} onClose={() => setRemote(null)} />}
      <ProcessModal computer={procOf} onClose={() => setProcOf(null)} />
      <ShowcaseDialog computer={showcaseOf ? { ...showcaseOf, roomId: showcaseOf.roomId ?? roomId ?? undefined } : null} onClose={() => setShowcaseOf(null)} />
      <CommandDialog
        command={cmd?.command ?? null}
        targets={cmd?.targets ?? []}
        onClose={() => setCmd(null)}
        onDone={() => cmd && cmd.targets.length > 1 && setSelected(new Set())}
      />
      <MessageDialog
        targets={msgTargets}
        onClose={() => setMsgTargets(null)}
        onDone={() => msgTargets && msgTargets.length > 1 && setSelected(new Set())}
      />
    </Page>
  );
}

/** Thanh hàng loạt: menu "Thêm" (mở lên trên vì thanh dính đáy màn hình). */
function BulkMoreMenu({
  admin,
  waking,
  offlineCount,
  onLaunch,
  onSendFile,
  onWake,
  onCommand,
  onBroadcast,
  broadcastBusy,
}: {
  onBroadcast?: () => void;
  broadcastBusy?: boolean;
  admin: boolean;
  waking: boolean;
  offlineCount: number;
  onLaunch: () => void;
  onSendFile: () => void;
  onWake: () => void;
  onCommand: (c: CommandType) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);
  const pick = (fn: () => void) => () => {
    close();
    fn();
  };
  return (
    <div ref={ref} className="relative">
      <Button
        size="sm"
        variant="ghost"
        icon={<MoreHorizontal className="h-3.5 w-3.5" />}
        loading={waking}
        aria-haspopup="menu"
        aria-expanded={open}
        title="Mở web / chương trình, gửi file, bật máy, đăng xuất, khởi động lại, tắt máy"
        onClick={() => setOpen((x) => !x)}
      >
        Thêm <ChevronUp className={cx('h-3.5 w-3.5 transition-transform', !open && 'rotate-180')} />
      </Button>
      {open && (
        <div className="card absolute bottom-full right-0 z-40 mb-2 w-64 animate-fadeIn p-1 shadow-pop" role="menu">
          <MenuGroup>Nội dung</MenuGroup>
          {onBroadcast && (
            <MenuItem
              icon={<Cast />}
              disabled={broadcastBusy}
              onClick={pick(onBroadcast)}
              title={broadcastBusy ? 'Đang trình chiếu – dừng phiên hiện tại trước' : 'Chiếu màn hình của bạn lên các máy đã chọn'}
            >
              Trình chiếu
            </MenuItem>
          )}
          <MenuItem icon={<AppWindow />} onClick={pick(onLaunch)} title="Mở trang web hoặc chạy chương trình trên các máy đã chọn">
            Mở web / chương trình
          </MenuItem>
          <MenuItem icon={<FileUp />} onClick={pick(onSendFile)} title="Gửi 1 file tới các máy đã chọn (lưu vào Desktop\TaiLieu)">
            Gửi file
          </MenuItem>
          <MenuGroup>Máy ngoại tuyến</MenuGroup>
          <MenuItem
            icon={<Zap />}
            disabled={!offlineCount}
            onClick={pick(onWake)}
            title={offlineCount ? `Bật máy (Wake-on-LAN): gửi gói tới ${offlineCount} máy ngoại tuyến` : 'Không có máy ngoại tuyến nào trong các máy đã chọn'}
          >
            Bật máy{offlineCount ? ` · ${offlineCount}` : ''}
          </MenuItem>
          {/* Đăng xuất tách khỏi Bật máy (dễ bấm nhầm) – nhóm riêng cùng các lệnh làm gián đoạn, luôn qua hộp xác nhận */}
          <MenuGroup>Phiên Windows &amp; nguồn điện</MenuGroup>
          <MenuItem icon={<LogOut />} danger onClick={pick(() => onCommand('LOGOFF'))} title="Đăng xuất phiên Windows (máy vẫn bật) – sẽ hỏi xác nhận">
            Đăng xuất Windows…
          </MenuItem>
          {admin && (
            <>
              <MenuItem icon={<RotateCcw />} danger onClick={pick(() => onCommand('REBOOT'))}>
                Khởi động lại…
              </MenuItem>
              <MenuItem icon={<Power />} danger onClick={pick(() => onCommand('SHUTDOWN'))}>
                Tắt máy…
              </MenuItem>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function RoomPowerMenu({ disabled, onCommand }: { disabled: boolean; onCommand: (c: CommandType) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);
  return (
    <div ref={ref} className="relative">
      <Button
        icon={<Power className="h-4 w-4" />}
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        title={disabled ? 'Không có máy nào đang bật' : 'Khởi động lại hoặc tắt mọi máy trong phòng'}
        onClick={() => setOpen((x) => !x)}
      >
        Nguồn cả phòng <ChevronUp className={cx('h-3.5 w-3.5 transition-transform', !open && 'rotate-180')} />
      </Button>
      {open && (
        <div className="card absolute right-0 top-full z-40 mt-1 w-56 animate-fadeIn p-1 shadow-pop" role="menu">
          <MenuItem icon={<RotateCcw />} danger onClick={() => (close(), onCommand('REBOOT'))}>
            Khởi động lại cả phòng
          </MenuItem>
          <MenuItem icon={<Power />} danger onClick={() => (close(), onCommand('SHUTDOWN'))}>
            Tắt cả phòng
          </MenuItem>
        </div>
      )}
    </div>
  );
}

function MenuGroup({ children }: { children: ReactNode }) {
  return <div className="px-2.5 pb-1 pt-2 text-2xs font-semibold uppercase tracking-wide text-muted first:pt-1">{children}</div>;
}

/** v1.7: băng thông lưới màn hình (component riêng: cập nhật mỗi giây mà không render lại cả lưới thẻ máy). */
/** Màn hình / Chỉ số. Băng thông ảnh thu nhỏ nằm trong tooltip (thông tin kỹ thuật, không chiếm chỗ trên thanh công cụ). */
function CardModeSwitch({ screens, onChange }: { screens: boolean; onChange: (on: boolean) => void }) {
  const kbps = useThumbs((s) => s.kbps);
  return (
    <Segmented
      iconOnly
      label="Kiểu hiển thị thẻ máy"
      value={screens ? 'screen' : 'metrics'}
      onChange={(k) => onChange(k === 'screen')}
      items={[
        {
          key: 'screen',
          label: 'Màn hình',
          icon: <Monitor />,
          title: `Màn hình: ảnh thu nhỏ của từng máy (tự giãn nhịp chụp khi phòng đông máy, tạm dừng khi cửa sổ bị ẩn)${screens ? `
Đang nhận ≈ ${kbps} KB/s` : ''}`,
        },
        { key: 'metrics', label: 'Chỉ số', icon: <Gauge />, title: 'Chỉ số: CPU, RAM, ổ đĩa (không nhận ảnh màn hình)' },
      ]}
    />
  );
}
