import { defineConfig } from 'vitest/config';

// Chỉ test phần logic thuần trong src/lib (không cần giả lập React Native).
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
