// Chi tiết 1 máy: thông tin, tài nguyên realtime, xem màn hình trực tiếp, ra lệnh, tiến trình, lịch sử lệnh.
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { api } from '../../api/endpoints';
import { errorMessage } from '../../api/http';
import type { CommandHistoryEntry, Computer, ComputerEvent, MetricsEvent, ProcessInfo, StatusEvent } from '../../api/types';
import { CommandSheet } from '../../components/CommandSheet';
import { ConnBanner } from '../../components/ConnBanner';
import { FrameImage } from '../../components/FrameImage';
import { RemoteControl } from '../../components/RemoteControl';
import { useRemoteStream } from '../../components/useRemoteStream';
import { C, R } from '../../components/theme';
import { toast } from '../../components/Toast';
import { Button, Card, ErrorBox, Loading, MeterBar, Pill, Row, SectionTitle } from '../../components/ui';
import { applyEvent, applyMetrics, applyStatus } from '../../lib/computers';
import { countdown, formatDateTime, formatIdle, POWER_LABEL, STATUS_COLOR, STATUS_LABEL, summarizeResult, timeAgo } from '../../lib/format';
import { useNow, useAutoLoad, useTopic } from '../../lib/hooks';
import { useAuth, useIsAdmin } from '../../store/auth';

const ACTION_LABEL: Record<string, string> = {
  LOCK_SCREEN: 'Khóa màn hình',
  UNLOCK_SCREEN: 'Mở khóa',
  REBOOT: 'Khởi động lại',
  SHUTDOWN: 'Tắt máy',
  LOGOFF: 'Đăng xuất',
  CANCEL_POWER: 'Hủy lệnh nguồn',
  SEND_MESSAGE: 'Gửi tin nhắn',
  WAKE_ON_LAN: 'Bật máy (WOL)',
  KILL_PROCESS: 'Kết thúc tiến trình',
  REMOTE_START: 'Bắt đầu xem / điều khiển',
  REMOTE_STOP: 'Dừng xem / điều khiển',
  LAUNCH: 'Mở web / chương trình',
  SEND_FILE: 'Gửi file',
};

export default function ComputerScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const computerId = Number(id);
  const isAdmin = useIsAdmin();
  const isTeacher = useAuth((s) => s.user?.role === 'ROLE_TEACHER');
  const now = useNow(1000);
  const [pc, setPc] = useState<Computer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [history, setHistory] = useState<CommandHistoryEntry[]>([]);

  const load = useCallback(async () => {
    try {
      const [c, h] = await Promise.all([api.computer(computerId), api.commandHistory(computerId, 15).catch(() => [])]);
      setPc(c);
      setHistory(h);
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [computerId]);

  useAutoLoad(load);

  useTopic<StatusEvent>('/topic/computers/status', (ev) => {
    if (ev.computerId === computerId) setPc((cur) => (cur ? (applyStatus([cur], ev, ev.roomId)[0] ?? cur) : cur));
  });
  useTopic<MetricsEvent>('/topic/computers/metrics', (ev) => {
    if (ev.computerId === computerId) setPc((cur) => (cur ? applyMetrics([cur], ev)[0] : cur));
  });
  useTopic<ComputerEvent>('/topic/computers/events', (ev) => {
    if (ev.computerId === computerId) setPc((cur) => (cur ? applyEvent([cur], ev)[0] : cur));
  });

  const quick = async (key: string, fn: () => Promise<string>) => {
    setBusy(key);
    try {
      toast(await fn(), 'ok');
      void api.commandHistory(computerId, 15).then(setHistory).catch(() => undefined);
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  if (!pc) return error ? <ErrorBox message={error} onRetry={load} /> : <Loading />;
  const up = pc.status !== 'OFFLINE';
  const m = pc.latestMetrics;
  const idle = formatIdle(pc.idleSeconds);

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen options={{ title: pc.computerName }} />
      <ConnBanner />
      <ScrollView
        contentContainerStyle={{ padding: 12, paddingBottom: 40 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await load();
              setRefreshing(false);
            }}
          />
        }
      >
        <Card style={{ gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Pill text={pc.status === 'OFFLINE' && pc.lockRequested ? 'Sẽ khóa khi bật' : STATUS_LABEL[pc.status]} color={STATUS_COLOR[pc.status]} />
            {pc.pendingPower ? (
              <Pill text={`${POWER_LABEL[pc.pendingPower.action]} sau ${countdown(pc.pendingPower.executeAt, now)}`} color={C.danger} />
            ) : null}
          </View>
          {pc.activeApp ? (
            <Text style={{ color: C.text }} numberOfLines={2}>
              <Ionicons name="apps-outline" size={14} /> {pc.activeApp.title || pc.activeApp.process}
              <Text style={{ color: C.sub }}> ({pc.activeApp.process})</Text>
            </Text>
          ) : null}
          {idle ? <Text style={{ color: C.warn, fontSize: 13 }}>{idle}</Text> : null}
          <View style={{ height: 4 }} />
          <Row label="Tài khoản Windows" value={pc.windowsUser ?? '—'} />
          <Row label="Địa chỉ IP" value={pc.ipAddress || '—'} />
          <Row label="MAC" value={pc.macAddress || '—'} />
          <Row label="Hệ điều hành" value={pc.specs?.os ?? '—'} />
          <Row label="CPU" value={pc.specs?.cpu ?? '—'} />
          <Row label="RAM / Ổ đĩa" value={`${pc.specs?.ramGb ?? '—'} GB / ${pc.specs?.diskGb ?? '—'} GB`} />
          <Row label="Phiên bản Agent" value={pc.agentVersion ?? '—'} />
          <Row label="Liên lạc gần nhất" value={pc.lastHeartbeat ? `${formatDateTime(pc.lastHeartbeat)} (${timeAgo(pc.lastHeartbeat)})` : '—'} />
        </Card>

        {up ? (
          <Card style={{ gap: 10, marginTop: 12 }}>
            <MeterBar label="CPU" value={m?.cpuPercent} />
            <MeterBar label="RAM" value={m?.ramPercent} />
            <MeterBar label="Ổ đĩa" value={m?.diskPercent} />
          </Card>
        ) : null}

        <SectionTitle>Điều khiển nhanh</SectionTitle>
        <View style={st.quick}>
          {pc.status === 'LOCKED' || pc.lockRequested ? (
            <Button style={st.qbtn} variant="secondary" icon="lock-open" title="Mở khóa" loading={busy === 'unlock'} onPress={() => quick('unlock', async () => 'Mở khóa: ' + summarizeResult(await api.command([pc.id], 'UNLOCK_SCREEN')))} />
          ) : (
            <Button style={st.qbtn} variant="secondary" icon="lock-closed" title="Khóa" loading={busy === 'lock'} onPress={() => quick('lock', async () => 'Khóa: ' + summarizeResult(await api.command([pc.id], 'LOCK_SCREEN')))} />
          )}
          {!up ? (
            <Button style={st.qbtn} variant="secondary" icon="flash-outline" title="Bật máy" loading={busy === 'wol'} onPress={() => quick('wol', async () => summarizeResult(await api.wakeOnLan([pc.id]), true))} />
          ) : null}
          {pc.roomId != null ? (
            <Button
              style={st.qbtn}
              variant="secondary"
              icon="chatbubble-ellipses-outline"
              title={isTeacher ? 'Nhắn riêng' : 'Tin nhắn'}
              onPress={() => router.push({ pathname: '/chat/[roomId]', params: { roomId: String(pc.roomId), computerId: String(pc.id), name: pc.computerName } })}
            />
          ) : null}
          <Button style={st.qbtn} icon="flash" title="Tất cả lệnh" onPress={() => setSheet(true)} />
        </View>

        {up ? <LiveScreen computerId={pc.id} name={pc.computerName} inExam={pc.status === 'IN_EXAM'} /> : null}
        {up ? <Processes computerId={pc.id} canKill={isAdmin} /> : null}

        <SectionTitle>Lịch sử lệnh gần đây</SectionTitle>
        <Card style={{ gap: 8 }}>
          {history.length ? (
            history.map((h) => (
              <View key={h.id} style={{ flexDirection: 'row', gap: 8 }}>
                <Text style={{ color: C.sub, fontSize: 12, width: 82 }}>{formatDateTime(h.createdAt)}</Text>
                <Text style={{ flex: 1, color: C.text, fontSize: 13 }} numberOfLines={2}>
                  {ACTION_LABEL[h.action] ?? h.action}
                  <Text style={{ color: C.sub }}> · {h.username}</Text>
                  {h.details ? <Text style={{ color: C.sub }}> · {h.details}</Text> : null}
                </Text>
              </View>
            ))
          ) : (
            <Text style={{ color: C.sub }}>Chưa có lệnh nào.</Text>
          )}
        </Card>
      </ScrollView>
      {sheet ? <CommandSheet visible computers={[pc]} isAdmin={isAdmin} onClose={() => setSheet(false)} onDone={() => void load()} /> : null}
    </View>
  );
}

/** Xem + điều khiển màn hình trực tiếp. docs/03 Mục 2.6 / 17.4; luồng hình ở useRemoteStream. */
function LiveScreen({ computerId, name, inExam }: { computerId: number; name: string; inExam: boolean }) {
  const [on, setOn] = useState(false);
  const [control, setControl] = useState(false);
  const { frame, size, fps, err, rttMs, quality, setQuality, onFrameShown } = useRemoteStream(computerId, on);

  return (
    <>
      <SectionTitle
        right={
          on ? (
            <Text style={{ fontSize: 12, color: C.sub }}>{fps} khung/giây</Text>
          ) : null
        }
      >
        Màn hình trực tiếp
      </SectionTitle>
      {on ? (
        <View style={{ gap: 8 }}>
          <View style={st.screen}>
            {control ? (
              // đang điều khiển toàn màn hình → không vẽ ảnh 2 lần (đỡ nặng máy, đỡ trễ)
              <Text style={{ color: '#94a3b8' }}>Đang điều khiển…</Text>
            ) : frame ? (
              <FrameImage b64={frame} style={st.fill} resizeMode="contain" onShown={onFrameShown} />
            ) : (
              <ActivityIndicator color="#fff" />
            )}
          </View>
          {err ? <Text style={{ color: C.danger }}>{err}</Text> : null}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button style={{ flex: 1 }} icon="hand-left-outline" title="Điều khiển" onPress={() => setControl(true)} />
            <Button
              style={{ flex: 1 }}
              variant="secondary"
              icon="stop-circle-outline"
              title="Dừng xem"
              onPress={() => {
                setControl(false);
                setOn(false);
              }}
            />
          </View>
          {inExam ? <Text style={{ fontSize: 12, color: C.warn }}>Máy đang thi: Agent có thể chặn thao tác từ xa.</Text> : null}
          <RemoteControl
            visible={control}
            computerId={computerId}
            name={name}
            frame={frame}
            imgSize={size}
            fps={fps}
            rttMs={rttMs}
            quality={quality}
            onQuality={setQuality}
            onFrameShown={onFrameShown}
            onClose={() => setControl(false)}
          />
        </View>
      ) : (
        <View style={{ gap: 8 }}>
          <Pressable style={[st.screen, { gap: 6 }]} onPress={() => setOn(true)}>
            <Ionicons name="play-circle" size={44} color="#fff" />
            <Text style={{ color: '#fff' }}>Xem màn hình máy này</Text>
          </Pressable>
          <Button
            icon="phone-portrait-outline"
            title="Điều khiển máy này bằng điện thoại"
            onPress={() => {
              setOn(true);
              setControl(true);
            }}
          />
        </View>
      )}
    </>
  );
}

function Processes({ computerId, canKill }: { computerId: number; canKill: boolean }) {
  const [list, setList] = useState<ProcessInfo[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [confirm, setConfirm] = useState<number | null>(null);
  const [killing, setKilling] = useState<number | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const ps = await api.processes(computerId);
      setList(ps.sort((a, b) => Number(!!b.windowTitle) - Number(!!a.windowTitle) || b.memoryMb - a.memoryMb));
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setLoading(false);
    }
  };

  const kill = async (p: ProcessInfo) => {
    setKilling(p.pid);
    try {
      const r = await api.killProcess(computerId, p.pid);
      if (r.success) {
        toast(`Đã kết thúc ${p.processName}`, 'ok');
        setList((cur) => cur?.filter((x) => x.pid !== p.pid) ?? cur);
      } else toast(r.message === 'PROTECTED_PROCESS' ? 'Tiến trình được bảo vệ, không thể kết thúc' : `Không kết thúc được: ${r.message ?? 'lỗi'}`, 'error');
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setKilling(null);
      setConfirm(null);
    }
  };

  return (
    <>
      <SectionTitle right={<Button small variant="ghost" icon="refresh" title={list ? 'Tải lại' : 'Xem'} loading={loading} onPress={load} />}>
        Tiến trình
      </SectionTitle>
      {list ? (
        <Card style={{ padding: 0 }}>
          {list.slice(0, 60).map((p, i) => (
            <View key={p.pid} style={[st.proc, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.border }]}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: C.text, fontWeight: '600' }} numberOfLines={1}>
                  {p.processName}
                  {p.isProtected ? <Text style={{ color: C.faint, fontWeight: '400' }}> · hệ thống</Text> : null}
                </Text>
                {p.windowTitle ? (
                  <Text style={{ color: C.sub, fontSize: 12 }} numberOfLines={1}>
                    {p.windowTitle}
                  </Text>
                ) : null}
              </View>
              <Text style={{ color: C.sub, fontSize: 12, width: 64, textAlign: 'right' }}>{Math.round(p.memoryMb)} MB</Text>
              {canKill && !p.isProtected ? (
                confirm === p.pid ? (
                  <Button small variant="danger" title="Kết thúc?" loading={killing === p.pid} onPress={() => kill(p)} />
                ) : (
                  <Pressable hitSlop={8} onPress={() => setConfirm(p.pid)}>
                    <Ionicons name="close-circle-outline" size={22} color={C.danger} />
                  </Pressable>
                )
              ) : null}
            </View>
          ))}
          {list.length > 60 ? <Text style={{ padding: 10, color: C.sub, fontSize: 12 }}>… và {list.length - 60} tiến trình khác</Text> : null}
        </Card>
      ) : (
        <Text style={{ color: C.sub, fontSize: 13 }}>Bấm “Xem” để lấy danh sách tiến trình đang chạy trên máy.</Text>
      )}
    </>
  );
}

const st = StyleSheet.create({
  fill: { width: '100%', height: '100%' },
  quick: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  qbtn: { flexGrow: 1, flexBasis: '45%' },
  screen: {
    aspectRatio: 16 / 9,
    backgroundColor: '#0f172a',
    borderRadius: R.md,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    ...(Platform.OS === 'web' ? { maxHeight: 480 } : null),
  },
  proc: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 9 },
});
