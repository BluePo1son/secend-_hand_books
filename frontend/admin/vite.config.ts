import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const backendTarget = 'http://localhost:3000';

export default defineConfig({
  base: '/admin/',
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': backendTarget,
      '/health': backendTarget,
    },
  },
  preview: {
    port: 4173,
    proxy: {
      '/api': backendTarget,
      '/health': backendTarget,
    },
  },
  build: {
    // Internal admin console ships as one authenticated bundle; 800 kB raw keeps the M1 warning meaningful.
    chunkSizeWarningLimit: 800,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
