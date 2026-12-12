// FT-05 – lệnh do từng trang đăng ký để hiện trong bảng lệnh nhanh (Ctrl+K).
import { useEffect, useRef } from 'react';
import { create } from 'zustand';

export interface PaletteCommand {
  id: string;
  label: string;
  /** Nhóm hiển thị, vd. "Phòng máy". */
  group: string;
  /** Phím tắt hiển thị bên phải, vd. "L". */
  keys?: string;
  /** Từ khóa tìm thêm (không hiển thị). */
  keywords?: string;
  disabled?: boolean;
  run: () => void;
}

export const usePaletteCommands = create<{ owners: Record<string, PaletteCommand[]> }>(() => ({ owners: {} }));

/** Đăng ký lệnh của một trang trong lúc trang đang mở. `commands` có thể đổi mỗi lần render (luôn dùng bản mới nhất). */
export function useRegisterCommands(owner: string, commands: PaletteCommand[]) {
  const latest = useRef(commands);
  latest.current = commands;
  const sig = commands.map((c) => `${c.id}:${c.label}:${c.disabled ? 1 : 0}`).join('|');
  useEffect(() => {
    usePaletteCommands.setState((s) => ({
      owners: {
        ...s.owners,
        [owner]: latest.current.map((c) => ({ ...c, run: () => latest.current.find((x) => x.id === c.id)?.run() })),
      },
    }));
  }, [owner, sig]);
  useEffect(
    () => () =>
      usePaletteCommands.setState((s) => {
        const { [owner]: _gone, ...rest } = s.owners;
        return { owners: rest };
      }),
    [owner],
  );
}
