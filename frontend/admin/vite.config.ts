import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: '/admin/',
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/health': 'http://localhost:3000',
    },
  },
  preview: {
    port: 4173,
    proxy: {
      '/health': 'http://localhost:3000',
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
