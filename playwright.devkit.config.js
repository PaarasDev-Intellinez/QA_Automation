// @ts-check
// Configuration used only for runs started from DevKit QA Automation
// (DevKit passes --config=playwright.devkit.config.js). Standalone runs keep using
// playwright.config.js unchanged.
//
// DevKit runs receive real credentials and the MFA code through the DevKit bridge.
// Playwright records typed values in several outputs — the HTML report stores
// `Fill "<value>"` step titles, traces store fill() parameters, and failure
// screenshots/page snapshots show field contents — so DevKit runs produce none of
// them. Live output comes from the list reporter, which DevKit redacts.
import { defineConfig } from '@playwright/test';
import baseConfig from './playwright.config.js';

export default defineConfig(baseConfig, {
    reporter: [['list']],
    retries: 0,
    // Delete each test's output folder (e.g. error-context.md) when the test ends.
    preserveOutput: 'never',
    use: {
        screenshot: 'off',
        trace: 'off',
        video: 'off'
    }
});
