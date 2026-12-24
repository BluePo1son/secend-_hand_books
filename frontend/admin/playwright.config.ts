import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

const adminRoot = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(adminRoot, '../../backend');
const apiPort = process.env.E2E_API_PORT ?? '3100';
const webPort = process.env.E2E_WEB_PORT ?? '5174';
const baseURL = process.env.E2E_BASE_URL ?? `http://127.0.0.1:${webPort}`;
const channel = process.env.PLAYWRIGHT_CHANNEL || undefined;
const inheritedEnv = Object.fromEntries(
  Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
);
const databaseUrl = process.env.DATABASE_URL ?? '';
let databaseName = '';
try {
  databaseName = new URL(databaseUrl.replace(/^postgresql:/, 'postgres:')).pathname.replace(/^\//, '');
} catch {
  databaseName = '';
}
if (!databaseName.endsWith('_test')) {
  throw new Error('E2E refuses to start without an isolated DATABASE_URL whose database name ends with _test.');
}

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 12_000 },
  reporter: process.env.CI
    ? [['line'], ['html', { open: 'never', outputFolder: 'playwright-report' }]]
    : 'list',
  use: {
    baseURL,
    headless: true,
    channel,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    video: 'off',
  },
  outputDir: 'test-results',
  webServer: [
    {
      command: 'node dist/main.js',
      cwd: backendRoot,
      env: { ...inheritedEnv, PORT: apiPort, DATABASE_URL: databaseUrl },
      url: `http://127.0.0.1:${apiPort}/health/ready`,
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: `node node_modules/vite/bin/vite.js --host 127.0.0.1 --port ${webPort}`,
      cwd: adminRoot,
      env: {
        ...inheritedEnv,
        ADMIN_PROXY_TARGET: `http://127.0.0.1:${apiPort}`,
      },
      url: `${baseURL}/admin/`,
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
