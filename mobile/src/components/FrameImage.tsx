// Ảnh màn hình máy trạm – 2 lớp luân phiên (double buffer), như phần mềm điều khiển từ xa:
//  • Lớp TRƯỚC giữ ảnh đang hiện; khung mới giải mã ở lớp SAU (ẩn), xong mới đổi chỗ → không nhấp nháy.
//  • Đang giải mã mà có khung mới → chỉ nhớ khung MỚI NHẤT, KHÔNG đổi nguồn giữa chừng (đổi nguồn = hủy lần giải mã
//    đang chạy; khung tới dày hơn tốc độ giải mã thì không khung nào kịp hiện → hình "đứng"/giật).
//  • onShown = 1 khung đã vẽ lên màn hình (useRemoteStream ack lúc này → Server không dồn khung cho máy chậm).
// memo: chạm / rê ngón (render lại màn điều khiển) không đụng tới ảnh.
// v1.19: logic thuần ở lib/frameBuffer (có test) – sửa lỗi hình ĐỨNG HẲN khi khung lặp A → B → A.
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Image, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { initFrameBuf, onDecoded, onNewFrame, type FrameBuf } from '../lib/frameBuffer';

type Src = { uri: string };
const uriOf = (b64: string | null): Src | null => (b64 ? { uri: `data:image/jpeg;base64,${b64}` } : null);

export const FrameImage = memo(function FrameImage({
  b64,
  style,
  resizeMode = 'stretch',
  onShown,
}: {
  b64: string;
  style: StyleProp<ViewStyle>;
  resizeMode?: 'stretch' | 'contain';
  onShown?: () => void;
}) {
  const [buf, setBuf] = useState<FrameBuf>(() => initFrameBuf(b64));

  // khung mới (đổi prop) – cập nhật ngay trong lúc render (mẫu "state theo prop trước" của React, không cần effect)
  if (b64 !== buf.seen) setBuf(onNewFrame(buf, b64));

  // giữ nguyên object nguồn của từng lớp → render lại không làm ảnh tải lại
  const [k0, k1] = buf.keys;
  const src0 = useMemo(() => uriOf(k0), [k0]);
  const src1 = useMemo(() => uriOf(k1), [k1]);
  const srcs = [src0, src1];

  // khung hiện NGAY (đã có sẵn ở lớp kia, không cần giải mã) cũng là "đã vẽ" → báo ack / đếm fps
  const instantSeen = useRef(buf.instant);
  useEffect(() => {
    if (buf.instant === instantSeen.current) return;
    instantSeen.current = buf.instant;
    onShown?.();
  }, [buf.instant, onShown]);

  const done = (slot: number, ok: boolean) => {
    setBuf((cur) => onDecoded(cur, slot, ok));
    onShown?.(); // lỗi giải mã cũng báo để luồng không đứng
  };

  return (
    <View style={style}>
      {[0, 1].map((slot) =>
        srcs[slot] ? (
          <Image
            key={slot}
            source={srcs[slot] as Src}
            style={[StyleSheet.absoluteFill, { opacity: slot === buf.front ? 1 : 0, zIndex: slot === buf.front ? 1 : 0 }]}
            resizeMode={resizeMode}
            fadeDuration={0}
            onLoad={() => done(slot, true)}
            onError={() => done(slot, false)}
          />
        ) : null,
      )}
    </View>
  );
});
