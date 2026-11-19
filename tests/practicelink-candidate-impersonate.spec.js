import 'dotenv/config';
import { test, expect } from '@playwright/test';
import { getRunInputs } from './helpers/devkit-bridge.js';
import { createRunLog } from './helpers/run-log.js';
import { describeRunMode, isAuth0LoginUrl, logBrowserErrors, openAdminMenuLink, signInToAdmin } from './helpers/admin.js';

test.setTimeout(180000);

// --------------------------------------------------
// URL VALIDATION
// --------------------------------------------------
// The candidate site host differs per environment, so candidate pages are
// matched by path only. The host actually used is printed in the log.

const pathIs = path => url => url.pathname.toLowerCase() === path;
const pathIncludes = path => url => url.pathname.toLowerCase().includes(path);

const isCandidateDashboardUrl = pathIs('/candidate/candidatedashboard');
const isMyCandidateAccountUrl = pathIncludes('/candidate/mycandidateaccount');
const isReviewCvUrl = pathIncludes('/candidate/reviewcv');
// After logout: Auth0 /u/login on auth.practicelink.com (admin) or the dev Auth0 host.
const isSignInUrl = isAuth0LoginUrl;

const CANDIDATE_DASHBOARD_TABS = [
    { name: 'Jobs Applied For', panelId: 'Candidatetabstrip-1', contentSelector: '#GridDetails' },
    { name: 'Jobs Viewed', panelId: 'Candidatetabstrip-2', contentSelector: '#CandidateViewedJob' },
    { name: 'My Saved Jobs', panelId: 'Candidatetabstrip-3', contentSelector: '#GridCandidateSavedJobs' },
    { name: 'My Messages', panelId: 'Candidatetabstrip-4', contentSelector: '#CandidateMessage' },
    { name: 'Blocked Jobs', panelId: 'Candidatetabstrip-5', contentSelector: '#DivMyIgnoredJobs' }
];

// Waits until the Candidate Dashboard Kendo TabStrip has no running
// transition (CSS/Web animations or jQuery animations), because Kendo
// ignores tab clicks while a tab switch is still animating.
async function waitForTabStripIdle(candidatePage) {
    await candidatePage.waitForFunction(() => {
        const strip = document.getElementById('Candidatetabstrip');
        if (!strip) return true;

        const cssBusy = strip.getAnimations({ subtree: true }).length > 0;
        const jq = window.jQuery;
        const jqBusy = jq ? jq(strip).find(':animated').addBack(':animated').length > 0 : false;
        return !cssBusy && !jqBusy;
    }, null, { timeout: 10000, polling: 100 });
}

// --------------------------------------------------
// MAIN TEST
// --------------------------------------------------

test('PracticeLink candidate impersonation sanity test', async ({ page, baseURL }) => {
    const log = createRunLog('Candidate Impersonation Sanity');
    log.start({ Target: baseURL, Mode: describeRunMode() });

    // Credentials and candidate email come from DevKit or, for standalone runs, from .env.
    const { username, password, candidateEmail } =
        await getRunInputs('username', 'password', 'candidateEmail');

    logBrowserErrors(page, log, 'Admin');

    await signInToAdmin(page, { baseURL, username, password, log });

    // ----------------------------------------------
    // FIND AND IMPERSONATE THE CANDIDATE
    // ----------------------------------------------

    await log.step('Manage Candidates: open from the Admin menu', async () => {
        // Opens the top-level menu that contains the Manage Candidates link.
        // (Clicking the centre of the whole menu bar depended on window size
        // and opened a different menu in headless runs.)
        await openAdminMenuLink(page, { linkName: 'Manage Candidates' }, log);

        await expect(page.getByRole('textbox', { name: 'Email:', exact: true })).toBeVisible();
        log.info('Manage Candidates page loaded');
    });

    await log.step('Manage Candidates: search for the candidate by email', async () => {
        // No toHaveValue check: its failure message would print the email.
        await page.getByRole('textbox', { name: 'Email:', exact: true }).fill(candidateEmail);
        log.info('Candidate email entered (value is not logged)');

        const searchButton = page.getByRole('button', { name: 'Search', exact: true });
        const impersonateLink = page.getByRole('link', { name: 'Impersonate', exact: true });

        // As on Manage Employers, the first automated Search can return no rows
        // while the page is still initialising, so Search is retried.
        let attempt = 0;
        try {
            await expect(async () => {
                attempt++;
                if (attempt > 1) log.info(`Candidate not listed yet, clicking Search again (attempt ${attempt})`);

                await searchButton.click();
                await expect(impersonateLink).toBeVisible({ timeout: 10000 });
            }).toPass({ timeout: 45000, intervals: [1000, 2000, 3000] });
        } catch (error) {
            log.warn(
                `No Impersonate link after ${attempt} Search attempt(s). ` +
                'Check that the candidate email exists on this environment.'
            );
            throw error;
        }

        log.info('Candidate found in the search results');
    });

    const candidatePage = await log.step('Impersonate the candidate', async () => {
        const [newPage] = await Promise.all([
            page.context().waitForEvent('page'),
            page.getByRole('link', { name: 'Impersonate', exact: true }).click()
        ]);

        logBrowserErrors(newPage, log, 'Candidate');

        await newPage.waitForURL(isCandidateDashboardUrl, { timeout: 60000 });
        await expect(newPage.locator('body')).toBeVisible();
        log.info(`Candidate Dashboard opened in a new tab on ${new URL(newPage.url()).hostname}`);

        return newPage;
    });

    // ----------------------------------------------
    // CANDIDATE DASHBOARD CHECKS
    // ----------------------------------------------

    await log.step('Candidate Dashboard: verify My Jobs tabs', async () => {
        const myJobsSection = candidatePage.locator('.pannel-inner-shorting').filter({
            has: candidatePage.locator('#divCandidateDashBoardBlock')
        });

        await expect(myJobsSection).toBeVisible();
        await expect(myJobsSection.locator('#divCandidateDashBoardBlock')).toContainText('My Jobs');

        log.info('My Jobs section is visible');

        // Count AJAX requests still loading, to explain ignored tab clicks in the log.
        let ajaxInFlight = 0;
        const isAjax = request => ['xhr', 'fetch'].includes(request.resourceType());
        const ajaxDone = request => { if (isAjax(request)) ajaxInFlight = Math.max(0, ajaxInFlight - 1); };
        candidatePage.on('request', request => { if (isAjax(request)) ajaxInFlight++; });
        candidatePage.on('requestfinished', ajaxDone);
        candidatePage.on('requestfailed', ajaxDone);

        for (const [index, tab] of CANDIDATE_DASHBOARD_TABS.entries()) {
            const tabLocator = candidatePage.getByRole('tab', { name: tab.name, exact: true });
            await expect(tabLocator).toBeVisible();

            // The Kendo TabStrip ignores a click while the previous tab is still
            // loading/animating, so click (forced, as Kendo headers need) until selected.
            let clicks = 0;
            await expect(async () => {
                clicks++;
                if (clicks > 1) {
                    log.info(`"${tab.name}" tab did not activate, clicking again ` +
                        `(attempt ${clicks}; ${ajaxInFlight} AJAX request(s) still loading)`);
                }
                await tabLocator.click({ force: true });
                await expect(tabLocator, `"${tab.name}" tab should be selected`)
                    .toHaveAttribute('aria-selected', 'true', { timeout: 3000 });
            }).toPass({ timeout: 30000, intervals: [500, 1000, 2000] });

            const panel = candidatePage.locator(`#${tab.panelId}`);
            await expect(panel, `"${tab.name}" tab panel should be shown`).toBeVisible();
            await expect(panel.locator(tab.contentSelector), `"${tab.name}" tab content should be shown`).toBeVisible();

            // Kendo ignores tab clicks during the switch animation: wait until it ends.
            await waitForTabStripIdle(candidatePage);

            log.info(`Tab ${index + 1}/${CANDIDATE_DASHBOARD_TABS.length} "${tab.name}" shows its content`);
        }
    });

    const myAccountLink = candidatePage.locator('.user-login-dropdown-header > a.btn-dropdown');

    await log.step('Edit My Account: open and cancel without saving', async () => {
        await expect(myAccountLink).toBeVisible();
        await myAccountLink.click();

        const editMyAccountLink = candidatePage.locator('.login-user-dropdown a[href="/candidate/mycandidateaccount"]');
        await expect(editMyAccountLink).toBeVisible();
        await editMyAccountLink.click();

        await candidatePage.waitForURL(isMyCandidateAccountUrl, { timeout: 60000 });
        await expect(candidatePage.getByText('My Candidate Account', { exact: true })).toBeVisible();

        log.info('My Candidate Account page loaded');

        const cancelButton = candidatePage.locator('#BtnCancel');
        await expect(cancelButton).toBeAttached();
        await cancelButton.scrollIntoViewIfNeeded();
        await expect(cancelButton).toBeVisible();
        await cancelButton.click();

        // Cancel redirects to Review CV; nothing is saved.
        await candidatePage.waitForURL(isReviewCvUrl, { timeout: 60000 });
        await expect(candidatePage.locator('body')).toBeVisible();
        log.info('Clicked Cancel - returned to Review CV, no changes saved');
    });

    await log.step('Log out the impersonated candidate', async () => {
        await expect(myAccountLink).toBeVisible();
        await myAccountLink.click();

        const logoutLink = candidatePage.getByText('LOG OUT', { exact: true });
        await expect(logoutLink).toBeVisible();
        await logoutLink.click();

        log.info('Clicked Log Out');

        await candidatePage.waitForURL(isSignInUrl, { timeout: 60000 });
        log.info(`Redirected to the sign-in page on ${new URL(candidatePage.url()).hostname}`);
    });

    log.finish('Checked: candidate search, impersonation, dashboard tabs, Edit My Account (cancelled) and logout.');
});
