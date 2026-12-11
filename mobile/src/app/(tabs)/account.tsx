import Constants from 'expo-constants';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { api } from '../../api/endpoints';
import { errorMessage } from '../../api/http';
import { useConnection } from '../../api/realtime';
import { C } from '../../components/theme';
import { toast } from '../../components/Toast';
import { Button, Card, Field, Row, SectionTitle } from '../../components/ui';
import { useAuth } from '../../store/auth';

const CONN_LABEL = { idle: 'Chưa kết nối', connecting: 'Đang kết nối…', connected: 'Đã kết nối', reconnecting: 'Đang kết nối lại…' } as const;

/** BCrypt chỉ dùng 72 byte đầu (docs/03 Mục 1.3). */
const utf8Bytes = (s: string) => s.split('').reduce((n, ch) => n + (ch.charCodeAt(0) < 0x80 ? 1 : ch.charCodeAt(0) < 0x800 ? 2 : 3), 0);

export default function AccountScreen() {
  const user = useAuth((s) => s.user);
  const serverUrl = useAuth((s) => s.serverUrl);
  const logout = useAuth((s) => s.logout);
  const conn = useConnection((s) => s.state);
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);

  const pwError =
    !next ? null : next.length < 8 ? 'Tối thiểu 8 ký tự' : utf8Bytes(next) > 72 ? 'Quá dài (tối đa 72 byte)' : next === cur ? 'Phải khác mật khẩu hiện tại' : null;
  const againError = again && again !== next ? 'Mật khẩu nhập lại không khớp' : null;

  const change = async () => {
    setBusy(true);
    try {
      await api.changePassword(cur, next);
      toast('Đã đổi mật khẩu', 'ok');
      setCur('');
      setNext('');
      setAgain('');
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={{ padding: 12, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
      <Card>
        <Text style={{ fontSize: 18, fontWeight: '800', color: C.text }}>{user?.fullName}</Text>
        <Text style={{ color: C.sub, marginBottom: 8 }}>
          @{user?.username} · {user?.role === 'ROLE_ADMIN' ? 'Quản trị viên' : 'Giảng viên'}
        </Text>
        <Row label="Máy chủ" value={serverUrl} />
        <Row label="Realtime" value={CONN_LABEL[conn]} />
        <Row label="Phòng được phân công" value={user?.allRooms ? 'Tất cả' : String(user?.roomIds?.length ?? 0)} />
        <Row label="Phiên bản app" value={Constants.expoConfig?.version ?? '1.0.0'} />
      </Card>

      <SectionTitle>Đổi mật khẩu</SectionTitle>
      <Card style={{ gap: 12 }}>
        <Field label="Mật khẩu hiện tại" value={cur} onChangeText={setCur} secureTextEntry />
        <Field label="Mật khẩu mới" value={next} onChangeText={setNext} secureTextEntry error={pwError} />
        <Field label="Nhập lại mật khẩu mới" value={again} onChangeText={setAgain} secureTextEntry error={againError} />
        <Button title="Đổi mật khẩu" icon="key-outline" loading={busy} disabled={!cur || !next || !!pwError || again !== next} onPress={change} />
      </Card>

      <View style={{ height: 20 }} />
      <Button title="Đăng xuất" icon="log-out-outline" variant="secondary" onPress={() => void logout('manual')} />
    </ScrollView>
  );
}
