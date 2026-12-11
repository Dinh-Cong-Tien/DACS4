import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { api } from '../../api/endpoints';
import { errorMessage } from '../../api/http';
import type { ResourceAlert, ResourceAlertEvent } from '../../api/types';
import { ConnBanner } from '../../components/ConnBanner';
import { C, R } from '../../components/theme';
import { toast } from '../../components/Toast';
import { Button, Empty, ErrorBox, Loading, Pill, Segmented } from '../../components/ui';
import { formatDateTime, METRIC_LABEL, timeAgo } from '../../lib/format';
import { useAutoLoad, useTopic } from '../../lib/hooks';

type Filter = 'OPEN' | 'ALL';

export default function AlertsScreen() {
  const [filter, setFilter] = useState<Filter>('OPEN');
  const [list, setList] = useState<ResourceAlert[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [acking, setAcking] = useState<number | null>(null);

  // v1.19: chỉ nhận kết quả của lần tải MỚI NHẤT – đổi "Đang mở" ↔ "Tất cả" nhanh mà phản hồi cũ về sau
  // thì trước đây danh sách của bộ lọc cũ đè lên bộ lọc đang chọn (tab "Đang mở" hiện cả cảnh báo đã hết).
  const seq = useRef(0);
  const load = useCallback(async () => {
    const my = ++seq.current;
    try {
      const data = await api.alerts(filter, 100);
      if (my !== seq.current) return;
      setList(data);
      setError(null);
    } catch (e) {
      if (my === seq.current) setError(errorMessage(e));
    }
  }, [filter]);

  useAutoLoad(load);

  useTopic<ResourceAlertEvent>('/topic/alerts', (ev) => {
    setList((cur) => {
      if (!cur) return cur;
      const rest = cur.filter((a) => a.id !== ev.alert.id);
      if (filter === 'OPEN' && ev.alert.status !== 'OPEN') return rest;
      return [ev.alert, ...rest].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    });
  });

  const ack = async (a: ResourceAlert) => {
    setAcking(a.id);
    try {
      const updated = await api.ackAlert(a.id);
      setList((cur) => cur?.map((x) => (x.id === a.id ? updated : x)) ?? cur);
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setAcking(null);
    }
  };

  return (
    <View style={{ flex: 1 }}>
      <ConnBanner />
      <View style={{ padding: 12, paddingBottom: 0 }}>
        <Segmented
          value={filter}
          onChange={(f) => {
            if (f === filter) return;
            setList(null);
            setFilter(f);
          }}
          options={[
            { value: 'OPEN', label: 'Đang mở' },
            { value: 'ALL', label: 'Tất cả' },
          ]}
        />
      </View>
      {error ? <ErrorBox message={error} onRetry={load} /> : null}
      {list === null && !error ? (
        <Loading />
      ) : (
        <FlatList
          data={list ?? []}
          keyExtractor={(a) => String(a.id)}
          contentContainerStyle={{ padding: 12, gap: 10 }}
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
          ListEmptyComponent={list ? <Empty icon="checkmark-done-circle-outline" title="Không có cảnh báo" hint="Máy trạm đang hoạt động bình thường." /> : undefined}
          renderItem={({ item: a }) => {
            const open = a.status === 'OPEN';
            return (
              <Pressable
                onPress={() => router.push({ pathname: '/computer/[id]', params: { id: String(a.computerId) } })}
                style={[st.card, open && !a.acknowledgedAt ? { borderLeftColor: C.danger } : null]}
              >
                <View style={st.head}>
                  <Ionicons name="speedometer-outline" size={18} color={open ? C.danger : C.faint} />
                  <Text style={st.name}>{a.computerName}</Text>
                  <Pill text={open ? 'Đang mở' : 'Đã hết'} color={open ? C.danger : C.ok} />
                </View>
                <Text style={st.body}>
                  {METRIC_LABEL[a.metric]} vượt ngưỡng {Math.round(a.thresholdPercent)}% · đỉnh {Math.round(a.peakPercent)}%
                </Text>
                <Text style={st.meta}>
                  Bắt đầu {formatDateTime(a.startedAt)} ({timeAgo(a.startedAt)})
                  {a.resolvedAt ? ` · kết thúc ${formatDateTime(a.resolvedAt)}` : ''}
                </Text>
                {a.acknowledgedBy ? (
                  <Text style={st.meta}>
                    Đã xem bởi {a.acknowledgedBy} lúc {formatDateTime(a.acknowledgedAt)}
                  </Text>
                ) : open ? (
                  <Button small variant="secondary" icon="eye-outline" title="Đánh dấu đã xem" loading={acking === a.id} onPress={() => ack(a)} style={{ alignSelf: 'flex-start', marginTop: 4 }} />
                ) : null}
              </Pressable>
            );
          }}
        />
      )}
    </View>
  );
}

const st = StyleSheet.create({
  card: {
    backgroundColor: C.card,
    borderRadius: R.md,
    padding: 12,
    gap: 4,
    borderLeftWidth: 4,
    borderLeftColor: C.border,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { flex: 1, fontSize: 15, fontWeight: '700', color: C.text },
  body: { fontSize: 14, color: C.text },
  meta: { fontSize: 12, color: C.sub },
});
