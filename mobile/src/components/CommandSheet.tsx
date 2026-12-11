// Bảng lệnh cho các máy đã chọn (docs/03 Mục 2.3 + 22): khóa / mở khóa, nhắn tin, đăng xuất, khởi động lại / tắt máy,
// bật máy (Wake-on-LAN), hủy lệnh nguồn, mở web / chạy chương trình, gửi file.
import Ionicons from '@expo/vector-icons/Ionicons';
import * as DocumentPicker from 'expo-document-picker';
import { useEffect, useMemo, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api } from '../api/endpoints';
import { errorMessage } from '../api/http';
import type { Computer, ComputerEvent, LaunchKind, MessageLevel, PowerAction } from '../api/types';
import { MESSAGE_MAX, SEND_FILE_MAX_BYTES } from '../api/types';
import { formatBytes, POWER_LABEL, summarizeResult } from '../lib/format';
import { useTopic } from '../lib/hooks';
import { launchError, normalizeUrl, PROGRAM_PRESETS } from '../lib/launch';
import { C, R } from './theme';
import { toast } from './Toast';
import { Button, Chip, Field, Segmented, type IconName } from './ui';

type Step =
  | { kind: 'menu' }
  | { kind: 'lock' }
  | { kind: 'message' }
  | { kind: 'power'; action: PowerAction }
  | { kind: 'launch' }
  | { kind: 'file' }
  | { kind: 'result'; title: string; track: { type: 'LAUNCH_RESULT' | 'FILE_STATUS'; ids: Set<string> }; targets: number[] };

const DELAYS = [5, 30, 60, 120, 300];
const DURATIONS = [10, 15, 30, 60];
const MAX_FILES = 10;

export interface CommandSheetProps {
  visible: boolean;
  computers: Computer[];
  isAdmin: boolean;
  onClose: () => void;
  /** Gọi sau khi gửi lệnh thành công (vd. bỏ chọn). */
  onDone?: () => void;
}

export function CommandSheet({ visible, computers, isAdmin, onClose, onDone }: CommandSheetProps) {
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState<Step>({ kind: 'menu' });
  const [busy, setBusy] = useState(false);
  const ids = useMemo(() => computers.map((c) => c.id), [computers]);
  // Nghe kết quả mở web / gửi file ngay từ khi mở bảng (Agent trả lời trong vài ms – có thể trước khi REST trả về)
  const [events, setEvents] = useState<ComputerEvent[]>([]);
  useTopic<ComputerEvent>('/topic/computers/events', (ev) => {
    if (ev.type === 'LAUNCH_RESULT' || ev.type === 'FILE_STATUS') setEvents((cur) => [...cur.slice(-500), ev]);
  });

  const title =
    computers.length === 1 ? computers[0].computerName : `${computers.length} máy đã chọn`;

  const run = async (fn: () => Promise<string>) => {
    setBusy(true);
    try {
      const msg = await fn();
      toast(msg, 'ok');
      onDone?.();
      onClose();
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  // Giảng viên không đổi / hủy được lệnh khởi động lại – tắt máy do quản trị viên đặt (v1.19)
  const adminPowerPending = computers.some((c) => c.pendingPower && c.pendingPower.action !== 'LOGOFF');
  const anyPending = computers.some((c) => c.pendingPower);
  const canCancel = anyPending && (isAdmin || computers.every((c) => c.pendingPower?.action === 'LOGOFF'));
  const anyOffline = computers.some((c) => c.status === 'OFFLINE');

  const menu: { icon: IconName; label: string; color?: string; onPress: () => void; hidden?: boolean; disabled?: string }[] = [
    { icon: 'lock-closed', label: 'Khóa màn hình', onPress: () => setStep({ kind: 'lock' }) },
    {
      icon: 'lock-open',
      label: 'Mở khóa',
      onPress: () => run(async () => 'Mở khóa: ' + summarizeResult(await api.command(ids, 'UNLOCK_SCREEN'))),
    },
    { icon: 'chatbubble-ellipses', label: 'Gửi tin nhắn', onPress: () => setStep({ kind: 'message' }) },
    { icon: 'globe-outline', label: 'Mở web / chạy chương trình', onPress: () => setStep({ kind: 'launch' }) },
    { icon: 'document-attach', label: 'Gửi file', onPress: () => setStep({ kind: 'file' }) },
    {
      icon: 'log-out-outline',
      label: 'Đăng xuất Windows',
      onPress: () => setStep({ kind: 'power', action: 'LOGOFF' }),
      disabled: !isAdmin && adminPowerPending ? 'Có máy đang chờ khởi động lại / tắt do quản trị viên đặt' : undefined,
    },
    {
      icon: 'close-circle-outline',
      label: 'Hủy lệnh đang đếm ngược',
      hidden: !canCancel,
      onPress: () => run(async () => 'Đã hủy: ' + summarizeResult(await api.cancelPower(ids))),
    },
    {
      icon: 'flash-outline',
      label: 'Bật máy (Wake-on-LAN)',
      hidden: !anyOffline,
      onPress: () => run(async () => summarizeResult(await api.wakeOnLan(ids), true)),
    },
    { icon: 'refresh', label: 'Khởi động lại', color: C.warn, hidden: !isAdmin, onPress: () => setStep({ kind: 'power', action: 'REBOOT' }) },
    { icon: 'power', label: 'Tắt máy', color: C.danger, hidden: !isAdmin, onPress: () => setStep({ kind: 'power', action: 'SHUTDOWN' }) },
  ];

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={st.backdrop} onPress={busy ? undefined : onClose} />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[st.sheet, { paddingBottom: insets.bottom + 12 }]}>
          <View style={st.header}>
            {step.kind !== 'menu' && step.kind !== 'result' ? (
              <Pressable onPress={() => setStep({ kind: 'menu' })} hitSlop={10}>
                <Ionicons name="chevron-back" size={22} color={C.text} />
              </Pressable>
            ) : null}
            <Text style={st.title} numberOfLines={1}>
              {title}
            </Text>
            <Pressable onPress={onClose} hitSlop={10} disabled={busy}>
              <Ionicons name="close" size={22} color={C.sub} />
            </Pressable>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 520 }} contentContainerStyle={{ gap: 12 }}>
            {step.kind === 'menu' &&
              menu
                .filter((m) => !m.hidden)
                .map((m) => (
                  <Pressable
                    key={m.label}
                    onPress={m.disabled || busy ? undefined : m.onPress}
                    style={({ pressed }) => [st.item, pressed && { backgroundColor: '#f1f5f9' }, m.disabled ? { opacity: 0.45 } : null]}
                  >
                    <Ionicons name={m.icon} size={22} color={m.color ?? C.primary} />
                    <View style={{ flex: 1 }}>
                      <Text style={[st.itemText, m.color ? { color: m.color } : null]}>{m.label}</Text>
                      {m.disabled ? <Text style={st.hint}>{m.disabled}</Text> : null}
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={C.faint} />
                  </Pressable>
                ))}
            {step.kind === 'lock' && <LockForm busy={busy} onSubmit={(msg) => run(async () => 'Khóa: ' + summarizeResult(await api.command(ids, 'LOCK_SCREEN', msg)))} />}
            {step.kind === 'message' && (
              <MessageForm
                busy={busy}
                onSubmit={(text, level, dur) => run(async () => 'Tin nhắn: ' + summarizeResult(await api.sendMessage(ids, text, dur, level)))}
              />
            )}
            {step.kind === 'power' && (
              <PowerForm
                action={step.action}
                busy={busy}
                onSubmit={(delay, note) =>
                  run(async () => `${POWER_LABEL[step.action]}: ` + summarizeResult(await api.command(ids, step.action, note, delay)))
                }
              />
            )}
            {step.kind === 'launch' && (
              <LaunchForm
                busy={busy}
                onSubmit={async (kind, target, args) => {
                  setBusy(true);
                  try {
                    const r = await api.launch(ids, kind, target, args);
                    toast(summarizeResult(r), 'ok');
                    setStep({
                      kind: 'result',
                      title: kind === 'URL' ? `Mở ${target}` : `Chạy ${target}`,
                      track: { type: 'LAUNCH_RESULT', ids: new Set([r.id]) },
                      targets: r.dispatched,
                    });
                  } catch (e) {
                    toast(errorMessage(e), 'error');
                  } finally {
                    setBusy(false);
                  }
                }}
              />
            )}
            {step.kind === 'file' && (
              <FileForm
                ids={ids}
                onSent={(transferIds, targets, label) => {
                  setStep({ kind: 'result', title: label, track: { type: 'FILE_STATUS', ids: new Set(transferIds) }, targets });
                }}
              />
            )}
            {step.kind === 'result' && (
              <ResultView
                title={step.title}
                track={step.track}
                targets={step.targets}
                names={new Map(computers.map((c) => [c.id, c.computerName]))}
                events={events}
                onClose={() => {
                  onDone?.();
                  onClose();
                }}
              />
            )}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function LockForm({ busy, onSubmit }: { busy: boolean; onSubmit: (msg?: string) => void }) {
  const [msg, setMsg] = useState('');
  return (
    <>
      <Field label="Lời nhắn trên màn hình khóa (không bắt buộc)" value={msg} onChangeText={setMsg} maxLength={200} placeholder="Tập trung nghe giảng" />
      <Text style={st.hint}>Máy ngoại tuyến sẽ bị khóa ngay khi bật lên. Máy đang thi được bỏ qua.</Text>
      <Button title="Khóa màn hình" icon="lock-closed" loading={busy} onPress={() => onSubmit(msg.trim() || undefined)} />
    </>
  );
}

function MessageForm({ busy, onSubmit }: { busy: boolean; onSubmit: (text: string, level: MessageLevel, dur: number) => void }) {
  const [text, setText] = useState('');
  const [level, setLevel] = useState<MessageLevel>('INFO');
  const [dur, setDur] = useState(15);
  const err = text.trim().length === 0 ? null : text.length > MESSAGE_MAX ? `Tối đa ${MESSAGE_MAX} ký tự` : null;
  return (
    <>
      <Field label="Nội dung" value={text} onChangeText={setText} multiline maxLength={MESSAGE_MAX} placeholder="Còn 10 phút nữa nộp bài…" style={{ minHeight: 80, textAlignVertical: 'top' }} error={err} />
      <Text style={st.label}>Mức độ</Text>
      <View style={st.chips}>
        <Chip label="Thông thường" active={level === 'INFO'} onPress={() => setLevel('INFO')} />
        <Chip label="Lưu ý" active={level === 'WARNING'} color={C.warn} onPress={() => setLevel('WARNING')} />
        <Chip label="Khẩn" active={level === 'URGENT'} color={C.danger} onPress={() => setLevel('URGENT')} />
      </View>
      <Text style={st.label}>Hiện trong</Text>
      <View style={st.chips}>
        {DURATIONS.map((d) => (
          <Chip key={d} label={`${d} giây`} active={dur === d} onPress={() => setDur(d)} />
        ))}
      </View>
      <Button title="Gửi tin nhắn" icon="send" loading={busy} disabled={!text.trim() || !!err} onPress={() => onSubmit(text.trim(), level, dur)} />
    </>
  );
}

function PowerForm({ action, busy, onSubmit }: { action: PowerAction; busy: boolean; onSubmit: (delay: number, note?: string) => void }) {
  const [delay, setDelay] = useState(60);
  const [note, setNote] = useState('');
  const what = action === 'LOGOFF' ? 'đăng xuất phiên Windows (máy vẫn bật)' : action === 'REBOOT' ? 'khởi động lại máy' : 'tắt máy';
  return (
    <>
      <View style={st.warnBox}>
        <Ionicons name="warning" size={18} color="#92400e" />
        <Text style={st.warnText}>
          Các máy sẽ {what} sau thời gian đếm ngược. Sinh viên được nhắc lưu bài; bài chưa lưu có thể bị mất. Máy đang thi được bỏ qua.
        </Text>
      </View>
      <Text style={st.label}>Đếm ngược</Text>
      <View style={st.chips}>
        {DELAYS.map((d) => (
          <Chip key={d} label={d < 60 ? `${d} giây` : `${d / 60} phút`} active={delay === d} onPress={() => setDelay(d)} />
        ))}
      </View>
      <Field label="Ghi chú hiện trên máy (không bắt buộc)" value={note} onChangeText={setNote} maxLength={200} placeholder="Hết giờ thực hành, lưu bài nhé" />
      <Button
        title={`Xác nhận ${POWER_LABEL[action].toLowerCase()}`}
        icon={action === 'LOGOFF' ? 'log-out-outline' : action === 'REBOOT' ? 'refresh' : 'power'}
        variant={action === 'SHUTDOWN' ? 'danger' : 'warn'}
        loading={busy}
        onPress={() => onSubmit(delay, note.trim() || undefined)}
      />
    </>
  );
}

function LaunchForm({ busy, onSubmit }: { busy: boolean; onSubmit: (kind: LaunchKind, target: string, args?: string) => void }) {
  const [kind, setKind] = useState<LaunchKind>('URL');
  const [target, setTarget] = useState('');
  const [args, setArgs] = useState('');
  const [touched, setTouched] = useState(false);
  const finalTarget = kind === 'URL' ? normalizeUrl(target) : target.trim();
  const err = launchError(kind, finalTarget, args);
  return (
    <>
      <Segmented
        value={kind}
        onChange={(k) => {
          setKind(k);
          setTouched(false);
        }}
        options={[
          { value: 'URL', label: 'Trang web' },
          { value: 'PROGRAM', label: 'Chương trình' },
        ]}
      />
      <Field
        label={kind === 'URL' ? 'Địa chỉ trang web' : 'Tên / đường dẫn chương trình, thư mục, file'}
        value={target}
        onChangeText={(t) => {
          setTarget(t);
          setTouched(true);
        }}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType={kind === 'URL' ? 'url' : 'default'}
        placeholder={kind === 'URL' ? 'lms.vku.udn.vn' : 'notepad'}
        error={touched ? err : null}
      />
      {kind === 'PROGRAM' ? (
        <>
          <View style={st.chips}>
            {PROGRAM_PRESETS.map((p) => (
              <Chip
                key={p.label}
                label={p.label}
                active={target === p.target}
                onPress={() => {
                  setTarget(p.target);
                  setTouched(true);
                }}
              />
            ))}
          </View>
          <Field label="Tham số (không bắt buộc)" value={args} onChangeText={setArgs} autoCapitalize="none" autoCorrect={false} placeholder="C:\BaiTap\de.txt" />
        </>
      ) : null}
      <Button
        title={kind === 'URL' ? 'Mở trên các máy' : 'Chạy trên các máy'}
        icon="play"
        loading={busy}
        disabled={!!err}
        onPress={() => onSubmit(kind, finalTarget, kind === 'PROGRAM' ? args.trim() || undefined : undefined)}
      />
    </>
  );
}

type Picked = { uri: string; name: string; size: number; type: string; webFile?: Blob };

function FileForm({ ids, onSent }: { ids: number[]; onSent: (transferIds: string[], targets: number[], label: string) => void }) {
  const [files, setFiles] = useState<Picked[]>([]);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const pick = async () => {
    const r = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true });
    if (r.canceled) return;
    const added: Picked[] = r.assets.map((a) => ({
      uri: a.uri,
      name: a.name,
      size: a.size ?? a.file?.size ?? 0,
      type: a.mimeType ?? 'application/octet-stream',
      webFile: a.file,
    }));
    setFiles((cur) => {
      const merged = [...cur];
      for (const f of added) if (!merged.some((x) => x.name === f.name && x.size === f.size)) merged.push(f);
      return merged.slice(0, MAX_FILES);
    });
    setError(null);
  };

  const tooBig = files.find((f) => f.size > SEND_FILE_MAX_BYTES);
  const empty = files.find((f) => f.size === 0);
  const err = tooBig ? `“${tooBig.name}” vượt quá 50 MB` : empty ? `“${empty.name}” là file rỗng` : null;

  const send = async () => {
    const transferIds: string[] = [];
    let targets: number[] = [];
    setError(null);
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      setProgress(`Đang tải lên ${i + 1}/${files.length} · 0%`);
      try {
        const r = await api.sendFile(ids, f, (p) => setProgress(`Đang tải lên ${i + 1}/${files.length} · ${p}%`));
        transferIds.push(r.transferId);
        targets = r.dispatched;
      } catch (e) {
        setError(`Không gửi được “${f.name}”: ${errorMessage(e)}`);
        setProgress(null);
        if (transferIds.length) onSent(transferIds, targets, `Đã gửi ${transferIds.length}/${files.length} file`);
        return;
      }
    }
    setProgress(null);
    toast(`Đã gửi ${files.length} file tới ${targets.length} máy`, 'ok');
    onSent(transferIds, targets, files.length === 1 ? `Gửi “${files[0].name}”` : `Gửi ${files.length} file`);
  };

  return (
    <>
      <Text style={st.hint}>File được lưu vào thư mục Desktop\TaiLieu trên máy sinh viên. Tối đa {MAX_FILES} file, mỗi file ≤ 50 MB.</Text>
      {files.map((f) => (
        <View key={f.name + f.size} style={st.fileRow}>
          <Ionicons name="document-outline" size={18} color={C.sub} />
          <Text style={{ flex: 1, color: C.text }} numberOfLines={1}>
            {f.name}
          </Text>
          <Text style={st.hint}>{formatBytes(f.size)}</Text>
          {!progress ? (
            <Pressable onPress={() => setFiles((cur) => cur.filter((x) => x !== f))} hitSlop={8}>
              <Ionicons name="close-circle" size={18} color={C.faint} />
            </Pressable>
          ) : null}
        </View>
      ))}
      {err ? <Text style={{ color: C.danger }}>{err}</Text> : null}
      {error ? <Text style={{ color: C.danger }}>{error}</Text> : null}
      {progress ? <Text style={{ color: C.primary, fontWeight: '600' }}>{progress}</Text> : null}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button style={{ flex: 1 }} variant="secondary" title={files.length ? 'Thêm file' : 'Chọn file'} icon="add" onPress={pick} disabled={!!progress || files.length >= MAX_FILES} />
        <Button style={{ flex: 1 }} title="Gửi" icon="send" onPress={send} loading={!!progress} disabled={!files.length || !!err} />
      </View>
    </>
  );
}

export function tallyEvents(events: ComputerEvent[], track: { type: 'LAUNCH_RESULT' | 'FILE_STATUS'; ids: Set<string> }) {
  const rows = new Map<number, { ok: number; failed: number; detail: string | null }>();
  for (const ev of events) {
    if (ev.type !== track.type) continue;
    const id = track.type === 'LAUNCH_RESULT' ? ev.launchId : ev.transferId;
    if (!id || !track.ids.has(id)) continue;
    const ok = track.type === 'LAUNCH_RESULT' ? !!ev.ok : ev.state === 'SAVED';
    const r = rows.get(ev.computerId) ?? { ok: 0, failed: 0, detail: null };
    rows.set(ev.computerId, {
      ok: r.ok + (ok ? 1 : 0),
      failed: r.failed + (ok ? 0 : 1),
      detail: ok ? r.detail : (ev.error ?? ev.detail ?? 'Lỗi') || r.detail,
    });
  }
  return rows;
}

/** Kết quả từng máy cho mở web / gửi file (sự kiện LAUNCH_RESULT / FILE_STATUS trên /topic/computers/events). */
function ResultView({
  title,
  track,
  targets,
  names,
  events,
  onClose,
}: {
  title: string;
  track: { type: 'LAUNCH_RESULT' | 'FILE_STATUS'; ids: Set<string> };
  targets: number[];
  names: Map<number, string>;
  /** Mọi sự kiện máy nhận được từ lúc mở bảng lệnh – kết quả có thể về TRƯỚC khi màn này hiện. */
  events: ComputerEvent[];
  onClose: () => void;
}) {
  const [timedOut, setTimedOut] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setTimedOut(true), track.type === 'FILE_STATUS' ? 120_000 : 30_000);
    return () => clearTimeout(t);
  }, [track.type]);
  // computerId → { ok, failed, detail } (gửi nhiều file: đếm theo số file)
  const rows = useMemo(() => tallyEvents(events, track), [events, track]);
  const need = track.ids.size;
  const done = targets.filter((id) => {
    const r = rows.get(id);
    return r && r.ok + r.failed >= need;
  }).length;
  return (
    <>
      <Text style={[st.itemText, { fontWeight: '700' }]}>{title}</Text>
      <Text style={st.hint}>
        {done}/{targets.length} máy đã phản hồi{timedOut && done < targets.length ? ' · một số máy không phản hồi' : ''}
      </Text>
      {[...targets].sort((a, b) => (names.get(a) ?? '').localeCompare(names.get(b) ?? '', 'vi', { numeric: true })).map((id) => {
        const r = rows.get(id);
        const complete = r && r.ok + r.failed >= need;
        const icon: IconName = !r ? (timedOut ? 'help-circle' : 'time-outline') : r.failed ? 'close-circle' : complete ? 'checkmark-circle' : 'time-outline';
        const color = !r ? C.faint : r.failed ? C.danger : complete ? C.ok : C.faint;
        return (
          <View key={id} style={st.fileRow}>
            <Ionicons name={icon} size={18} color={color} />
            <Text style={{ flex: 1, color: C.text }}>{names.get(id) ?? `Máy #${id}`}</Text>
            <Text style={[st.hint, { maxWidth: 180 }]} numberOfLines={2}>
              {!r
                ? timedOut
                  ? 'Không phản hồi'
                  : 'Đang chờ…'
                : r.failed
                  ? r.detail ?? 'Lỗi'
                  : need > 1
                    ? `${r.ok}/${need} file`
                    : track.type === 'FILE_STATUS'
                      ? 'Đã lưu'
                      : 'Đã mở'}
            </Text>
          </View>
        );
      })}
      {!targets.length ? <Text style={st.hint}>Không có máy trực tuyến nào nhận lệnh.</Text> : null}
      <Button title="Xong" variant="secondary" onPress={onClose} />
    </>
  );
}

const st = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)' },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 18, borderTopRightRadius: 18, paddingHorizontal: 16, paddingTop: 12 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingBottom: 12 },
  title: { flex: 1, fontSize: 17, fontWeight: '700', color: C.text },
  item: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, paddingHorizontal: 6, borderRadius: R.sm },
  itemText: { fontSize: 15, color: C.text, fontWeight: '500' },
  hint: { fontSize: 12, color: C.sub },
  label: { fontSize: 13, fontWeight: '600', color: C.sub },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  warnBox: { flexDirection: 'row', gap: 8, backgroundColor: C.warnSoft, padding: 10, borderRadius: R.sm },
  warnText: { flex: 1, color: '#92400e', fontSize: 13 },
  fileRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
});
