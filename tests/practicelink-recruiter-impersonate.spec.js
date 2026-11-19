import 'dotenv/config';
import { test, expect } from '@playwright/test';
import { getRunInputs } from './helpers/devkit-bridge.js';
import { createRunLog } from './helpers/run-log.js';
import { describeRunMode, escapeRegExp, logBrowserErrors, signInToAdmin } from './helpers/admin.js';

test.setTimeout(180000);

const EMPLOYER_DASHBOARD_MENUS = [
    'Account',
    'Post',
    'Source',
    'Track',
    'Reports',
    'Solutions',
    'Client Resources'
];

// Login page reached after logout. Matches the whole URL, so it covers
// auth.practicelink.com (admin) and the dev Auth0 host alike.
const SIGN_IN_URL = /login|signin|authorize/i;

async function verifyNavigationMenu(page, menuName) {
    const mainMenu = page.locator('.rms-menu-main');

    // Locate only the actual menu heading.
    const menuHeading = mainMenu
        .locator('div.disable-link-hover')
        .filter({ hasText: new RegExp(`^${escapeRegExp(menuName)}$`) });

    await expect(menuHeading, `"${menuName}" menu heading should be visible`).toBeVisible();

    const submenu = menuHeading.locator('xpath=..').locator('.sub-menu');

    await menuHeading.click();

    await expect(submenu, `"${menuName}" dropdown should open`).toBeVisible();
    await expect(submenu.locator('a').first(), `"${menuName}" dropdown should contain links`).toBeVisible();
}

test('PracticeLink recruiter impersonation sanity test', async ({ page, baseURL }) => {
    const log = createRunLog('Recruiter Impersonation Sanity');
    log.start({ Target: baseURL, Mode: describeRunMode() });

    // Credentials and client ID come from DevKit or, for standalone runs, from .env.
    const { username, password, clientId } = await getRunInputs('username', 'password', 'clientId');

    logBrowserErrors(page, log, 'Admin');

    await signInToAdmin(page, { baseURL, username, password, log });

    // ==========================================
    // FIND THE EMPLOYER
    // ==========================================

    await log.step('Manage Employers: open via Manage Employers menu', async () => {
        const manageEmployersMenu = page.locator('span.k-link.k-menu-link').filter({ hasText: /^Manage Employers$/ });
        await expect(manageEmployersMenu).toBeVisible();
        await manageEmployersMenu.hover();

        log.info('Opened the "Manage Employers" menu');

        const manageEmployersLink = page.locator('a[href="/Content/ManageClients"]');
        await expect(manageEmployersLink).toBeVisible();
        await manageEmployersLink.click();

        await expect(page).toHaveURL(/\/Content\/ManageClients/i);
        log.info('Manage Employers page loaded');
    });

    await log.step('Manage Employers: search for the employer by client ID', async () => {
        const clientIdInput = page.getByPlaceholder('Only numeric values allowed', { exact: true });
        const searchButton = page.locator('#btnSearch');
        const recruitersLink = page.getByTitle('Recruiters');

        await expect(clientIdInput).toBeVisible();
        await expect(clientIdInput).toBeEditable();
        // No toHaveValue check: its failure message would print the client ID.
        await clientIdInput.fill(clientId);

        log.info('Client ID entered (value is not logged)');

        // The first automated Search can return "No items to display" while the
        // page is still initialising, so Search is retried until the result row appears.
        let attempt = 0;
        await expect(async () => {
            attempt++;
            if (attempt > 1) log.info(`Employer not listed yet, clicking Search again (attempt ${attempt})`);

            await searchButton.click();
            await expect(recruitersLink).toBeVisible({ timeout: 10000 });
        }).toPass({ timeout: 45000, intervals: [1000, 2000, 3000] });

        log.info('Employer found in the search results');
    });

    // ==========================================
    // IMPERSONATE A RECRUITER
    // ==========================================

    const impersonationPage = await log.step('Recruiters: impersonate a recruiter', async () => {
        await page.getByTitle('Recruiters').click();
        log.info('Recruiters list opened');

        const impersonateLink = page.getByRole('link', { name: 'Impersonate' }).nth(1);
        await expect(impersonateLink).toBeVisible({ timeout: 30000 });

        const [popup] = await Promise.all([
            page.waitForEvent('popup'),
            impersonateLink.click()
        ]);

        logBrowserErrors(popup, log, 'Employer');

        await popup.waitForLoadState('domcontentloaded');
        await expect(popup).toHaveURL(/\/Rms\/EmployerDashboard/i, { timeout: 60000 });
        log.info(`Employer Dashboard opened in a new tab on ${new URL(popup.url()).hostname}`);

        return popup;
    });

    // ==========================================
    // EMPLOYER DASHBOARD CHECKS
    // ==========================================

    await log.step('Employer Dashboard: Announcements carousel next/previous', async () => {
        const announcementPanel = impersonationPage.locator('.panel:has(label[for="CLAnnouncementTitle"])');
        const activeBannerImage = announcementPanel.locator('#carousaldiv .item.active img');
        const nextBannerButton = announcementPanel.locator('a.carousel-control[data-slide="next"][href="#quote-carousel"]');
        const previousBannerButton = announcementPanel.locator('a.carousel-control[data-slide="prev"][href="#quote-carousel"]');

        await expect(announcementPanel).toBeVisible();
        await expect(activeBannerImage).toBeVisible();
        await expect(nextBannerButton).toBeVisible();
        await expect(previousBannerButton).toBeVisible();

        const initialBannerSrc = await activeBannerImage.getAttribute('src');
        expect(initialBannerSrc, 'The active banner should have an image').toBeTruthy();

        // Keep the carousel hovered so automatic rotation does not interfere.
        await announcementPanel.hover();

        await nextBannerButton.click();
        await expect.poll(
            () => activeBannerImage.getAttribute('src'),
            { message: 'Expected the next banner to become active.' }
        ).not.toBe(initialBannerSrc);

        log.info('Next button showed a different banner');

        await previousBannerButton.click();
        await expect.poll(
            () => activeBannerImage.getAttribute('src'),
            { message: 'Expected the previous button to restore the initial banner.' }
        ).toBe(initialBannerSrc);

        log.info('Previous button restored the first banner');
    });

    await log.step('Employer Dashboard: open every navigation menu', async () => {
        for (const [index, menuName] of EMPLOYER_DASHBOARD_MENUS.entries()) {
            await verifyNavigationMenu(impersonationPage, menuName);
            log.info(`Menu ${index + 1}/${EMPLOYER_DASHBOARD_MENUS.length} "${menuName}" opened with links`);
        }
    });

    const myAccountButton = impersonationPage.locator('.user-login-dropdown-header a.btn-dropdown');

    await log.step('Edit My Account: open and cancel without saving', async () => {
        await expect(myAccountButton).toBeVisible();
        await myAccountButton.click();

        const editMyAccountLink = impersonationPage.locator('.login-user-dropdown a[href="/rms/accountdetail"]');
        await expect(editMyAccountLink).toBeVisible();
        await editMyAccountLink.click();

        await expect(impersonationPage).toHaveURL(/\/rms\/accountdetail/i);
        await expect(
            impersonationPage.locator('#divAccountDetail').getByText('My Preferences', { exact: true })
        ).toBeVisible();

        log.info('Account Details page loaded');

        const cancelButton = impersonationPage.locator('#BtnCancel');
        await expect(cancelButton).toBeVisible();
        await expect(cancelButton).toBeEnabled();

        // Smoothly scroll to the bottom, then wait until Cancel is in the viewport.
        await impersonationPage.evaluate(() => {
            window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
        });
        await expect(cancelButton, 'Expected Cancel button to be at the bottom of the page.').toBeInViewport();

        log.info('Scrolled to the Cancel button');
        await cancelButton.click();

        // Cancel returns to Manage Recruiters; nothing is saved.
        await expect(impersonationPage).toHaveURL(/\/Rms\/ManageRecruiters/i);
        log.info('Clicked Cancel - returned to Manage Recruiters, no changes saved');
    });

    await log.step('Log out the impersonated recruiter', async () => {
        await expect(myAccountButton).toBeVisible();
        await myAccountButton.click();

        const logoutLink = impersonationPage.locator('.login-user-dropdown a[href="/myaccount/logout"]');
        await expect(logoutLink).toBeVisible();
        await logoutLink.click();

        log.info('Clicked Logout');

        await expect(impersonationPage).toHaveURL(SIGN_IN_URL, { timeout: 60000 });
        await expect(impersonationPage.locator('.user-login-dropdown-header')).toHaveCount(0);

        log.info(`Redirected to the sign-in page on ${new URL(impersonationPage.url()).hostname}`);
    });

    log.finish('Checked: employer search, recruiter impersonation, carousel, menus, Edit My Account (cancelled) and logout.');
});
