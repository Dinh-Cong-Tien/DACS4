import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { C } from '../components/theme';
import { ToastHost } from '../components/Toast';
import { useAuth } from '../store/auth';

export default function RootLayout() {
  const phase = useAuth((s) => s.phase);
  const restore = useAuth((s) => s.restore);

  useEffect(() => {
    void restore();
  }, [restore]);

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      {phase === 'loading' ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bg }}>
          <ActivityIndicator color={C.primary} size="large" />
        </View>
      ) : (
        <Stack
          screenOptions={{
            headerTintColor: C.primary,
            headerTitleStyle: { color: C.text, fontWeight: '700' },
            contentStyle: { backgroundColor: C.bg },
            headerBackTitle: 'Quay lại',
          }}
        >
          <Stack.Protected guard={phase === 'in'}>
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen name="room/[id]" options={{ title: 'Phòng máy' }} />
            <Stack.Screen name="computer/[id]" options={{ title: 'Máy trạm' }} />
            <Stack.Screen name="exam/[id]" options={{ title: 'Ca thi' }} />
            <Stack.Screen name="chat/[roomId]" options={{ title: 'Tin nhắn' }} />
          </Stack.Protected>
          <Stack.Protected guard={phase === 'out'}>
            <Stack.Screen name="login" options={{ headerShown: false }} />
          </Stack.Protected>
        </Stack>
      )}
      <ToastHost />
    </SafeAreaProvider>
  );
}
