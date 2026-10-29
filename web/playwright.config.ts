import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Chromium is preinstalled in this environment; override with PW_CHROMIUM_PATH elsewhere.
const executablePath = process.env.PW_CHROMIUM_PATH ?? (process.env.CI ? undefined : '/opt/pw-browsers/chromium');
const launchOptions = executablePath ? { executablePath } : {};

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: `http://localhost:${PORT}`, launchOptions, trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], launchOptions } },
    // iPhone/Pixel emulation (viewport, touch, UA) on Chromium; real-device checks are manual.
    { name: 'iphone-13', use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium', launchOptions } },
    { name: 'pixel-7', use: { ...devices['Pixel 7'], launchOptions } },
  ],
  webServer: {
    command: 'npm run build -w web && npx tsx server/src/index.ts',
    cwd: root,
    url: `http://localhost:${PORT}/healthz`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    env: {
      PORT: String(PORT),
      PUBLIC_BASE_URL: `http://localhost:${PORT}`,
      PROJECT_ROOT: root,
      LLM_PROVIDER: 'fake',
      MAX_CONCURRENT_SESSIONS: '50',
      BUFFER_INTERVAL_MS: '300',
      BUFFER_MIN_INTERVAL_MS: '0',
      BUFFER_MAX_NEW_WORDS: '15',
      BUFFER_MIN_MEANINGFUL_WORDS: '3',
    },
  },
});
