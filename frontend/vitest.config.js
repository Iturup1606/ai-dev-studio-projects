import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Dedicated test config — no PWA plugin, jsdom for component tests.
export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.js'],
    include: ['src/**/*.test.{js,jsx}'],
    css: false,
  },
});
