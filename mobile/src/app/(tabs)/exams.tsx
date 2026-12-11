import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, RefreshControl, SectionList, StyleSheet, Text, View } from 'react-native';
import { api } from '../../api/endpoints';
import { errorMessage } from '../../api/http';
import type { ExamStatus, ExamSummary, Room } from '../../api/types';
import { ConnBanner } from '../../components/ConnBanner';
import { C, R } from '../../components/theme';
import { Empty, ErrorBox, Loading, Pill } from '../../components/ui';
import { EXAM_STATUS_LABEL, formatDateTime } from '../../lib/format';
import { useAutoLoad } from '../../lib/hooks';

const COLOR: Record<ExamStatus, string> = { DRAFT: C.sub, ACTIVE: C.violet, ENDING: C.warn, FINISHED: C.ok };

export default function ExamsScreen() {
  const [exams, setExams] = useState<ExamSummary[] | null>(null);
  const [rooms, setRooms] = useState<Map<number, string>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const [list, rs] = await Promise.all([api.exams(), api.rooms().catch(() => [] as Room[])]);
      setExams(list);
      setRooms(new Map(rs.map((r) => [r.id, r.roomName])));
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);

  useAutoLoad(load);

  const sections = useMemo(() => {
    const list = exams ?? [];
    const live = list.filter((e) => e.status === 'ACTIVE' || e.status === 'ENDING');
    const draft = list.filter((e) => e.status === 'DRAFT');
    const done = list
      .filter((e) => e.status === 'FINISHED')
      .sort((a, b) => (b.endedAt ?? '').localeCompare(a.endedAt ?? ''))
      .slice(0, 30);
    return [
      { title: 'Đang diễn ra', data: live },
      { title: 'Chưa bắt đầu', data: draft },
      { title: 'Đã kết thúc (30 ca gần nhất)', data: done },
    ].filter((s) => s.data.length);
  }, [exams]);

  return (
    <View style={{ flex: 1 }}>
      <ConnBanner />
      {error ? <ErrorBox message={error} onRetry={load} /> : null}
      {exams === null && !error ? (
        <Loading />
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(e) => String(e.id)}
          contentContainerStyle={{ padding: 12, gap: 8 }}
          stickySectionHeadersEnabled={false}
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
          ListEmptyComponent={exams ? <Empty icon="school-outline" title="Chưa có ca thi" hint="Tạo đề và ca thi trong Admin App trên máy tính." /> : undefined}
          renderSectionHeader={({ section }) => <Text style={st.section}>{section.title}</Text>}
          renderItem={({ item: e }) => (
            <Pressable onPress={() => router.push({ pathname: '/exam/[id]', params: { id: String(e.id) } })} style={({ pressed }) => [st.card, pressed && { opacity: 0.85 }]}>
              <View style={st.head}>
                <Text style={st.title} numberOfLines={2}>
                  {e.title}
                </Text>
                <Pill text={EXAM_STATUS_LABEL[e.status]} color={COLOR[e.status]} />
              </View>
              <Text style={st.meta}>
                {e.roomId != null ? (rooms.get(e.roomId) ?? `Phòng #${e.roomId}`) + ' · ' : ''}
                {e.durationMinutes} phút · {e.submissionCount} bài nộp
              </Text>
              {e.startedAt ? (
                <Text style={st.meta}>
                  <Ionicons name="time-outline" size={12} /> Bắt đầu {formatDateTime(e.startedAt)}
                  {e.endedAt ? ` · kết thúc ${formatDateTime(e.endedAt)}` : ''}
                </Text>
              ) : null}
            </Pressable>
          )}
        />
      )}
    </View>
  );
}

const st = StyleSheet.create({
  section: { fontSize: 13, fontWeight: '700', color: C.sub, textTransform: 'uppercase', marginTop: 8, marginBottom: 2 },
  card: { backgroundColor: C.card, borderRadius: R.md, padding: 12, gap: 4, borderWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  title: { flex: 1, fontSize: 15, fontWeight: '700', color: C.text },
  meta: { fontSize: 12, color: C.sub },
});
