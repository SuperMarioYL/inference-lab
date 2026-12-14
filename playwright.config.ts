import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  workers: 1,
  use: {
    offline: true,
    viewport: { width: 1586, height: 992 },
    launchOptions: { args: ['--enable-gpu', '--gl=angle'] },
  },
})
