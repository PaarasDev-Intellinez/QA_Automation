
// @ts-check
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({

  // Location of our test files
  testDir: './tests',

  // Execute tests sequentially for now
  fullyParallel: false,
  workers: 1,

  // Retry failed tests only in CI
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,

  // Generate HTML reports
  reporter: 'html',

  // Common browser settings
  use: {
    // PracticeLink Admin environment under test. Specs derive the Admin host
    // from this value. DevKit sets PL_ADMIN_BASE_URL from the environment chosen
    // for the run (automation-catalog.json "environments"); standalone runs may
    // set it too, and default to Development.
    baseURL: process.env.PL_ADMIN_BASE_URL || 'https://pldevadmin.practicelink.com',

    screenshot: 'only-on-failure',
    trace: 'on-first-retry',
  },

  // Start with Chromium only
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
