import Ionicons from '@expo/vector-icons/Ionicons';
import { memo } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import type { Computer } from '../api/types';
import { countdown, POWER_LABEL, STATUS_COLOR, STATUS_LABEL } from '../lib/format';
import { C, R } from './theme';

interface Props {
  computer: Computer;
  selected: boolean;
  selecting: boolean;
  thumb?: string | null;
  handRaised?: boolean;
  now: number;
  onPress: (c: Computer) => void;
  onLongPress: (c: Computer) => void;
}

function TileImpl({ computer: c, selected, selecting, thumb, handRaised, now, onPress, onLongPress }: Props) {
  const color = STATUS_COLOR[c.status];
  const m = c.latestMetrics;
  return (
    <Pressable
      onPress={() => onPress(c)}
      onLongPress={() => onLongPress(c)}
      style={({ pressed }) => [st.tile, selected && st.selected, pressed && { opacity: 0.85 }]}
    >
      {thumb !== undefined ? (
        <View style={st.thumbBox}>
          {thumb ? (
            <Image source={{ uri: `data:image/jpeg;base64,${thumb}` }} style={st.thumb} resizeMode="cover" />
          ) : (
            <Ionicons name={c.status === 'OFFLINE' ? 'power' : 'desktop-outline'} size={26} color={C.faint} />
          )}
        </View>
      ) : null}
      <View style={st.head}>
        <View style={[st.dot, { backgroundColor: color }]} />
        <Text style={st.name} numberOfLines={1}>
          {c.computerName}
        </Text>
        {handRaised ? <Ionicons name="hand-left" size={16} color={C.warn} /> : null}
        {selecting ? (
          <Ionicons name={selected ? 'checkmark-circle' : 'ellipse-outline'} size={20} color={selected ? C.primary : C.faint} />
        ) : null}
      </View>
      <Text style={[st.status, { color }]} numberOfLines={1}>
        {c.status === 'OFFLINE' && c.lockRequested ? 'Sẽ khóa khi bật' : STATUS_LABEL[c.status]}
      </Text>
      {c.pendingPower ? (
        <Text style={st.power} numberOfLines={1}>
          {POWER_LABEL[c.pendingPower.action]} sau {countdown(c.pendingPower.executeAt, now)}
        </Text>
      ) : c.activeApp ? (
        <Text style={st.sub} numberOfLines={1}>
          {c.activeApp.title || c.activeApp.process}
        </Text>
      ) : c.windowsUser && c.status !== 'OFFLINE' ? (
        <Text style={st.sub} numberOfLines={1}>
          {c.windowsUser}
        </Text>
      ) : null}
      {m && thumb === undefined ? (
        <Text style={st.metrics}>
          CPU {Math.round(m.cpuPercent)}% · RAM {Math.round(m.ramPercent)}%
        </Text>
      ) : null}
    </Pressable>
  );
}

export const ComputerTile = memo(TileImpl);

const st = StyleSheet.create({
  tile: {
    flex: 1,
    backgroundColor: C.card,
    borderRadius: R.md,
    padding: 10,
    gap: 3,
    borderWidth: 2,
    borderColor: 'transparent',
    margin: 4,
    minHeight: 84,
  },
  selected: { borderColor: C.primary, backgroundColor: '#eff6ff' },
  thumbBox: {
    aspectRatio: 16 / 9,
    backgroundColor: '#e2e8f0',
    borderRadius: 6,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  thumb: { width: '100%', height: '100%' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  name: { flex: 1, fontSize: 14, fontWeight: '700', color: C.text },
  status: { fontSize: 12, fontWeight: '600' },
  sub: { fontSize: 12, color: C.sub },
  power: { fontSize: 12, color: C.danger, fontWeight: '600' },
  metrics: { fontSize: 11, color: C.faint },
});
