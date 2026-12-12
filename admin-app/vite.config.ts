import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import electron from 'vite-plugin-electron';

// Preload chạy với sandbox: true → bắt buộc build ra 1 file CommonJS (docs/06 Mục 0).
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [
    react(),
    // e2e (FT-14): chỉ chạy UI trong trình duyệt, không mở Electron
    mode !== 'test' && mode !== 'e2e' &&
      electron([
        {
          entry: 'electron/main.ts',
          vite: { build: { outDir: 'dist-electron', rollupOptions: { external: ['electron'] } } },
        },
        {
          // KHÔNG dùng `entry` ở đây: plugin sẽ tự thêm lib.formats ["es"] (vì "type": "module") và Vite GỘP mảng
          // thành ["es","cjs"] → 2 bản cùng ghi preload.cjs, bản ESM ghi sau làm preload lỗi cú pháp trong sandbox
          // (window.labmaster mất → Trình chiếu báo "chưa tải xong quyền"). Chỉ khai báo lib bên dưới = đúng 1 bản CJS.
          onstart({ reload }) {
            reload();
          },
          vite: {
            build: {
              outDir: 'dist-electron',
              // package.json "type": "module" khiến plugin mặc định build ESM → phải ép lib CommonJS.
              lib: { entry: 'electron/preload.ts', formats: ['cjs'], fileName: () => 'preload.cjs' },
              rollupOptions: {
                external: ['electron'],
                output: { inlineDynamicImports: true },
              },
            },
          },
        },
      ]),
  ],
  server: { port: 5173, strictPort: true },
  test: { environment: 'node', include: ['src/**/*.test.ts', 'electron/**/*.test.ts'] },
}));
