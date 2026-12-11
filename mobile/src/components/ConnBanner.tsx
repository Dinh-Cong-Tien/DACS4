import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useConnection } from '../api/realtime';
import { C } from './theme';

/** Dải báo mất kết nối realtime (STOMP) – dữ liệu trên màn hình có thể cũ cho tới khi kết nối lại. */
export function ConnBanner() {
  const state = useConnection((s) => s.state);
  if (state === 'connected' || state === 'idle') return null;
  return (
    <View style={st.bar}>
      <ActivityIndicator size="small" color="#92400e" />
      <Text style={st.text}>
        {state === 'reconnecting' ? 'Mất kết nối máy chủ – đang kết nối lại…' : 'Đang kết nối máy chủ…'}
      </Text>
    </View>
  );
}

const st = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.warnSoft, paddingHorizontal: 12, paddingVertical: 6 },
  text: { color: '#92400e', fontSize: 13, fontWeight: '500' },
});
