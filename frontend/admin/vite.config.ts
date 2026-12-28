import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const backendTarget =
  (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env
    ?.ADMIN_PROXY_TARGET ?? 'http://localhost:3000';

export default defineConfig({
  base: '/admin/',
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': backendTarget,
      '/health': backendTarget,
      '/uploads': backendTarget,
    },
  },
  preview: {
    port: 4173,
    proxy: {
      '/api': backendTarget,
      '/health': backendTarget,
      '/uploads': backendTarget,
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          const modulePath = id.replace(/\\/g, '/');
          if (/\/node_modules\/(react|react-dom|scheduler)\//.test(modulePath)) {
            return 'react-vendor';
          }
          return undefined;
        },
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['./src/test/setup.ts'],
    testTimeout: 15000,
    hookTimeout: 15000,
  },
});
