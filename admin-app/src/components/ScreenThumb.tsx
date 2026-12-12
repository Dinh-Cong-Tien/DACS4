import { Camera, Loader2, Maximize2, MonitorOff, WifiOff } from "lucide-react";
import type { ComputerStatus } from "../api/types";
import { thumbKind, useThumbs } from "../store/thumbnailStore";
import { cx, toast } from "./ui";
import { useRef } from "react";
import { useInView } from "../hooks/useInView";

/** Tên file ảnh lưu: "LAB01-PC05_2026-11-20_09-30-15.jpg" (giờ chụp theo máy giảng viên) – hàm thuần để test. */
export function snapshotFileName(name: string, at: number): string {
  const d = new Date(at);
  const p = (n: number) => String(n).padStart(2, "0");
  const safe = name.replace(/[\/:*?"<>|\s]+/g, "_") || "may";
  return `${safe}_${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}.jpg`;
}

/** v1.7: lưu ảnh đang hiển thị thành file JPEG (bằng chứng vi phạm…). */
function saveSnapshot(name: string, src: string, at: number) {
  const a = document.createElement("a");
  a.href = src;
  a.download = snapshotFileName(name, at);
  document.body.appendChild(a);
  a.click();
  a.remove();
  toast("success", "Đã lưu ảnh màn hình", a.download);
}

/**
 * Ô ảnh màn hình 16:9 ở đầu thẻ máy (lưới giám sát, v1.2).
 * Chỉ select ảnh của chính máy này → ảnh máy khác đến không re-render ô này.
 */
export function ScreenThumb({
  id,
  name,
  status,
  onOpen,
}: {
  id: number;
  name: string;
  status: ComputerStatus;
  onOpen: () => void;
}) {
  // FT-11: ngoài vùng nhìn thấy → giữ khung cũ, không re-render khi có ảnh mới (đỡ giải mã JPEG của máy không xem)
  const box = useRef<HTMLDivElement>(null);
  const inView = useInView(box);
  const frozen = useRef<ReturnType<typeof useThumbs.getState>["items"][number]>(undefined);
  const thumb = useThumbs((s) => (inView ? (frozen.current = s.items[id]) : frozen.current));
  // Selector trả chuỗi nguyên thủy: chỉ re-render khi nhãn hiển thị thực sự đổi.
  const view = useThumbs((s) => {
    const v = thumbKind(s.items[id], status, s.now, s.since, s.roomId != null);
    return v.kind === "recent" || v.kind === "stale"
      ? `${v.kind}:${v.ageSec}`
      : v.kind;
  });
  const [kind, age] = view.split(":") as [string, string | undefined];
  const offline = kind === "offline";
  const showImg = !!thumb && !offline && kind !== "off";
  const clickable = !offline && kind !== "off";

  return (
    <div ref={box} className="group/thumb relative">
      <button
        type="button"
        disabled={!clickable}
        onClick={(e) => {
          e.stopPropagation();
          onOpen();
        }}
        title={
          clickable
            ? `Mở màn hình ${name} để xem và điều khiển`
            : offline
              ? "Máy đang ngoại tuyến"
              : undefined
        }
        className={cx(
          "group/screen relative block aspect-video w-full overflow-hidden rounded-t-[17px] border-b border-line text-left",
          "bg-[#05080f]",
          clickable ? "cursor-pointer" : "cursor-default",
        )}
      >
        {showImg && (
          <img
            src={thumb.src}
            alt={`Màn hình ${name}`}
            draggable={false}
            decoding="async"
            className={cx(
              "absolute inset-0 h-full w-full object-cover transition-opacity",
              kind === "stale" && "opacity-35 grayscale",
            )}
          />
        )}

        {!showImg && (
          <div className="surface-grid absolute inset-0 opacity-70 [mask-image:radial-gradient(ellipse_at_center,black,transparent_85%)]" />
        )}
        {offline && (
          // Trạng thái "Ngoại tuyến" đã có ở nhãn của thẻ → chỉ hiện biểu tượng mờ, không lặp chữ.
          <div
            className="absolute inset-0 grid place-items-center text-[#8998b2]/60"
            aria-label="Không có hình – máy ngoại tuyến"
          >
            <MonitorOff className="h-6 w-6" />
          </div>
        )}
        {kind === "waiting" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-2xs text-white/55">
            <Loader2 className="h-5 w-5 animate-spin text-[#7da2ff]" />
            Đang chờ hình...
          </div>
        )}
        {(kind === "nosignal" || kind === "stale") && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-white/75">
            <WifiOff className="h-5 w-5" />
            <span className="text-2xs font-medium">
              {kind === "stale"
                ? "Hình đã cũ – mất tín hiệu"
                : "Không có tín hiệu"}
            </span>
          </div>
        )}

        {showImg && kind === "live" && (
          <span className="absolute left-2 top-2 flex items-center gap-1.5 rounded-md bg-black/60 px-1.5 py-0.5 text-[11px] font-semibold leading-4 text-white/90 backdrop-blur">
            {/* Chấm tĩnh: lưới 30 ảnh mà chấm nào cũng nhấp nháy thì cảnh báo thật (viền đỏ) không còn nổi bật. */}
            <span className="inline-flex h-1.5 w-1.5 rounded-full bg-[#34d399]" />
            Trực tiếp
          </span>
        )}
        {showImg && kind === "recent" && (
          <span className="num absolute left-2 top-2 rounded-md bg-black/60 px-1.5 py-0.5 text-[11px] leading-4 text-white/80 backdrop-blur">
            {age} giây trước
          </span>
        )}

        {clickable && (
          <span className="pointer-events-none absolute inset-0 grid place-items-center bg-black/0 opacity-0 transition group-hover/screen:bg-black/35 group-hover/screen:opacity-100">
            <span className="flex items-center gap-1.5 rounded-lg bg-white/15 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur">
              <Maximize2 className="h-3.5 w-3.5" /> Điều khiển
            </span>
          </span>
        )}
      </button>
      {showImg && kind !== "stale" && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            saveSnapshot(name, thumb.src, thumb.at);
          }}
          title={`Lưu ảnh màn hình ${name} (chụp lúc ${new Date(thumb.at).toLocaleTimeString("vi-VN")})`}
          aria-label={`Lưu ảnh màn hình ${name}`}
          className="absolute right-2 top-2 grid h-7 w-7 place-items-center rounded-md bg-black/60 text-white/85 opacity-0 backdrop-blur transition hover:bg-black/80 hover:text-white focus-visible:opacity-100 group-hover/thumb:opacity-100"
        >
          <Camera className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}
