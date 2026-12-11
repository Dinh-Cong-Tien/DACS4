// Ca thi: trạng thái + đồng hồ, bắt đầu / kết thúc (giảng viên), bảng điểm và vi phạm realtime (rung khi có vi phạm).
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Platform, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { api } from '../../api/endpoints';
import { errorMessage } from '../../api/http';
import type { ExamAlertEvent, ExamResults, ExamStatusEvent, ExamSummary, Submission } from '../../api/types';
import { ConnBanner } from '../../components/ConnBanner';
import { C, R } from '../../components/theme';
import { toast } from '../../components/Toast';
import { Button, Card, ErrorBox, Loading, Pill, Row, SectionTitle, Segmented } from '../../components/ui';
import { countdown, EXAM_STATUS_LABEL, formatDateTime, formatScore, formatTime, parseTime, VIOLATION_LABEL } from '../../lib/format';
import { useNow, useAutoLoad, useTopic } from '../../lib/hooks';
import { useAuth } from '../../store/auth';

type Tab = 'scores' | 'violations' | 'missing';

export default function ExamScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const examId = Number(id);
  const isTeacher = useAuth((s) => s.user?.role === 'ROLE_TEACHER');
  const now = useNow(1000);
  const [exam, setExam] = useState<ExamSummary | null>(null);
  const [res, setRes] = useState<ExamResults | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<Tab>('scores');
  const [busy, setBusy] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);

  const load = useCallback(async () => {
    try {
      const [e, r] = await Promise.all([api.exam(examId), api.examResults(examId)]);
      setExam(e);
      setRes(r);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [examId]);

  useAutoLoad(load);

  useTopic<ExamStatusEvent>(`/topic/exams/${examId}/status`, (ev) => {
    setExam((cur) => (cur ? { ...cur, status: ev.status } : cur));
    if (ev.status === 'FINISHED' || ev.status === 'ACTIVE') void load();
  });
  useTopic<Submission>(`/topic/exams/${examId}/submissions`, (s) => {
    setRes((cur) =>
      cur
        ? {
            ...cur,
            submissions: [...cur.submissions.filter((x) => x.computerId !== s.computerId), s],
            notSubmitted: cur.notSubmitted.filter((x) => x.computerId !== s.computerId),
          }
        : cur,
    );
  });
  useTopic<ExamAlertEvent>(`/topic/exams/${examId}/alerts`, (a) => {
    setRes((cur) => (cur ? { ...cur, violations: [a, ...cur.violations] } : cur));
    if (a.severity !== 'INFO') {
      toast(`⚠ ${a.computerName}: ${VIOLATION_LABEL[a.violationType] ?? a.violationType}`, 'error');
      if (Platform.OS !== 'web') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => undefined);
    }
  });

  const submissions = useMemo(
    () => [...(res?.submissions ?? [])].sort((a, b) => a.computerName.localeCompare(b.computerName, 'vi', { numeric: true })),
    [res],
  );
  const avg = submissions.length ? submissions.reduce((n, s) => n + (s.finalScore ?? s.score), 0) / submissions.length : null;

  const start = async () => {
    setBusy(true);
    try {
      const r = await api.startExam(examId);
      toast(`Đã phát đề tới ${r.dispatched} máy${r.skippedOffline.length ? ` · ${r.skippedOffline.length} máy ngoại tuyến (nhận đề khi bật)` : ''}`, 'ok');
      await load();
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  const end = async () => {
    setBusy(true);
    try {
      await api.endExam(examId);
      toast('Đang thu bài – các máy tự nộp trong 10 giây', 'ok');
      setExam((cur) => (cur ? { ...cur, status: 'ENDING' } : cur));
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setBusy(false);
      setConfirmEnd(false);
    }
  };

  if (!exam) return error ? <ErrorBox message={error} onRetry={load} /> : <Loading />;
  const startedAt = parseTime(exam.startedAt);
  const endsAt = startedAt != null ? new Date(startedAt + exam.durationMinutes * 60_000).toISOString() : null;
  const live = exam.status === 'ACTIVE' || exam.status === 'ENDING';

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen options={{ title: exam.title }} />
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
        <Card style={{ gap: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Pill text={EXAM_STATUS_LABEL[exam.status]} color={live ? C.violet : exam.status === 'FINISHED' ? C.ok : C.sub} />
            {exam.status === 'ACTIVE' && endsAt ? (
              <Text style={st.clock}>
                <Ionicons name="timer-outline" size={18} /> {countdown(endsAt, now)}
              </Text>
            ) : null}
          </View>
          <Row label="Thời lượng" value={`${exam.durationMinutes} phút`} />
          {exam.startedAt ? <Row label="Bắt đầu" value={formatDateTime(exam.startedAt)} /> : null}
          {exam.endedAt ? <Row label="Kết thúc" value={formatDateTime(exam.endedAt)} /> : null}
          {exam.createdByUsername ? <Row label="Người tạo" value={exam.createdByUsername} /> : null}
          <Row label="Đã nộp" value={`${submissions.length} bài${res?.notSubmitted.length ? ` · ${res.notSubmitted.length} máy chưa nộp` : ''}`} />
          {avg != null ? <Row label="Điểm trung bình" value={formatScore(avg)} /> : null}
          {isTeacher && exam.status === 'DRAFT' ? (
            <Button title="Bắt đầu ca thi" icon="play" loading={busy} onPress={start} style={{ marginTop: 8 }} />
          ) : null}
          {isTeacher && exam.status === 'ACTIVE' ? (
            confirmEnd ? (
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                <Button style={{ flex: 1 }} variant="secondary" title="Hủy" onPress={() => setConfirmEnd(false)} />
                <Button style={{ flex: 1 }} variant="danger" title="Thu bài ngay" loading={busy} onPress={end} />
              </View>
            ) : (
              <Button variant="danger" title="Kết thúc ca thi" icon="stop" onPress={() => setConfirmEnd(true)} style={{ marginTop: 8 }} />
            )
          ) : null}
        </Card>

        <View style={{ marginTop: 12 }}>
          <Segmented
            value={tab}
            onChange={setTab}
            options={[
              { value: 'scores', label: `Bài nộp ${submissions.length}` },
              { value: 'violations', label: 'Vi phạm', badge: res?.violations.length },
              { value: 'missing', label: `Chưa nộp ${res?.notSubmitted.length ?? 0}` },
            ]}
          />
        </View>

        {tab === 'scores' ? (
          <>
            <SectionTitle>Bảng điểm</SectionTitle>
            <Card style={{ padding: 0 }}>
              {submissions.length ? (
                submissions.map((s, i) => (
                  <View key={s.computerId} style={[st.line, i > 0 && st.sep]}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontWeight: '600', color: C.text }} numberOfLines={1}>
                        {s.studentName || s.computerName}
                      </Text>
                      <Text style={{ fontSize: 12, color: C.sub }}>
                        {s.computerName}
                        {s.studentCode ? ` · ${s.studentCode}` : ''} · {formatTime(s.submittedAt)}
                        {s.autoSubmitted ? ' · tự nộp' : ''}
                        {s.variantCode != null ? ` · mã ${s.variantCode}` : ''}
                      </Text>
                    </View>
                    {s.riskLevel && s.riskLevel !== 'NONE' ? (
                      <Pill text={`Rủi ro ${s.riskScore ?? ''}`} color={s.riskLevel === 'HIGH' ? C.danger : s.riskLevel === 'MEDIUM' ? C.warn : C.sub} />
                    ) : null}
                    <View style={{ alignItems: 'flex-end', minWidth: 52 }}>
                      <Text style={st.score}>{formatScore(s.finalScore ?? s.score)}</Text>
                      <Text style={{ fontSize: 11, color: C.sub }}>
                        {s.correctCount}/{s.totalQuestions} câu
                      </Text>
                    </View>
                  </View>
                ))
              ) : (
                <Text style={{ padding: 14, color: C.sub }}>Chưa có bài nộp.</Text>
              )}
            </Card>
          </>
        ) : tab === 'violations' ? (
          <>
            <SectionTitle>Vi phạm</SectionTitle>
            <Card style={{ padding: 0 }}>
              {res?.violations.length ? (
                res.violations.map((v, i) => (
                  <View key={`${v.computerId}-${v.detectedAt}-${i}`} style={[st.line, i > 0 && st.sep]}>
                    <Ionicons name="warning" size={18} color={C.danger} />
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontWeight: '600', color: C.text }}>
                        {v.computerName} · {VIOLATION_LABEL[v.violationType] ?? v.violationType}
                      </Text>
                      {v.details ? (
                        <Text style={{ fontSize: 12, color: C.sub }} numberOfLines={2}>
                          {v.details}
                        </Text>
                      ) : null}
                    </View>
                    <Text style={{ fontSize: 12, color: C.sub }}>{formatTime(v.detectedAt)}</Text>
                  </View>
                ))
              ) : (
                <Text style={{ padding: 14, color: C.sub }}>Không có vi phạm.</Text>
              )}
            </Card>
          </>
        ) : (
          <>
            <SectionTitle>Máy chưa nộp</SectionTitle>
            <Card style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {res?.notSubmitted.length ? (
                res.notSubmitted.map((n) => <Pill key={n.computerId} text={n.computerName} color={C.warn} />)
              ) : (
                <Text style={{ color: C.sub }}>Tất cả máy đã nộp.</Text>
              )}
            </Card>
          </>
        )}
      </ScrollView>
    </View>
  );
}

const st = StyleSheet.create({
  clock: { fontSize: 20, fontWeight: '800', color: C.violet, marginLeft: 'auto', fontVariant: ['tabular-nums'] },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 10 },
  sep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.border },
  score: { fontSize: 18, fontWeight: '800', color: C.primary },
  card: { borderRadius: R.md },
});
