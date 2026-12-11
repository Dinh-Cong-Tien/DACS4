import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { errorMessage } from '../api/http';
import { C } from '../components/theme';
import { Button, Card, Field } from '../components/ui';
import { useAuth } from '../store/auth';

export default function LoginScreen() {
  const saved = useAuth((s) => s.serverUrl);
  const lastUsername = useAuth((s) => s.lastUsername);
  const notice = useAuth((s) => s.notice);
  const login = useAuth((s) => s.login);
  const [server, setServer] = useState(saved.replace(/^http:\/\//, ''));
  const [username, setUsername] = useState(lastUsername);
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!server.trim() || !username.trim() || !password) {
      setError('Nhập đủ địa chỉ máy chủ, tên đăng nhập và mật khẩu.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await login(server, username, password);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={st.wrap} keyboardShouldPersistTaps="handled">
          <View style={st.brand}>
            <View style={st.logo}>
              <Ionicons name="desktop" size={34} color="#fff" />
            </View>
            <Text style={st.title}>Hybrid LabMaster</Text>
            <Text style={st.sub}>Quản lý phòng máy trên điện thoại</Text>
          </View>
          <Card style={{ gap: 14 }}>
            {notice ? <Text style={st.notice}>{notice}</Text> : null}
            <Field
              label="Máy chủ"
              value={server}
              onChangeText={setServer}
              placeholder="192.168.1.10:8080"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
            />
            <Field
              label="Tên đăng nhập"
              value={username}
              onChangeText={setUsername}
              autoCapitalize="none"
              autoCorrect={false}
              textContentType="username"
              placeholder="teacher"
            />
            <View>
              <Field
                label="Mật khẩu"
                value={password}
                onChangeText={setPassword}
                secureTextEntry={!showPw}
                textContentType="password"
                onSubmitEditing={submit}
                returnKeyType="go"
              />
              <Ionicons
                name={showPw ? 'eye-off-outline' : 'eye-outline'}
                size={20}
                color={C.sub}
                style={st.eye}
                onPress={() => setShowPw((v) => !v)}
                accessibilityLabel={showPw ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
              />
            </View>
            {error ? <Text style={st.error}>{error}</Text> : null}
            <Button title="Đăng nhập" icon="log-in-outline" loading={busy} onPress={submit} />
          </Card>
          <Text style={st.help}>
            Điện thoại cần kết nối cùng mạng Wi-Fi / LAN với máy chủ (hoặc qua VPN). Địa chỉ máy chủ là IP của máy chạy
            start_server.bat, cổng mặc định 8080.
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  wrap: { padding: 20, gap: 20, flexGrow: 1, justifyContent: 'center', maxWidth: 480, width: '100%', alignSelf: 'center' },
  brand: { alignItems: 'center', gap: 6 },
  logo: { width: 64, height: 64, borderRadius: 18, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 24, fontWeight: '800', color: C.text },
  sub: { fontSize: 14, color: C.sub },
  notice: { backgroundColor: C.warnSoft, color: '#92400e', padding: 10, borderRadius: 8, fontSize: 13 },
  error: { color: C.danger, fontSize: 13 },
  eye: { position: 'absolute', right: 12, bottom: 11 },
  help: { fontSize: 12, color: C.sub, textAlign: 'center', lineHeight: 18 },
});
