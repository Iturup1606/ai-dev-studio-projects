import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Dedicated test config — no PWA plugin, jsdom for component tests.
export default defineConfig({
  plugins: [react()],
  // __APP_VERSION__ определяется через Vite define в проде (vite.config.js).
  // В тестах плагина PWA/define нет — задаём заглушку, иначе AuthGate падает
  // с ReferenceError на строке версии.
  define: {
    __APP_VERSION__: JSON.stringify('test'),
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.js'],
    include: ['src/**/*.test.{js,jsx}'],
    css: false,
  },
});
