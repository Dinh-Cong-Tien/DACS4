import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { api } from '../../api/endpoints';
import { errorMessage } from '../../api/http';
import type { Room } from '../../api/types';
import { ConnBanner } from '../../components/ConnBanner';
import { C, R } from '../../components/theme';
import { Empty, ErrorBox, Loading } from '../../components/ui';
import { useAutoLoad, useTopic } from '../../lib/hooks';
import { useAuth } from '../../store/auth';

export default function RoomsScreen() {
  const user = useAuth((s) => s.user);
  const [rooms, setRooms] = useState<Room[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    try {
      setRooms(await api.rooms());
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);

  useAutoLoad(load);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  // Máy bật / tắt → số máy trực tuyến của phòng đổi; gộp nhiều sự kiện trong 1,5 s thành 1 lần tải lại
  useTopic('/topic/computers/status', () => {
    if (timer.current) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      void load();
    }, 1500);
  });

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  return (
    <View style={{ flex: 1 }}>
      <ConnBanner />
      {error ? <ErrorBox message={error} onRetry={load} /> : null}
      {rooms === null && !error ? (
        <Loading />
      ) : (
        <FlatList
          data={rooms ?? []}
          keyExtractor={(r) => String(r.id)}
          contentContainerStyle={{ padding: 12, gap: 10 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          ListHeaderComponent={
            <Text style={st.hello}>
              Xin chào, <Text style={{ fontWeight: '700' }}>{user?.fullName ?? user?.username}</Text>
            </Text>
          }
          ListEmptyComponent={
            rooms ? (
              <Empty
                icon="business-outline"
                title="Chưa có phòng máy nào"
                hint={user?.role === 'ROLE_TEACHER' ? 'Bạn chưa được quản trị viên phân công phòng máy.' : 'Thêm phòng máy trong Admin App trên máy tính.'}
              />
            ) : undefined
          }
          renderItem={({ item }) => <RoomCard room={item} />}
        />
      )}
    </View>
  );
}

function RoomCard({ room }: { room: Room }) {
  const ratio = room.computerCount ? room.onlineCount / room.computerCount : 0;
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/room/[id]', params: { id: String(room.id), name: room.roomName } })}
      style={({ pressed }) => [st.card, pressed && { opacity: 0.85 }]}
    >
      <View style={st.icon}>
        <Ionicons name="business" size={22} color={C.primary} />
      </View>
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={st.name} numberOfLines={1}>
          {room.roomName}
        </Text>
        <Text style={st.sub}>
          <Text style={{ color: C.ok, fontWeight: '700' }}>{room.onlineCount}</Text> / {room.computerCount} máy trực tuyến
          {room.ipSubnet ? ` · ${room.ipSubnet}` : ''}
        </Text>
        <View style={st.track}>
          <View style={[st.fill, { width: `${Math.round(ratio * 100)}%` }]} />
        </View>
      </View>
      <Ionicons name="chevron-forward" size={20} color={C.faint} />
    </Pressable>
  );
}

const st = StyleSheet.create({
  hello: { fontSize: 15, color: C.sub, marginBottom: 4 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: C.card,
    borderRadius: R.md,
    padding: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: C.border,
  },
  icon: { width: 44, height: 44, borderRadius: 12, backgroundColor: C.primarySoft, alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 16, fontWeight: '700', color: C.text },
  sub: { fontSize: 13, color: C.sub },
  track: { height: 5, backgroundColor: '#e2e8f0', borderRadius: 3, overflow: 'hidden' },
  fill: { height: 5, backgroundColor: C.ok },
});
