import 'dotenv/config';
import { test } from '@playwright/test';
import { getRunInputs } from './helpers/devkit-bridge.js';
import { createRunLog } from './helpers/run-log.js';
import { describeRunMode, logBrowserErrors, signInToAdmin } from './helpers/admin.js';

test.setTimeout(90000);

test('PracticeLink Admin login reaches Auth0 OTP page', async ({ page, baseURL }) => {
    const log = createRunLog('Admin Login to OTP');

    // Throws early if the DevKit bridge configuration is partial or invalid.
    log.start({ Target: baseURL, Mode: describeRunMode() });

    // Credentials come from DevKit or, for standalone runs, from .env.
    const { username, password } = await getRunInputs('username', 'password');

    logBrowserErrors(page, log, 'Admin');

    // DevKit runs complete MFA and stop once the dashboard has loaded.
    // Standalone runs stop at the MFA page: reaching it is the success condition.
    const outcome = await signInToAdmin(page, {
        baseURL,
        username,
        password,
        log,
        stopAtOtpWhenStandalone: true
    });

    const notes = {
        'stopped-at-otp': 'Standalone run ended at the MFA page (OTP not submitted).',
        'signed-in': 'MFA completed and Admin dashboard loaded. No further navigation performed.',
        'signed-in-without-mfa': 'Admin dashboard loaded (MFA not requested by this environment). No further navigation performed.'
    };
    log.finish(notes[outcome]);
});
