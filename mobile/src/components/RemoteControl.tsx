// Điều khiển máy trạm toàn màn hình từ điện thoại (docs/03 Mục 2.6 + /app/remote/{id}/input).
//
// 2 chế độ:
//  • Bàn di chuột (mặc định – như touchpad laptop): rê 1 ngón = di con trỏ · chạm = click · chạm 2 ngón = chuột phải
//  • Chạm trực tiếp: chạm vào đâu click vào đó
// Chung: nhấn giữ rồi kéo = kéo thả (bôi chữ, kéo cửa sổ) · nhấn giữ rồi thả = chuột phải · 2 ngón vuốt = cuộn.
// Kéo thả CHỈ bắt đầu sau khi nhấn giữ → chạm / rê bình thường không bao giờ vô tình bôi chữ.
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import * as ScreenOrientation from 'expo-screen-orientation';
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { realtime } from '../api/realtime';
import {
  chord,
  click,
  diffEvents,
  fingerSpeed,
  moveCursor,
  pickDiffBase,
  pointerGain,
  toNorm,
  viewRect,
  wheelSteps,
  type InputEvent,
  type MouseSpeed,
} from '../lib/remoteInput';
import { getItem, setItem } from '../lib/storage';
import { FrameImage } from './FrameImage';
import { C } from './theme';
import { NEXT_QUALITY, QUALITY_LABEL, type QualityMode } from './useRemoteStream';

type Mode = 'touchpad' | 'direct';
type Pt = { x: number; y: number };

const LONG_PRESS_MS = 450;
// v1.19: = LONG_PRESS_MS – trước đây 350 → chạm giữ 350–450 ms (không rê) không ra click trái cũng không ra chuột phải
const TAP_MAX_MS = LONG_PRESS_MS;
/** Ngón xê dịch dưới ngưỡng này vẫn tính là chạm (ngón người luôn rung nhẹ). */
const SLOP: Record<Mode, number> = { touchpad: 8, direct: 14 };
const MOVE_EVERY_MS = 33; // ~30 lần/giây là đủ mượt, không làm nghẽn mạng
const ZOOMS = [1, 2, 3];
const MODE_KEY = 'labmaster.remoteMode';
const SPEED_KEY = 'labmaster.remoteSpeed';

const KEYS: { label: string; events: () => InputEvent[] }[] = [
  { label: 'Esc', events: () => chord('Escape') },
  { label: 'Tab', events: () => chord('Tab') },
  { label: 'Enter', events: () => chord('Enter') },
  { label: '⌫', events: () => chord('Backspace') },
  { label: 'Del', events: () => chord('Delete') },
  { label: '←', events: () => chord('ArrowLeft') },
  { label: '↑', events: () => chord('ArrowUp') },
  { label: '↓', events: () => chord('ArrowDown') },
  { label: '→', events: () => chord('ArrowRight') },
  { label: 'Ctrl+C', events: () => chord('ControlLeft', 'KeyC') },
  { label: 'Ctrl+V', events: () => chord('ControlLeft', 'KeyV') },
  { label: 'Ctrl+X', events: () => chord('ControlLeft', 'KeyX') },
  { label: 'Ctrl+Z', events: () => chord('ControlLeft', 'KeyZ') },
  { label: 'Ctrl+A', events: () => chord('ControlLeft', 'KeyA') },
  { label: 'Ctrl+S', events: () => chord('ControlLeft', 'KeyS') },
  { label: 'Alt+Tab', events: () => chord('AltLeft', 'Tab') },
  { label: 'Alt+F4', events: () => chord('AltLeft', 'F4') },
  { label: 'F5', events: () => chord('F5') },
  { label: 'Home', events: () => chord('Home') },
  { label: 'End', events: () => chord('End') },
  { label: 'PgUp', events: () => chord('PageUp') },
  { label: 'PgDn', events: () => chord('PageDown') },
];

const SPEED_LABEL: Record<MouseSpeed, string> = { slow: 'Chậm', normal: 'Vừa', fast: 'Nhanh' };
const NEXT_SPEED: Record<MouseSpeed, MouseSpeed> = { slow: 'normal', normal: 'fast', fast: 'slow' };

const buzz = () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);

export function RemoteControl({
  visible,
  computerId,
  name,
  frame,
  imgSize: img,
  fps,
  rttMs,
  quality,
  onQuality,
  onFrameShown,
  onClose,
}: {
  visible: boolean;
  computerId: number;
  name: string;
  frame: string | null;
  /** Kích thước khung hình máy trạm (đọc từ header JPEG) – để quy đổi điểm chạm đúng vùng ảnh. */
  imgSize: { w: number; h: number } | null;
  fps: number;
  rttMs: number | null;
  quality: QualityMode;
  onQuality: (m: QualityMode) => void;
  onFrameShown: () => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [mode, setMode] = useState<Mode>('touchpad');
  const [speed, setSpeed] = useState<MouseSpeed>('normal');
  const [zoom, setZoom] = useState(1);
  const [focus, setFocus] = useState<Pt>({ x: 0.5, y: 0.5 }); // tâm vùng nhìn khi phóng to (chế độ chạm trực tiếp)
  const [cursor, setCursor] = useState<Pt>({ x: 0.5, y: 0.5 }); // vị trí chuột trên máy trạm (0–1)
  const [drag, setDrag] = useState<'off' | 'armed' | 'on'>('off');
  const [flash, setFlash] = useState<'left' | 'right' | null>(null);
  const [landscape, setLandscape] = useState(false);
  const [showKeys, setShowKeys] = useState(false);
  const [kb, setKbState] = useState('');
  // v1.19: nội dung ô gõ mới nhất trong ref – bộ gõ có thể gọi onChangeText 2 lần trước khi render lại; so với `kb` của lần
  // render cũ thì phần chữ đã gửi bị gửi lại (gõ "ab" nhanh ra "aab"), Backspace ở ô rỗng cũng xét sai.
  // native = chữ ô vừa báo; controlled = giá trị đã đặt lại (có thể đã cắt ngắn) – xem pickDiffBase
  const kbRef = useRef({ native: '', controlled: '' });
  const setKb = (v: string, native = v) => {
    kbRef.current = { native, controlled: v };
    setKbState(v);
  };
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);

  // nhớ lựa chọn chế độ / tốc độ cho lần sau
  useEffect(() => {
    void getItem(MODE_KEY).then((v) => (v === 'direct' || v === 'touchpad') && setMode(v));
    void getItem(SPEED_KEY).then((v) => (v === 'slow' || v === 'normal' || v === 'fast') && setSpeed(v));
  }, []);

  const send = (evs: InputEvent[]) => {
    for (const e of evs) realtime.publish(`/app/remote/${computerId}/input`, e);
  };

  const imgW = img?.w ?? 16;
  const imgH = img?.h ?? 9;
  // Bàn di chuột: khung nhìn bám theo con trỏ khi phóng to. Chạm trực tiếp: kéo 1 ngón để dời khung.
  const view = viewRect(box.w, box.h, imgW, imgH, zoom, mode === 'touchpad' ? cursor : focus);
  const imgStyle = useMemo(
    () => ({ position: 'absolute' as const, left: view.x, top: view.y, width: view.w, height: view.h }),
    [view.x, view.y, view.w, view.h],
  );

  // ---- trạng thái cử chỉ (không gây render) ----
  const g = useRef({
    t0: 0,
    sx: 0, // điểm bắt đầu (trong khung) – cho chế độ chạm trực tiếp
    sy: 0,
    px: 0, // vị trí ngón gần nhất (pageX/Y) – để tính độ dời
    py: 0,
    pt: 0,
    pts: undefined as number | undefined, // dấu thời gian sự kiện chạm gần nhất (nativeEvent.timestamp)
    spx: 0,
    spy: 0,
    maxTouches: 1,
    touchGesture: false,
    long: false,
    dragging: false,
    moved: false,
    twoY: NaN,
    twoAcc: 0,
    twoTravel: 0,
    cur: { x: 0.5, y: 0.5 } as Pt,
    focus: { x: 0.5, y: 0.5 } as Pt,
    lastSend: 0,
    unsent: false,
    timer: null as ReturnType<typeof setTimeout> | null,
    flashTimer: null as ReturnType<typeof setTimeout> | null,
  }).current;

  const clearTimer = () => {
    if (g.timer) clearTimeout(g.timer);
    g.timer = null;
  };
  const showFlash = (k: 'left' | 'right') => {
    setFlash(k);
    if (g.flashTimer) clearTimeout(g.flashTimer);
    g.flashTimer = setTimeout(() => setFlash(null), 250);
  };
  const setCur = (p: Pt) => {
    g.cur = p;
    setCursor(p);
  };
  const sendMove = (force = false) => {
    const now = Date.now();
    if (!force && now - g.lastSend < MOVE_EVERY_MS) {
      g.unsent = true;
      return;
    }
    g.lastSend = now;
    g.unsent = false;
    send([{ type: 'mouse', action: 'move', ...g.cur }]);
  };
  /** Điểm click: bàn di chuột → vị trí con trỏ; chạm trực tiếp → chỗ ngón chạm. */
  const pointAtStart = (): Pt => (mode === 'touchpad' ? g.cur : toNorm(g.sx, g.sy, view));

  const onGrant = (e: GestureResponderEvent) => {
    const ne = e.nativeEvent;
    clearTimer();
    Object.assign(g, {
      t0: Date.now(),
      sx: ne.locationX,
      sy: ne.locationY,
      px: ne.pageX,
      py: ne.pageY,
      spx: ne.pageX,
      spy: ne.pageY,
      pt: Date.now(),
      pts: ne.timestamp,
      maxTouches: Math.max(1, ne.touches?.length ?? 1),
      touchGesture: (ne.touches?.length ?? 0) > 0,
      long: false,
      dragging: false,
      moved: false,
      twoY: NaN,
      twoAcc: 0,
      twoTravel: 0,
    });
    g.timer = setTimeout(() => {
      if (g.moved || g.maxTouches > 1) return;
      g.long = true; // nhấn giữ: kéo tiếp = kéo thả, thả ra luôn = chuột phải
      setDrag('armed');
      buzz();
    }, LONG_PRESS_MS);
  };

  // ngón thứ 2 chạm xuống (thường trễ vài chục ms so với ngón đầu) → cử chỉ 2 ngón
  const onStart = (e: GestureResponderEvent) => {
    const n = e.nativeEvent.touches?.length ?? 1;
    if (n < 2 || g.maxTouches >= 2) return;
    g.maxTouches = n;
    clearTimer();
    if (g.long && !g.dragging) setDrag('off');
    g.long = false;
    if (g.dragging) {
      // v1.19: đang kéo (đã gửi chuột trái XUỐNG) mà đặt thêm ngón → nhả ngay; trước đây chỉ nhả khi có sự kiện rê 2 ngón
      // → nhấc ngón trước khi rê thì nút trái máy trạm bị giữ mãi (mọi lần rê sau đều bôi đen / kéo thả)
      send([{ type: 'mouse', action: 'up', btn: 0, ...g.cur }]);
      g.dragging = false;
      setDrag('off');
    }
  };

  const onMove = (e: GestureResponderEvent) => {
    const ne = e.nativeEvent;
    const touches = ne.touches ?? [];
    // cử chỉ bằng ngón mà lại nhận sự kiện không có ngón nào (chuột ảo / sự kiện lạc) → bỏ, tránh con trỏ nhảy
    if (g.touchGesture && touches.length === 0) return;
    if (touches.length >= 2 || g.maxTouches >= 2) {
      // ---- 2 ngón: cuộn ----
      if (touches.length < 2) return; // nhấc 1 ngón giữa chừng → bỏ qua phần còn lại
      g.maxTouches = 2;
      clearTimer();
      if (g.long && !g.dragging) setDrag('off');
      g.long = false;
      if (g.dragging) {
        send([{ type: 'mouse', action: 'up', btn: 0, ...g.cur }]);
        g.dragging = false;
        setDrag('off');
      }
      const y = (touches[0].pageY + touches[1].pageY) / 2;
      if (Number.isNaN(g.twoY)) {
        g.twoY = y;
        return;
      }
      g.twoAcc += y - g.twoY;
      g.twoTravel += Math.abs(y - g.twoY);
      g.twoY = y;
      const { notches, rest } = wheelSteps(g.twoAcc);
      g.twoAcc = rest;
      const at = mode === 'touchpad' ? g.cur : toNorm(g.sx, g.sy, view);
      for (let k = 0; k < Math.abs(notches); k++) send([{ type: 'mouse', action: 'wheel', delta: notches > 0 ? 120 : -120, ...at }]);
      return;
    }

    const now = Date.now();
    const dx = ne.pageX - g.px;
    const dy = ne.pageY - g.py;
    // v1.19: tốc độ ngón theo dấu thời gian sự kiện (Date.now() chỉ dự phòng) – xem fingerSpeed
    const v = fingerSpeed(Math.hypot(dx, dy), ne.timestamp, g.pts, now - g.pt);
    g.px = ne.pageX;
    g.py = ne.pageY;
    g.pt = now;
    g.pts = ne.timestamp;
    if (!g.moved) {
      if (Math.hypot(ne.pageX - g.spx, ne.pageY - g.spy) < SLOP[mode]) return; // còn trong vùng "chạm"
      g.moved = true;
      if (!g.long) clearTimer();
    }

    if (g.long) {
      // ---- kéo thả (sau khi nhấn giữ) ----
      if (!g.dragging) {
        g.dragging = true;
        setDrag('on');
        if (mode === 'direct') setCur(toNorm(g.sx, g.sy, view));
        send([{ type: 'mouse', action: 'move', ...g.cur }, { type: 'mouse', action: 'down', btn: 0, ...g.cur }]);
        g.lastSend = now;
      }
      if (mode === 'touchpad') setCur(moveCursor(g.cur, dx, dy, view.w, view.h, pointerGain(v, speed)));
      else setCur(toNorm(ne.locationX, ne.locationY, view));
      sendMove();
      return;
    }

    if (mode === 'touchpad') {
      // ---- rê con trỏ ----
      setCur(moveCursor(g.cur, dx, dy, view.w, view.h, pointerGain(v, speed)));
      sendMove();
    } else if (zoom > 1) {
      // ---- chạm trực tiếp + đang phóng to: 1 ngón kéo = dời khung nhìn ----
      const f = { x: Math.min(1, Math.max(0, g.focus.x - dx / view.w)), y: Math.min(1, Math.max(0, g.focus.y - dy / view.h)) };
      g.focus = f;
      setFocus(f);
    }
  };

  const onRelease = () => {
    clearTimer();
    const dur = Date.now() - g.t0;
    if (g.maxTouches >= 2) {
      // chạm nhanh 2 ngón (không vuốt) = chuột phải
      if (g.twoTravel < 12 && dur < 500) {
        send(click(pointAtStart(), 2));
        showFlash('right');
      }
    } else if (g.dragging) {
      send([{ type: 'mouse', action: 'move', ...g.cur }, { type: 'mouse', action: 'up', btn: 0, ...g.cur }]);
    } else if (g.long) {
      // giữ rồi thả, không kéo = chuột phải
      const p = pointAtStart();
      if (mode === 'direct') setCur(p);
      send(click(p, 2));
      showFlash('right');
    } else if (!g.moved && dur < TAP_MAX_MS) {
      const p = pointAtStart();
      if (mode === 'direct') setCur(p);
      if (g.unsent) sendMove(true);
      send(click(p, 0));
      showFlash('left');
    } else if (g.unsent) {
      sendMove(true); // gửi nốt vị trí cuối của lần rê
    }
    g.dragging = false;
    g.long = false;
    setDrag('off');
  };

  const close = () => {
    clearTimer();
    if (g.dragging) send([{ type: 'mouse', action: 'up', btn: 0, ...g.cur }]);
    g.dragging = false;
    setDrag('off');
    setShowKeys(false);
    if (landscape) {
      setLandscape(false);
      void ScreenOrientation.unlockAsync().catch(() => undefined);
    }
    onClose();
  };

  const toggleRotate = () => {
    const next = !landscape;
    setLandscape(next);
    void (next
      ? ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE)
      : ScreenOrientation.unlockAsync()
    ).catch(() => undefined);
  };

  const pickMode = (m: Mode) => {
    setMode(m);
    void setItem(MODE_KEY, m);
    if (m === 'direct') {
      g.focus = g.cur; // giữ nguyên chỗ đang nhìn
      setFocus(g.cur);
    }
  };

  // ---- bàn phím ----
  const onText = (next: string) => {
    const { native, controlled } = kbRef.current;
    send(diffEvents(pickDiffBase(native, controlled, next), next));
    // giữ đoạn ngắn để bộ gõ tiếng Việt còn sửa được ký tự vừa gõ, nhưng không phình mãi
    setKb(next.length > 60 ? Array.from(next).slice(-20).join('') : next, next);
  };

  // con trỏ vẽ trên ảnh (ảnh chụp màn hình máy trạm không có con trỏ chuột)
  const cx = view.x + cursor.x * view.w;
  const cy = view.y + cursor.y * view.h;
  const ringColor = drag === 'on' ? C.ok : drag === 'armed' ? C.warn : flash === 'right' ? C.warn : flash === 'left' ? C.primary : '#fff';

  const hint =
    mode === 'touchpad'
      ? 'Rê 1 ngón = di chuột · Chạm = click · Chạm 2 ngón = chuột phải · Giữ rồi kéo = bôi chữ / kéo · 2 ngón vuốt = cuộn'
      : `Chạm = click · Giữ rồi kéo = bôi chữ / kéo · Giữ rồi thả = chuột phải · 2 ngón vuốt = cuộn${zoom > 1 ? ' · 1 ngón kéo = dời khung' : ''}`;

  return (
    <Modal
      visible={visible}
      animationType="fade"
      onRequestClose={close}
      supportedOrientations={['portrait', 'landscape', 'landscape-left', 'landscape-right']}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={[st.root, { paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }]}
      >
        <View style={st.bar}>
          <Pressable onPress={close} hitSlop={10} accessibilityLabel="Đóng điều khiển">
            <Ionicons name="close" size={24} color="#fff" />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={st.title} numberOfLines={1}>
              {name}
            </Text>
            <Text style={st.sub} numberOfLines={1}>
              {fps} fps{rttMs != null ? ` · trễ ${Math.round(rttMs)} ms` : ''}
            </Text>
          </View>
          <Pressable onPress={() => onQuality(NEXT_QUALITY[quality])} hitSlop={6} style={st.barBtn} accessibilityLabel="Chất lượng hình">
            <Text style={st.barBtnText}>{QUALITY_LABEL[quality]}</Text>
          </Pressable>
          <Pressable onPress={toggleRotate} hitSlop={8} style={[st.barBtn, landscape && st.barBtnOn]} accessibilityLabel="Xoay màn hình">
            <Ionicons name="phone-landscape-outline" size={18} color="#fff" />
          </Pressable>
          <Pressable
            onPress={() => {
              setKb('');
              inputRef.current?.focus();
            }}
            hitSlop={8}
            style={st.barBtn}
            accessibilityLabel="Bàn phím"
          >
            <Ionicons name="keypad-outline" size={18} color="#fff" />
          </Pressable>
          <Pressable onPress={() => setShowKeys((v) => !v)} hitSlop={8} style={[st.barBtn, showKeys && st.barBtnOn]} accessibilityLabel="Phím tắt">
            <Text style={st.barBtnText}>Ctrl</Text>
          </Pressable>
        </View>

        <View
          style={st.stage}
          onLayout={(e: LayoutChangeEvent) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
        >
          {frame ? (
            <FrameImage b64={frame} style={imgStyle} onShown={onFrameShown} />
          ) : (
            <View style={[StyleSheet.absoluteFill, st.center]}>
              <ActivityIndicator color="#fff" />
            </View>
          )}
          {frame ? (
            <View pointerEvents="none" style={[st.cursor, { left: cx - 13, top: cy - 13, borderColor: ringColor }]}>
              <View style={[st.cursorDot, { backgroundColor: ringColor }]} />
            </View>
          ) : null}
          {drag !== 'off' ? (
            <View pointerEvents="none" style={st.badge}>
              <Text style={st.badgeText}>{drag === 'armed' ? 'Kéo để bôi chữ / kéo thả · thả ra = chuột phải' : 'Đang kéo thả…'}</Text>
            </View>
          ) : null}
          {/* lớp nhận cử chỉ – không có con để locationX/Y luôn tính theo đúng lớp này */}
          <View
            testID="remote-touch"
            style={StyleSheet.absoluteFill}
            onStartShouldSetResponder={() => true}
            onMoveShouldSetResponder={() => true}
            onResponderTerminationRequest={() => false}
            onResponderGrant={onGrant}
            onResponderStart={onStart}
            onResponderMove={onMove}
            onResponderRelease={onRelease}
            onResponderTerminate={onRelease}
          />
        </View>

        {showKeys ? (
          <ScrollView horizontal style={st.keys} contentContainerStyle={{ gap: 6, padding: 8 }} keyboardShouldPersistTaps="always">
            {KEYS.map((k) => (
              <Pressable key={k.label} onPress={() => send(k.events())} style={({ pressed }) => [st.key, pressed && { backgroundColor: C.primary }]}>
                <Text style={st.keyText}>{k.label}</Text>
              </Pressable>
            ))}
          </ScrollView>
        ) : null}

        <View style={[st.tools, { paddingBottom: (landscape ? 4 : insets.bottom) + 4 }]}>
          <View style={st.toolRow}>
            <View style={st.seg}>
              {(['touchpad', 'direct'] as Mode[]).map((m) => (
                <Pressable key={m} onPress={() => pickMode(m)} style={[st.segItem, mode === m && st.segOn]} accessibilityLabel={m === 'touchpad' ? 'Bàn di chuột' : 'Chạm trực tiếp'}>
                  <Ionicons name={m === 'touchpad' ? 'tablet-landscape-outline' : 'finger-print-outline'} size={14} color="#fff" />
                  <Text style={st.segText}>{m === 'touchpad' ? 'Di chuột' : 'Chạm thẳng'}</Text>
                </Pressable>
              ))}
            </View>
            <Pressable
              onPress={() => setZoom((z) => ZOOMS[(ZOOMS.indexOf(z) + 1) % ZOOMS.length])}
              style={[st.tool, zoom > 1 && st.barBtnOn]}
              accessibilityLabel="Phóng to"
            >
              <Ionicons name="search" size={14} color="#fff" />
              <Text style={st.segText}>{zoom}x</Text>
            </Pressable>
            {mode === 'touchpad' ? (
              <Pressable
                onPress={() => {
                  const n = NEXT_SPEED[speed];
                  setSpeed(n);
                  void setItem(SPEED_KEY, n);
                }}
                style={st.tool}
                accessibilityLabel="Tốc độ chuột"
              >
                <Ionicons name="speedometer-outline" size={14} color="#fff" />
                <Text style={st.segText}>{SPEED_LABEL[speed]}</Text>
              </Pressable>
            ) : null}
            <Pressable
              onPress={() => {
                send(click(g.cur, 2));
                showFlash('right');
              }}
              style={st.tool}
              accessibilityLabel="Chuột phải"
            >
              <Ionicons name="ellipsis-vertical" size={14} color="#fff" />
              <Text style={st.segText}>Phải</Text>
            </Pressable>
          </View>
          {!landscape ? <Text style={st.hint}>{hint}</Text> : null}
        </View>

        <TextInput
          ref={inputRef}
          value={kb}
          onChangeText={onText}
          onKeyPress={(e) => {
            // ô đang rỗng mà bấm xóa → không có diff, vẫn phải xóa trên máy trạm
            if (e.nativeEvent.key === 'Backspace' && kbRef.current.controlled === '' && kbRef.current.native === '') send(chord('Backspace'));
          }}
          onSubmitEditing={() => {
            send(chord('Enter'));
            setKb('');
          }}
          submitBehavior="submit"
          autoCorrect={false}
          autoCapitalize="none"
          spellCheck={false}
          autoComplete="off"
          placeholder="Gõ phím…"
          style={st.hidden}
          accessibilityLabel="Ô gõ phím điều khiển"
        />
      </KeyboardAvoidingView>
    </Modal>
  );
}

const st = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 6, backgroundColor: '#0f172a' },
  title: { color: '#fff', fontWeight: '600' },
  sub: { color: '#94a3b8', fontSize: 11 },
  barBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: '#1e293b' },
  barBtnOn: { backgroundColor: C.primary },
  barBtnText: { color: '#fff', fontWeight: '700', fontSize: 12 },
  stage: { flex: 1, overflow: 'hidden' },
  center: { alignItems: 'center', justifyContent: 'center' },
  cursor: {
    position: 'absolute',
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.25)',
  },
  cursorDot: { width: 4, height: 4, borderRadius: 2 },
  badge: { position: 'absolute', top: 8, alignSelf: 'center', backgroundColor: 'rgba(15,23,42,0.85)', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14 },
  badgeText: { color: '#fff', fontSize: 12, fontWeight: '600' },
  keys: { flexGrow: 0, backgroundColor: '#0f172a' },
  key: { paddingHorizontal: 12, paddingVertical: 9, borderRadius: 8, backgroundColor: '#1e293b' },
  keyText: { color: '#fff', fontWeight: '600' },
  tools: { backgroundColor: '#0f172a', paddingHorizontal: 8, paddingTop: 6, gap: 4 },
  toolRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  seg: { flexDirection: 'row', backgroundColor: '#1e293b', borderRadius: 8, padding: 2 },
  segItem: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 6 },
  segOn: { backgroundColor: C.primary },
  segText: { color: '#fff', fontSize: 12, fontWeight: '600' },
  tool: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8, backgroundColor: '#1e293b' },
  hint: { color: '#94a3b8', fontSize: 11, textAlign: 'center' },
  hidden: { position: 'absolute', left: 0, bottom: 0, width: 1, height: 1, opacity: 0 },
});
