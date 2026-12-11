// Tin nhắn 2 chiều với sinh viên (docs/03 Mục 16): cả phòng hoặc 1 máy. Giảng viên trả lời 1 máy (16.3) / nhắn cả phòng (SEND_MESSAGE).
import Ionicons from '@expo/vector-icons/Ionicons';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api } from '../../api/endpoints';
import { errorMessage } from '../../api/http';
import type { Computer, RoomMessage, RoomMessageEvent } from '../../api/types';
import { MESSAGE_MAX } from '../../api/types';
import { ConnBanner } from '../../components/ConnBanner';
import { C } from '../../components/theme';
import { toast } from '../../components/Toast';
import { Empty, ErrorBox, Loading } from '../../components/ui';
import { formatDateTime } from '../../lib/format';
import { useAutoLoad, useTopic } from '../../lib/hooks';
import { useAuth } from '../../store/auth';

type ChatRow = RoomMessage & { count: number; readCount: number };

export default function ChatScreen() {
  const params = useLocalSearchParams<{ roomId: string; computerId?: string; name?: string }>();
  const roomId = Number(params.roomId);
  const computerId = params.computerId ? Number(params.computerId) : undefined;
  const isTeacher = useAuth((s) => s.user?.role === 'ROLE_TEACHER');
  const insets = useSafeAreaInsets();
  const [list, setList] = useState<RoomMessage[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [replyTo, setReplyTo] = useState<RoomMessage | null>(null);
  const ref = useRef<FlatList<ChatRow>>(null);

  const markRead = useCallback(() => {
    if (isTeacher) void api.markMessagesRead(roomId, computerId).catch(() => undefined);
  }, [isTeacher, roomId, computerId]);

  const load = useCallback(async () => {
    try {
      const msgs = await api.roomMessages(roomId, { computerId, limit: 200 });
      setList(msgs);
      setError(null);
      if (msgs.some((m) => m.direction === 'STUDENT' && !m.readAt)) markRead();
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [roomId, computerId, markRead]);

  useAutoLoad(load);

  useTopic<RoomMessageEvent>(`/topic/rooms/${roomId}/messages`, (ev) => {
    if (ev.event === 'NEW') {
      if (computerId != null && ev.message.computerId !== computerId) return;
      setList((cur) => (cur && !cur.some((m) => m.id === ev.message.id) ? [...cur, ev.message] : cur));
      if (ev.message.direction === 'STUDENT') markRead();
    } else {
      const ids = new Set(ev.ids);
      const at = new Date().toISOString();
      setList((cur) => cur?.map((m) => (ids.has(m.id) && !m.readAt ? { ...m, readAt: at } : m)) ?? cur);
    }
  });

  // Tin TEACHER gửi N máy = N dòng cùng messageId → khi xem cả phòng gộp lại thành 1 bong bóng
  const rows = useMemo(() => {
    if (!list) return [];
    const one = (m: RoomMessage): ChatRow => ({ ...m, count: 1, readCount: m.readAt ? 1 : 0 });
    if (computerId != null) return list.map(one);
    const seen = new Map<string, ChatRow>();
    const out: ChatRow[] = [];
    for (const m of list) {
      if (m.direction === 'TEACHER' && m.messageId) {
        const g = seen.get(m.messageId);
        if (g) {
          g.count += 1;
          g.readCount += m.readAt ? 1 : 0;
          continue;
        }
        const copy = one(m);
        seen.set(m.messageId, copy);
        out.push(copy);
      } else out.push(one(m));
    }
    return out;
  }, [list, computerId]);

  const send = async () => {
    const body = text.trim();
    if (!body) return;
    setSending(true);
    try {
      const target = computerId ?? replyTo?.computerId;
      if (target != null && isTeacher) {
        await api.replyComputer(target, body, 'INFO', replyTo?.messageId ?? replyTo?.replyTo ?? null);
      } else {
        // Cả phòng (hoặc quản trị viên): thông báo SEND_MESSAGE tới các máy đang bật của phòng
        const pcs: Computer[] = await api.computers(roomId);
        const ids = computerId != null ? [computerId] : pcs.filter((c) => c.status !== 'OFFLINE').map((c) => c.id);
        if (!ids.length) throw new Error('Không có máy nào đang bật trong phòng.');
        const r = await api.sendMessage(ids, body, 30, 'INFO');
        if (!r.dispatched.length) throw new Error('Máy đang ngoại tuyến, chưa gửi được.');
      }
      setText('');
      setReplyTo(null);
      if (!isTeacher) void load(); // tin SEND_MESSAGE của quản trị viên cũng được lưu – tải lại để thấy ngay
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setSending(false);
    }
  };

  const title = computerId != null ? `Nhắn ${params.name ?? 'máy'}` : `Tin nhắn${params.name ? ' · ' + params.name : ''}`;

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
      <Stack.Screen options={{ title }} />
      <ConnBanner />
      {error ? <ErrorBox message={error} onRetry={load} /> : null}
      {list === null && !error ? (
        <Loading />
      ) : (
        <FlatList
          ref={ref}
          data={rows}
          keyExtractor={(m) => String(m.id)}
          contentContainerStyle={{ padding: 12, gap: 8, flexGrow: 1 }}
          onContentSizeChange={() => ref.current?.scrollToEnd({ animated: false })}
          ListEmptyComponent={<Empty icon="chatbubbles-outline" title="Chưa có tin nhắn" hint="Tin nhắn của sinh viên gửi từ máy trạm sẽ hiện ở đây." />}
          renderItem={({ item: m }) => {
            const mine = m.direction === 'TEACHER';
            return (
              <Pressable
                onLongPress={() => !mine && isTeacher && computerId == null && setReplyTo(m)}
                style={[st.bubble, mine ? st.mine : st.theirs]}
              >
                <Text style={[st.who, mine && { color: '#dbeafe' }]}>
                  {mine
                    ? `${m.senderName ?? 'Giảng viên'} → ${m.count > 1 ? `${m.count} máy` : m.computerName}`
                    : `${m.studentName ?? m.computerName}${m.studentName ? ' · ' + m.computerName : ''}`}
                </Text>
                <Text style={[st.body, mine && { color: '#fff' }]}>{m.body}</Text>
                <Text style={[st.meta, mine && { color: '#bfdbfe' }]}>
                  {formatDateTime(m.createdAt)}
                  {mine
                    ? m.count > 1
                      ? ` · ${m.readCount}/${m.count} đã hiểu`
                      : m.readAt
                        ? ' · đã hiểu'
                        : ''
                    : m.readAt
                      ? ''
                      : ' · mới'}
                </Text>
                {!mine && isTeacher && computerId == null ? <Text style={st.hint}>Nhấn giữ để trả lời riêng</Text> : null}
              </Pressable>
            );
          }}
        />
      )}
      <View style={[st.composer, { paddingBottom: insets.bottom + 8 }]}>
        {replyTo ? (
          <View style={st.reply}>
            <Text style={{ flex: 1, color: C.sub, fontSize: 12 }} numberOfLines={1}>
              Trả lời {replyTo.studentName ?? replyTo.computerName}: {replyTo.body}
            </Text>
            <Pressable onPress={() => setReplyTo(null)} hitSlop={8}>
              <Ionicons name="close" size={16} color={C.sub} />
            </Pressable>
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder={computerId != null || replyTo ? 'Nhắn riêng máy này…' : 'Nhắn cả phòng (máy đang bật)…'}
            placeholderTextColor={C.faint}
            multiline
            maxLength={MESSAGE_MAX}
            style={st.input}
          />
          <Pressable accessibilityRole="button" accessibilityLabel="Gửi" onPress={send} disabled={sending || !text.trim()} style={[st.send, (sending || !text.trim()) && { opacity: 0.5 }]}>
            <Ionicons name="send" size={18} color="#fff" />
          </Pressable>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const st = StyleSheet.create({
  bubble: { maxWidth: '85%', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8, gap: 2 },
  mine: { alignSelf: 'flex-end', backgroundColor: C.primary, borderBottomRightRadius: 4 },
  theirs: { alignSelf: 'flex-start', backgroundColor: '#fff', borderBottomLeftRadius: 4 },
  who: { fontSize: 12, fontWeight: '700', color: C.sub },
  body: { fontSize: 15, color: C.text },
  meta: { fontSize: 11, color: C.faint },
  hint: { fontSize: 10, color: C.faint, fontStyle: 'italic' },
  composer: { backgroundColor: '#fff', paddingHorizontal: 12, paddingTop: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.border, gap: 6 },
  reply: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.bg, borderRadius: 8, padding: 6 },
  input: {
    flex: 1,
    maxHeight: 110,
    minHeight: 40,
    backgroundColor: C.bg,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 10,
    fontSize: 15,
    color: C.text,
  },
  send: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' },
});
