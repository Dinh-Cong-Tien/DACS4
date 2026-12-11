// Một phòng máy: lưới máy realtime (trạng thái, CPU/RAM, ứng dụng đang dùng), màn hình thu nhỏ, hàng chờ giơ tay,
// chọn nhiều máy để ra lệnh.
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api } from '../../api/endpoints';
import { errorMessage } from '../../api/http';
import { realtime } from '../../api/realtime';
import type { Computer, ComputerEvent, HandEvent, MetricsEvent, RaisedHand, RoomMessageEvent, StatusEvent, ThumbnailEvent } from '../../api/types';
import { CommandSheet } from '../../components/CommandSheet';
import { ComputerTile } from '../../components/ComputerTile';
import { ConnBanner } from '../../components/ConnBanner';
import { C, R } from '../../components/theme';
import { toast } from '../../components/Toast';
import { Button, Chip, Empty, ErrorBox, Loading, Segmented } from '../../components/ui';
import {
  allSelected,
  applyEvent,
  applyMetrics,
  applyStatus,
  countByStatus,
  filterComputers,
  sortComputers,
  toggleSelectAll,
  type StatusFilter,
} from '../../lib/computers';
import { STATUS_LABEL, timeAgo } from '../../lib/format';
import { useNow, useAutoLoad, useTopic } from '../../lib/hooks';
import { useAuth, useIsAdmin } from '../../store/auth';

type Tab = 'grid' | 'screens' | 'hands';

export default function RoomScreen() {
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  const roomId = Number(id);
  const isAdmin = useIsAdmin();
  const isTeacher = useAuth((s) => s.user?.role === 'ROLE_TEACHER');
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const now = useNow(1000);

  const [computers, setComputers] = useState<Computer[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<Tab>('grid');
  const [filter, setFilter] = useState<StatusFilter>('ALL');
  const [query, setQuery] = useState('');
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [sheetFor, setSheetFor] = useState<Computer[] | null>(null);
  const [thumbs, setThumbs] = useState<Map<number, string>>(new Map());
  const [hands, setHands] = useState<RaisedHand[]>([]);
  const [unread, setUnread] = useState(0);

  const load = useCallback(async () => {
    try {
      const [list, hs, msgs] = await Promise.all([
        api.computers(roomId),
        api.roomHands(roomId).catch(() => [] as RaisedHand[]),
        api.roomMessages(roomId, { limit: 100 }).catch(() => []),
      ]);
      setComputers(sortComputers(list));
      setHands(hs);
      setUnread(msgs.filter((m) => m.direction === 'STUDENT' && !m.readAt).length);
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [roomId]);

  useAutoLoad(load);

  useTopic<StatusEvent>('/topic/computers/status', (ev) => setComputers((cur) => (cur ? applyStatus(cur, ev, roomId) : cur)));
  useTopic<MetricsEvent>('/topic/computers/metrics', (ev) => setComputers((cur) => (cur ? applyMetrics(cur, ev) : cur)));
  useTopic<ComputerEvent>('/topic/computers/events', (ev) => {
    if (ev.roomId !== roomId) return;
    setComputers((cur) => (cur ? applyEvent(cur, ev) : cur));
    if (ev.type === 'FAILSAFE') toast(`${ev.computerName}: mất kết nối máy chủ, đã tự mở khóa`, 'info');
  });
  useTopic<HandEvent>(`/topic/rooms/${roomId}/hands`, (ev) => {
    if (ev.event === 'RAISED') {
      setHands((cur) => [...cur.filter((h) => h.computerId !== ev.hand.computerId), ev.hand].sort((a, b) => a.position - b.position));
      toast(`${ev.hand.studentName ?? ev.hand.computerName} giơ tay${ev.hand.note ? ': ' + ev.hand.note : ''}`, 'info');
    } else setHands((cur) => cur.filter((h) => h.computerId !== ev.computerId));
  });
  useTopic<RoomMessageEvent>(`/topic/rooms/${roomId}/messages`, (ev) => {
    if (ev.event === 'NEW' && ev.message.direction === 'STUDENT') {
      setUnread((n) => n + 1);
      toast(`Tin nhắn từ ${ev.message.studentName ?? ev.message.computerName}: ${ev.message.body}`, 'info');
    } else if (ev.event === 'READ') void api.roomMessages(roomId, { limit: 100 }).then((m) => setUnread(m.filter((x) => x.direction === 'STUDENT' && !x.readAt).length)).catch(() => undefined);
  });

  // Lưới màn hình thu nhỏ: chỉ đăng ký khi đang xem tab (docs/03 Mục 2.7). Kết nối lại STOMP → gọi lại start.
  const showScreens = tab === 'screens';
  useTopic<ThumbnailEvent>(showScreens ? `/topic/rooms/${roomId}/thumbnails` : null, (ev) =>
    setThumbs((cur) => new Map(cur).set(ev.computerId, ev.jpegBase64)),
  );
  useEffect(() => {
    if (!showScreens) return;
    let alive = true;
    const start = () => {
      api
        .thumbnailsStart(roomId)
        .then(() => api.thumbnails(roomId))
        .then((list) => {
          if (alive) setThumbs(new Map(list.map((t) => [t.computerId, t.jpegBase64])));
        })
        .catch((e) => alive && toast(errorMessage(e), 'error'));
    };
    const off = realtime.onConnected(start);
    return () => {
      alive = false;
      off();
      void api.thumbnailsStop(roomId).catch(() => undefined);
    };
  }, [showScreens, roomId]);

  const counts = useMemo(() => countByStatus(computers ?? []), [computers]);
  const visible = useMemo(() => filterComputers(computers ?? [], filter, query), [computers, filter, query]);
  const visibleIds = useMemo(() => visible.map((c) => c.id), [visible]);
  const handSet = useMemo(() => new Set(hands.map((h) => h.computerId)), [hands]);
  const cols = Math.max(2, Math.floor(width / (showScreens ? 220 : 170)));

  const toggle = useCallback((c: Computer) => {
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(c.id)) next.delete(c.id);
      else next.add(c.id);
      return next;
    });
  }, []);
  const onPress = useCallback(
    (c: Computer) => {
      if (selecting) toggle(c);
      else router.push({ pathname: '/computer/[id]', params: { id: String(c.id) } });
    },
    [selecting, toggle],
  );
  const onLongPress = useCallback(
    (c: Computer) => {
      setSelecting(true);
      toggle(c);
    },
    [toggle],
  );
  const exitSelect = () => {
    setSelecting(false);
    setSelected(new Set());
  };
  const selectedComputers = (computers ?? []).filter((c) => selected.has(c.id));

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          title: name ?? 'Phòng máy',
          headerRight: () => (
            <View style={{ flexDirection: 'row', gap: 16, alignItems: 'center' }}>
              <Pressable
                hitSlop={8}
                onPress={() => router.push({ pathname: '/chat/[roomId]', params: { roomId: String(roomId), name: name ?? '' } })}
                accessibilityLabel="Tin nhắn"
              >
                <Ionicons name="chatbubbles-outline" size={22} color={C.primary} />
                {unread ? (
                  <View style={st.dotBadge}>
                    <Text style={st.dotBadgeText}>{unread > 9 ? '9+' : unread}</Text>
                  </View>
                ) : null}
              </Pressable>
              <Pressable hitSlop={8} onPress={() => (selecting ? exitSelect() : setSelecting(true))} accessibilityLabel="Chọn máy">
                <Ionicons name={selecting ? 'close-circle-outline' : 'checkmark-done-circle-outline'} size={24} color={C.primary} />
              </Pressable>
            </View>
          ),
        }}
      />
      <ConnBanner />
      <View style={{ paddingHorizontal: 12, paddingTop: 10, gap: 8 }}>
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'grid', label: 'Máy trạm' },
            { value: 'screens', label: 'Màn hình' },
            { value: 'hands', label: 'Giơ tay', badge: hands.length },
          ]}
        />
        {tab !== 'hands' ? (
          <>
            <View style={st.search}>
              <Ionicons name="search" size={16} color={C.faint} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Tìm tên máy, IP, tài khoản…"
                placeholderTextColor={C.faint}
                style={st.searchInput}
                autoCapitalize="none"
                autoCorrect={false}
              />
            </View>
            <FlatList
              horizontal
              showsHorizontalScrollIndicator={false}
              data={(['ALL', 'ONLINE', 'LOCKED', 'IN_EXAM', 'OFFLINE'] as StatusFilter[]).filter((f) => f === 'ALL' || counts[f] > 0)}
              keyExtractor={(f) => f}
              contentContainerStyle={{ gap: 8 }}
              renderItem={({ item: f }) => (
                <Chip label={`${f === 'ALL' ? 'Tất cả' : STATUS_LABEL[f]} ${counts[f]}`} active={filter === f} onPress={() => setFilter(f)} />
              )}
            />
          </>
        ) : null}
      </View>
      {error ? <ErrorBox message={error} onRetry={load} /> : null}

      {tab === 'hands' ? (
        <HandsList roomId={roomId} hands={hands} canLower={isTeacher} onOpen={(cid) => router.push({ pathname: '/computer/[id]', params: { id: String(cid) } })} />
      ) : computers === null && !error ? (
        <Loading />
      ) : (
        <FlatList
          key={`cols-${cols}`}
          data={visible}
          numColumns={cols}
          keyExtractor={(c) => String(c.id)}
          contentContainerStyle={{ padding: 8, paddingBottom: selecting ? 100 : 24 }}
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
          ListEmptyComponent={<Empty icon="desktop-outline" title={computers?.length ? 'Không có máy phù hợp' : 'Phòng chưa có máy trạm'} />}
          renderItem={({ item, index }) => {
            const last = index === visible.length - 1 && visible.length % cols !== 0;
            return (
              <View style={{ flex: last ? undefined : 1, width: last ? `${100 / cols}%` : undefined }}>
                <ComputerTile
                  computer={item}
                  selected={selected.has(item.id)}
                  selecting={selecting}
                  thumb={showScreens ? (item.status === 'OFFLINE' ? null : (thumbs.get(item.id) ?? null)) : undefined}
                  handRaised={handSet.has(item.id)}
                  now={now}
                  onPress={onPress}
                  onLongPress={onLongPress}
                />
              </View>
            );
          }}
        />
      )}

      {selecting ? (
        <View style={[st.bar, { paddingBottom: insets.bottom + 10 }]}>
          <Button
            small
            variant="secondary"
            title={allSelected(selected, visibleIds) ? 'Bỏ chọn' : 'Chọn tất cả'}
            onPress={() => setSelected((cur) => toggleSelectAll(cur, visibleIds))}
          />
          <Text style={{ flex: 1, textAlign: 'center', color: C.sub }}>{selected.size} máy</Text>
          <Button small title="Ra lệnh" icon="flash" disabled={!selected.size} onPress={() => setSheetFor(selectedComputers)} />
        </View>
      ) : computers?.length ? (
        <Pressable style={[st.fab, { bottom: insets.bottom + 20 }]} onPress={() => setSheetFor(computers)}>
          <Ionicons name="flash" size={20} color="#fff" />
          <Text style={st.fabText}>Cả phòng</Text>
        </Pressable>
      ) : null}

      {sheetFor ? (
        <CommandSheet visible computers={sheetFor} isAdmin={isAdmin} onClose={() => setSheetFor(null)} onDone={exitSelect} />
      ) : null}
    </View>
  );
}

function HandsList({ roomId, hands, canLower, onOpen }: { roomId: number; hands: RaisedHand[]; canLower: boolean; onOpen: (computerId: number) => void }) {
  const [busy, setBusy] = useState<number | 'all' | null>(null);
  const lower = async (cid: number | 'all') => {
    setBusy(cid);
    try {
      if (cid === 'all') await api.lowerAllHands(roomId);
      else await api.lowerHand(cid);
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setBusy(null);
    }
  };
  if (!hands.length) return <Empty icon="hand-left-outline" title="Chưa có ai giơ tay" hint="Sinh viên bấm “Giơ tay” trên máy sẽ hiện ở đây theo thứ tự." />;
  return (
    <FlatList
      data={hands}
      keyExtractor={(h) => String(h.computerId)}
      contentContainerStyle={{ padding: 12, gap: 8 }}
      ListHeaderComponent={
        canLower && hands.length > 1 ? (
          <Button small variant="secondary" title="Hạ tay tất cả" icon="hand-right-outline" loading={busy === 'all'} onPress={() => lower('all')} style={{ alignSelf: 'flex-end' }} />
        ) : undefined
      }
      renderItem={({ item: h }) => (
        <Pressable onPress={() => onOpen(h.computerId)} style={st.hand}>
          <View style={st.pos}>
            <Text style={{ color: '#fff', fontWeight: '800' }}>{h.position}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontWeight: '700', color: C.text }}>
              {h.computerName}
              {h.studentName ? ` · ${h.studentName}` : ''}
            </Text>
            {h.note ? <Text style={{ color: C.text }}>{h.note}</Text> : null}
            <Text style={{ fontSize: 12, color: C.sub }}>Giơ tay {timeAgo(h.raisedAt)}</Text>
          </View>
          {canLower ? <Button small variant="secondary" title="Đã hỗ trợ" loading={busy === h.computerId} onPress={() => lower(h.computerId)} /> : null}
        </Pressable>
      )}
    />
  );
}

const st = StyleSheet.create({
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#fff',
    borderRadius: R.sm,
    paddingHorizontal: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: C.border,
  },
  searchInput: { flex: 1, paddingVertical: 8, fontSize: 14, color: C.text },
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#fff',
    paddingHorizontal: 12,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: C.border,
  },
  fab: {
    position: 'absolute',
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: C.primary,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 999,
    elevation: 4,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 6,
  },
  fabText: { color: '#fff', fontWeight: '700' },
  dotBadge: { position: 'absolute', top: -6, right: -8, backgroundColor: C.danger, borderRadius: 8, minWidth: 16, paddingHorizontal: 3, alignItems: 'center' },
  dotBadgeText: { color: '#fff', fontSize: 10, fontWeight: '700' },
  hand: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#fff', borderRadius: R.md, padding: 12 },
  pos: { width: 30, height: 30, borderRadius: 15, backgroundColor: C.warn, alignItems: 'center', justifyContent: 'center' },
});
