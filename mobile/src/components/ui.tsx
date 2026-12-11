import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps, ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { C, R } from './theme';

export type IconName = ComponentProps<typeof Ionicons>['name'];

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.card, style]}>{children}</View>;
}

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'warn';
const VARIANT: Record<Variant, { bg: string; fg: string; border?: string }> = {
  primary: { bg: C.primary, fg: '#fff' },
  secondary: { bg: '#fff', fg: C.text, border: C.border },
  danger: { bg: C.danger, fg: '#fff' },
  warn: { bg: C.warn, fg: '#fff' },
  ghost: { bg: 'transparent', fg: C.primary },
};

export function Button({
  title,
  onPress,
  icon,
  variant = 'primary',
  loading,
  disabled,
  small,
  style,
}: {
  title: string;
  onPress?: () => void;
  icon?: IconName;
  variant?: Variant;
  loading?: boolean;
  disabled?: boolean;
  small?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const v = VARIANT[variant];
  const off = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={off ? undefined : onPress}
      style={({ pressed }) => [
        s.btn,
        small && s.btnSmall,
        { backgroundColor: v.bg, borderColor: v.border ?? v.bg, opacity: off ? 0.5 : pressed ? 0.8 : 1 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={v.fg} size="small" />
      ) : icon ? (
        <Ionicons name={icon} size={small ? 15 : 18} color={v.fg} />
      ) : null}
      <Text style={[s.btnText, small && { fontSize: 13 }, { color: v.fg }]} numberOfLines={1}>
        {title}
      </Text>
    </Pressable>
  );
}

export function Field({ label, error, ...props }: TextInputProps & { label?: string; error?: string | null }) {
  return (
    <View style={{ gap: 4 }}>
      {label ? <Text style={s.label}>{label}</Text> : null}
      <TextInput placeholderTextColor={C.faint} {...props} style={[s.input, error ? { borderColor: C.danger } : null, props.style]} />
      {error ? <Text style={s.error}>{error}</Text> : null}
    </View>
  );
}

export function Chip({ label, active, onPress, color }: { label: string; active?: boolean; onPress?: () => void; color?: string }) {
  const c = color ?? C.primary;
  return (
    <Pressable
      onPress={onPress}
      style={[s.chip, active ? { backgroundColor: c, borderColor: c } : null]}
      accessibilityRole="button"
      accessibilityState={{ selected: !!active }}
    >
      <Text style={[s.chipText, active ? { color: '#fff' } : null]}>{label}</Text>
    </Pressable>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string; badge?: number }[];
  onChange: (v: T) => void;
}) {
  return (
    <View style={s.seg}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={o.value} onPress={() => onChange(o.value)} style={[s.segItem, on && s.segOn]}>
            <Text style={[s.segText, on && { color: C.primary }]} numberOfLines={1}>
              {o.label}
            </Text>
            {o.badge ? (
              <View style={s.badge}>
                <Text style={s.badgeText}>{o.badge > 99 ? '99+' : o.badge}</Text>
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

export function Pill({ text, color, bg }: { text: string; color: string; bg?: string }) {
  return (
    <View style={[s.pill, { backgroundColor: bg ?? color + '22' }]}>
      <Text style={[s.pillText, { color }]} numberOfLines={1}>
        {text}
      </Text>
    </View>
  );
}

export function Empty({ icon = 'file-tray-outline', title, hint }: { icon?: IconName; title: string; hint?: string }) {
  return (
    <View style={s.empty}>
      <Ionicons name={icon} size={40} color={C.faint} />
      <Text style={s.emptyTitle}>{title}</Text>
      {hint ? <Text style={s.emptyHint}>{hint}</Text> : null}
    </View>
  );
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <View style={s.errBox}>
      <Ionicons name="alert-circle" size={20} color={C.danger} />
      <Text style={s.errText}>{message}</Text>
      {onRetry ? <Button small variant="secondary" title="Thử lại" onPress={onRetry} /> : null}
    </View>
  );
}

export function Loading({ label = 'Đang tải…' }: { label?: string }) {
  return (
    <View style={s.empty}>
      <ActivityIndicator color={C.primary} />
      <Text style={s.emptyHint}>{label}</Text>
    </View>
  );
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <View style={s.section}>
      <Text style={s.sectionText}>{children}</Text>
      {right}
    </View>
  );
}

export function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <View style={s.row}>
      <Text style={s.rowLabel}>{label}</Text>
      {typeof value === 'string' || typeof value === 'number' ? (
        <Text style={s.rowValue} selectable>
          {value}
        </Text>
      ) : (
        value
      )}
    </View>
  );
}

/** Thanh % CPU / RAM / Ổ đĩa (đỏ ≥ 90, cam ≥ 75). */
export function MeterBar({ label, value }: { label: string; value: number | null | undefined }) {
  const v = value == null ? null : Math.max(0, Math.min(100, value));
  const color = v == null ? C.faint : v >= 90 ? C.danger : v >= 75 ? C.warn : C.ok;
  return (
    <View style={{ gap: 4 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={s.rowLabel}>{label}</Text>
        <Text style={[s.rowValue, { color }]}>{v == null ? '—' : `${Math.round(v)}%`}</Text>
      </View>
      <View style={s.meterTrack}>
        <View style={[s.meterFill, { width: `${v ?? 0}%`, backgroundColor: color }]} />
      </View>
    </View>
  );
}

export const s = StyleSheet.create({
  card: { backgroundColor: C.card, borderRadius: R.md, padding: 14, borderWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: R.sm,
    borderWidth: 1,
  },
  btnSmall: { paddingHorizontal: 10, paddingVertical: 7 },
  btnText: { fontSize: 15, fontWeight: '600' },
  label: { fontSize: 13, fontWeight: '600', color: C.sub },
  input: {
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: R.sm,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: C.text,
    backgroundColor: '#fff',
  },
  error: { color: C.danger, fontSize: 12 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: '#fff',
  },
  chipText: { fontSize: 13, color: C.text, fontWeight: '500' },
  seg: { flexDirection: 'row', backgroundColor: '#e2e8f0', borderRadius: R.sm, padding: 3 },
  segItem: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 7, borderRadius: 6, gap: 4 },
  segOn: { backgroundColor: '#fff' },
  segText: { fontSize: 13, fontWeight: '600', color: C.sub },
  badge: { backgroundColor: C.danger, borderRadius: 999, minWidth: 18, paddingHorizontal: 4, alignItems: 'center' },
  badgeText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  pill: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, alignSelf: 'flex-start' },
  pillText: { fontSize: 12, fontWeight: '600' },
  empty: { alignItems: 'center', justifyContent: 'center', padding: 32, gap: 8 },
  emptyTitle: { fontSize: 15, fontWeight: '600', color: C.text, textAlign: 'center' },
  emptyHint: { fontSize: 13, color: C.sub, textAlign: 'center' },
  errBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: C.dangerSoft,
    padding: 12,
    borderRadius: R.sm,
    margin: 12,
  },
  errText: { flex: 1, color: '#7f1d1d', fontSize: 13 },
  section: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 16, marginBottom: 8 },
  sectionText: { fontSize: 13, fontWeight: '700', color: C.sub, textTransform: 'uppercase', letterSpacing: 0.5 },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6, gap: 12 },
  rowLabel: { fontSize: 14, color: C.sub },
  rowValue: { fontSize: 14, color: C.text, fontWeight: '500', flexShrink: 1, textAlign: 'right' },
  meterTrack: { height: 6, backgroundColor: '#e2e8f0', borderRadius: 3, overflow: 'hidden' },
  meterFill: { height: 6, borderRadius: 3 },
});
