import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// Dev server proxy: /api và /ws được chuyển tới backend (mặc định http://localhost:8080)
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const backend = env.VITE_BACKEND_URL || 'http://localhost:8080'
  return {
    plugins: [react()],
    server: {
      host: true,
      port: 5173,
      proxy: {
        '/api': { target: backend, changeOrigin: true },
        '/ws': {
          target: backend.replace(/^http/, 'ws'),
          ws: true,
          changeOrigin: true,
          configure: (proxy) => {
            proxy.on('error', (_err) => {
              // Bỏ qua log khi client đóng tab hoặc F5 ngắt socket đột ngột
            })
          },
        },
      },
    },
    build: { chunkSizeWarningLimit: 900 },
  }
})
