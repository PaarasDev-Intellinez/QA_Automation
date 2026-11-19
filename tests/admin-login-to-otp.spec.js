
import 'dotenv/config';
import { test, expect } from '@playwright/test';
import { isDevKitRun, getRunInputs, waitForOtp } from './helpers/devkit-bridge.js';

test.setTimeout(90000);

const ADMIN_HOSTNAME = 'admin.practicelink.com';

const isAdminDashboardUrl = url =>
    url.hostname.toLowerCase() === ADMIN_HOSTNAME &&
    url.pathname.toLowerCase().includes('/dashboard/default');

test('PracticeLink Admin login reaches Auth0 OTP page', async ({ page }) => {
    // DevKit run (named-pipe bridge) or standalone CLI run (.env).
    // Throws early if the bridge configuration is partial or invalid.
    const devKitRun = isDevKitRun();
    console.log(
        devKitRun
            ? 'Execution mode: DevKit (OTP will be entered in DevKit).'
            : 'Execution mode: standalone CLI (test ends at the OTP page).'
    );

    // Credentials come from DevKit or, for standalone runs, from .env.
    const { username, password } = await getRunInputs('username', 'password');

    // Capture browser JavaScript errors.
    page.on('pageerror', error => {
        console.log('PAGE JAVASCRIPT ERROR:', error.message);
    });

    // Navigate to PracticeLink Admin.
    await page.goto('/');

    console.log('Navigated to PracticeLink Admin.');

    // Locate the Auth0 login controls.
    const usernameInput = page.getByLabel(/username or email address/i);

    const passwordInput = page.getByRole('textbox', {
        name: 'Password',
        exact: true
    });

    const signInButton = page.getByRole('button', {
        name: 'SIGN IN',
        exact: true
    });

    // Verify that the login form is visible.
    await expect(usernameInput).toBeVisible();
    await expect(passwordInput).toBeVisible();
    await expect(signInButton).toBeVisible();

    console.log('Auth0 login form is visible.');

    // Enter credentials and submit.
    await usernameInput.fill(username);
    await passwordInput.fill(password);

    await signInButton.click();

    console.log('Submitted login credentials.');

    // Locate the OTP field.
    const otpInput = page.locator(
        'input[autocomplete="one-time-code"], ' +
        'input[name="code"], ' +
        'input[id="code"], ' +
        'input[name="otp"]'
    ).first();

    // Wait until Auth0 displays the OTP verification page.
    await expect(otpInput).toBeVisible({
        timeout: 60000
    });

    console.log('AUTH0 OTP PAGE REACHED');

    if (!devKitRun) {
        // Standalone CLI run: reaching the OTP page is the success condition.
        console.log('Standalone run complete. OTP was not submitted.');
        return;
    }

    // Wait for the user to enter the OTP in DevKit.
    // The OTP value is never logged.
    const otp = await waitForOtp();
    await otpInput.fill(otp);

    const continueButton = page.getByRole('button', {
        name: 'Continue',
        exact: true
    });

    await expect(continueButton).toBeEnabled();
    await continueButton.click();

    console.log('MFA verification submitted.');

    // Login is complete once the Admin dashboard loads.
    await page.waitForURL(
        url => isAdminDashboardUrl(url),
        { timeout: 60000 }
    );

    await expect(page).toHaveURL(url => isAdminDashboardUrl(url));

    // Dashboard-loaded indicator: the Admin main menu (same selector as admin-dashboard.spec.js).
    // Visibility check only; this test performs no further navigation or actions.
    await expect(page.locator('#menu')).toBeVisible({ timeout: 30000 });

    console.log('MFA verification successful. Logged into PracticeLink Admin.');
    console.log('Admin Dashboard loaded. Stopping here.');
});
