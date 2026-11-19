// Shared PracticeLink Admin flows: sign-in with Auth0 MFA, Kendo main-menu
// navigation and server-request waits. The Admin host is always derived from
// the configured baseURL (playwright.config.js), never hardcoded.
//
// Nothing here logs credentials, the OTP or other run inputs.

import { expect } from '@playwright/test';
import { isDevKitRun, waitForOtp } from './devkit-bridge.js';

const SIGN_IN_RESULT_TIMEOUT_MS = 90000;
const DASHBOARD_TIMEOUT_MS = 60000;

const OTP_INPUT_SELECTOR =
    'input[autocomplete="one-time-code"], ' +
    'input[name="code"], ' +
    'input[id="code"], ' +
    'input[name="otp"]';

// Auth0 error messages (Universal Login and classic Lock). Only their
// visibility is used; their text is never logged.
const AUTH0_ERROR_SELECTOR =
    '#error-element-username, ' +
    '#error-element-password, ' +
    '#error-element-code, ' +
    '.ulp-input-error-message, ' +
    '.auth0-global-message-error';

/**
 * Auth0 Universal Login page (/u/login) on any environment:
 * admin uses auth.practicelink.com, pldevadmin uses dev-auth.practicelink.com;
 * Auth0-hosted domains (containing "auth0") are accepted too.
 */
export const isAuth0LoginUrl = url =>
    /^([a-z0-9-]+-)?auth\.practicelink\.com$|auth0/i.test(url.hostname) &&
    url.pathname.toLowerCase().startsWith('/u/login');

/** Human-readable description of how the run gets its inputs. */
export function describeRunMode() {
    return isDevKitRun()
        ? 'DevKit (inputs and OTP supplied from DevKit)'
        : 'Standalone CLI (inputs from .env; MFA cannot be completed)';
}

/** Forwards browser JavaScript errors to the run log as warnings. */
export function logBrowserErrors(page, log, label) {
    page.on('pageerror', error => {
        const firstLine = String(error && error.message).split('\n')[0].slice(0, 300);
        log.warn(`${label} page JavaScript error: ${firstLine}`);
    });
}

/**
 * Signs in to PracticeLink Admin through Auth0, completing MFA with the OTP
 * entered in DevKit when it is requested.
 *
 * @param {import('@playwright/test').Page} page
 * @param {object} options
 * @param {string} options.baseURL   Playwright baseURL fixture value.
 * @param {string} options.username
 * @param {string} options.password
 * @param {ReturnType<import('./run-log.js').createRunLog>} options.log
 * @param {boolean} [options.stopAtOtpWhenStandalone]  Standalone runs end at the MFA page instead of failing.
 * @returns {Promise<'signed-in' | 'signed-in-without-mfa' | 'stopped-at-otp'>}
 */
export async function signInToAdmin(page, {
    baseURL,
    username,
    password,
    log,
    stopAtOtpWhenStandalone = false
}) {
    const adminHost = new URL(baseURL).hostname.toLowerCase();
    const isAdminDashboardUrl = url =>
        url.hostname.toLowerCase() === adminHost &&
        url.pathname.toLowerCase().includes('/dashboard/default');

    const usernameInput = page.getByLabel(/username or email address/i);
    const passwordInput = page.getByRole('textbox', { name: 'Password', exact: true });
    const signInButton = page.getByRole('button', { name: 'SIGN IN', exact: true });
    const otpInput = page.locator(OTP_INPUT_SELECTOR).first();
    const auth0Error = page.locator(AUTH0_ERROR_SELECTOR).first();

    await log.step('Open the PracticeLink Admin sign-in page', async () => {
        await page.goto('/');

        await expect(usernameInput).toBeVisible({ timeout: 30000 });
        await expect(passwordInput).toBeVisible();
        await expect(signInButton).toBeVisible();

        log.info(`Sign-in form is visible on ${new URL(page.url()).hostname}`);
    });

    const signInResult = await log.step('Submit credentials and wait for MFA or the dashboard', async () => {
        await usernameInput.fill(username);
        await passwordInput.fill(password);
        await signInButton.click();

        log.info('Credentials submitted (values are never logged)');

        const result = await firstToHappen([
            page.waitForURL(isAdminDashboardUrl, { timeout: SIGN_IN_RESULT_TIMEOUT_MS }).then(() => 'dashboard'),
            otpInput.waitFor({ state: 'visible', timeout: SIGN_IN_RESULT_TIMEOUT_MS }).then(() => 'otp'),
            auth0Error.waitFor({ state: 'visible', timeout: SIGN_IN_RESULT_TIMEOUT_MS }).then(() => 'error')
        ]);

        if (result === 'error') {
            throw new Error('Auth0 rejected the sign-in (an error is shown on the login form). Check the username and password.');
        }
        if (result === null) {
            throw new Error(
                `Neither the MFA code page nor the Admin dashboard appeared within ${SIGN_IN_RESULT_TIMEOUT_MS / 1000}s after signing in.`
            );
        }

        if (result === 'otp') {
            log.info(`Auth0 MFA (OTP) page reached on ${new URL(page.url()).hostname}`);
        } else {
            // Some environments (e.g. pldevadmin) do not enforce MFA.
            log.warn('MFA was not requested by this environment; the OTP step is skipped.');
        }
        return result;
    });

    if (signInResult === 'otp') {
        if (!isDevKitRun() && stopAtOtpWhenStandalone) {
            log.info('Standalone run: stopping at the MFA page. The OTP is not submitted.');
            return 'stopped-at-otp';
        }

        await log.step('Complete MFA with the OTP entered in DevKit', async () => {
            // Logs its own "waiting for OTP" message; the OTP value is never logged.
            await expect(otpInput).toBeVisible();
            const otp = await waitForOtp();
            await otpInput.fill(otp);

            const continueButton = page.getByRole('button', { name: 'Continue', exact: true });
            await expect(continueButton).toBeVisible();
            await expect(continueButton).toBeEnabled();
            await continueButton.click();

            log.info('OTP submitted, waiting for the Admin dashboard');

            const result = await firstToHappen([
                page.waitForURL(isAdminDashboardUrl, { timeout: DASHBOARD_TIMEOUT_MS }).then(() => 'dashboard'),
                page.locator('#error-element-code, .ulp-input-error-message').first()
                    .waitFor({ state: 'visible', timeout: DASHBOARD_TIMEOUT_MS }).then(() => 'error')
            ]);

            if (result === 'error') {
                throw new Error('Auth0 rejected the OTP (it may be wrong or expired). Start a new run and enter a fresh code.');
            }
            if (result === null) {
                throw new Error(`The Admin dashboard did not load within ${DASHBOARD_TIMEOUT_MS / 1000}s after submitting the OTP.`);
            }
        });
    }

    await log.step('Verify the Admin dashboard has loaded', async () => {
        await expect(page).toHaveURL(isAdminDashboardUrl);
        await expect(page.locator('body')).toBeVisible();
        await expect(page.locator('#menu')).toBeVisible({ timeout: 30000 });

        log.info(`Signed in to ${adminHost}`);
    });

    return signInResult === 'otp' ? 'signed-in' : 'signed-in-without-mfa';
}

/**
 * Opens a link from the Admin Kendo main menu (#menu).
 *
 * @param {import('@playwright/test').Page} page
 * @param {object} target
 * @param {RegExp} [target.menu]     Top-level menu text, e.g. /^Manage Employers/. Found from the link when omitted.
 * @param {string} [target.href]     Exact link href, e.g. '/Content/ManageJobs'.
 * @param {string} [target.linkName] Exact link text, used when href is not given.
 * @param {ReturnType<import('./run-log.js').createRunLog>} log
 */
export async function openAdminMenuLink(page, { menu, href, linkName }, log) {
    const findLink = scope => href
        ? scope.locator(`a[href="${href}"]`)
        : scope.locator('a').filter({ hasText: new RegExp(`^\\s*${escapeRegExp(linkName)}\\s*$`, 'i') });

    const topLevelMenus = page.locator('#menu > li[aria-haspopup="true"]');
    const menuItem = menu
        ? topLevelMenus.filter({ hasText: menu })
        : topLevelMenus.filter({ has: findLink(page) });

    // A link that is not inside any dropdown is clicked directly.
    if (!menu && await menuItem.count() === 0) {
        const link = findLink(page).first();
        await expect(link).toBeVisible();
        await link.click();
        return;
    }

    const menuTrigger = menuItem.locator(':scope > .k-link');
    await expect(menuTrigger).toBeVisible();

    const menuLabel = (await menuTrigger.innerText()).trim().replace(/\s+/g, ' ');
    await menuTrigger.click();

    // Search inside the dropdown list only, never the top-level trigger itself.
    const link = findLink(menuItem.locator('ul')).first();
    await expect(link).toBeVisible({ timeout: 10000 });

    log.info(`Opened the "${menuLabel}" menu`);
    await link.click();
}

/**
 * Clicks a search/submit control and waits for the first same-origin
 * XHR/fetch/document response, failing on an HTTP error status.
 * Request URLs are not logged because they can contain search inputs.
 * @returns {Promise<number>} HTTP status of the response.
 */
export async function clickAndWaitForServer(page, control, { timeout = 30000 } = {}) {
    const origin = new URL(page.url()).origin;

    const [response] = await Promise.all([
        page.waitForResponse(response => {
            const type = response.request().resourceType();
            return ['xhr', 'fetch', 'document'].includes(type) &&
                new URL(response.url()).origin === origin;
        }, { timeout }),
        control.click()
    ]);

    expect(response.status(), 'The server should answer the request without an error status').toBeLessThan(400);
    return response.status();
}

/** Escapes a string for use inside a RegExp. */
export function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Resolves with the first value produced; a wait that fails or times out
// yields null instead of rejecting, so the losing waits never surface as
// unhandled rejections.
function firstToHappen(waits) {
    const safe = waits.map(wait => wait.catch(() => null));
    return new Promise(resolve => {
        let pending = safe.length;
        for (const wait of safe) {
            wait.then(value => {
                if (value !== null) resolve(value);
                else if (--pending === 0) resolve(null);
            });
        }
    });
}
