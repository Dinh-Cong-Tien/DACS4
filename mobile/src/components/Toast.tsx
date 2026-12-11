import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { create } from 'zustand';
import { C } from './theme';

type Kind = 'ok' | 'error' | 'info';
interface ToastItem {
  id: number;
  kind: Kind;
  text: string;
}
const useToasts = create<{ items: ToastItem[] }>(() => ({ items: [] }));
let seq = 1;

export function toast(text: string, kind: Kind = 'ok') {
  const id = seq++;
  useToasts.setState((s) => ({ items: [...s.items.slice(-2), { id, kind, text }] }));
  setTimeout(() => useToasts.setState((s) => ({ items: s.items.filter((t) => t.id !== id) })), kind === 'error' ? 6000 : 3500);
}

const ICON = { ok: 'checkmark-circle', error: 'alert-circle', info: 'information-circle' } as const;
const COLOR = { ok: C.ok, error: C.danger, info: C.primary } as const;

export function ToastHost() {
  const items = useToasts((s) => s.items);
  const insets = useSafeAreaInsets();
  if (!items.length) return null;
  return (
    <View pointerEvents="box-none" style={[st.wrap, { bottom: insets.bottom + 70 }]}>
      {items.map((t) => (
        <Pressable
          key={t.id}
          onPress={() => useToasts.setState((s) => ({ items: s.items.filter((x) => x.id !== t.id) }))}
          style={st.toast}
        >
          <Ionicons name={ICON[t.kind]} size={20} color={COLOR[t.kind]} />
          <Text style={st.text}>{t.text}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const st = StyleSheet.create({
  wrap: { position: 'absolute', left: 12, right: 12, gap: 8, zIndex: 1000 },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#1e293b',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 6,
  },
  text: { color: '#fff', fontSize: 14, flex: 1 },
});
