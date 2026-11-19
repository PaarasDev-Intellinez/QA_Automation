import 'dotenv/config';
import { test, expect } from '@playwright/test';
import { getRunInputs } from './helpers/devkit-bridge.js';
import { createRunLog } from './helpers/run-log.js';
import {
    clickAndWaitForServer,
    describeRunMode,
    logBrowserErrors,
    openAdminMenuLink,
    signInToAdmin
} from './helpers/admin.js';

test.setTimeout(180000);

const EXPECTED_DROPDOWN_MENU_COUNT = 8;

test('PracticeLink Admin dashboard sanity test', async ({ page, baseURL }) => {
    const log = createRunLog('Admin Dashboard Sanity');
    log.start({ Target: baseURL, Mode: describeRunMode() });

    // Credentials come from DevKit or, for standalone runs, from .env.
    const { username, password } = await getRunInputs('username', 'password');

    logBrowserErrors(page, log, 'Admin');

    await signInToAdmin(page, { baseURL, username, password, log });

    // ==========================================
    // DASHBOARD SCROLL
    // ==========================================

    await log.step('Dashboard: scroll to the bottom and back to the top', async () => {
        // Smooth scroll, then poll until the animation reaches the bottom.
        await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' }));

        await expect.poll(
            () => page.evaluate(() =>
                window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2),
            { message: 'Expected the dashboard to scroll to the bottom.', timeout: 20000, intervals: [250, 500, 750] }
        ).toBe(true);

        log.info('Reached the bottom of the dashboard');

        await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));

        await expect.poll(
            () => page.evaluate(() => window.scrollY),
            { message: 'Expected the dashboard to scroll back to the top.', timeout: 20000, intervals: [250, 500, 750] }
        ).toBe(0);

        log.info('Back at the top of the dashboard');
    });

    // ==========================================
    // DASHBOARD MENU DROPDOWNS
    // ==========================================

    await log.step('Dashboard: open every top-level menu dropdown', async () => {
        const menuItems = page.locator('#menu > li[aria-haspopup="true"]');
        const menuItemCount = await menuItems.count();

        log.info(`Found ${menuItemCount} menus with dropdowns (expected ${EXPECTED_DROPDOWN_MENU_COUNT})`);
        expect(menuItemCount, 'Number of top-level Admin menus with dropdowns').toBe(EXPECTED_DROPDOWN_MENU_COUNT);

        for (let i = 0; i < menuItemCount; i++) {
            const menuItem = menuItems.nth(i);
            const menuTrigger = menuItem.locator(':scope > .k-link');
            const dropdown = menuItem.locator(
                ':scope > ul.k-group, ' +
                ':scope > .k-animation-container ul.k-group'
            ).first();

            await expect(menuTrigger).toBeVisible();
            await expect(menuTrigger).toBeEnabled();

            const menuName = (await menuTrigger.innerText()).trim().replace(/\s+/g, ' ');

            // Open the dropdown and check it lists at least one item.
            await menuTrigger.click();
            await expect(dropdown, `"${menuName}" dropdown should open`).toBeVisible({ timeout: 10000 });

            const submenuItems = dropdown.locator('li[role="menuitem"]');
            await expect(submenuItems.first(), `"${menuName}" dropdown should contain items`).toBeVisible();
            const submenuCount = await submenuItems.count();
            expect(submenuCount, `"${menuName}" dropdown item count`).toBeGreaterThan(0);

            log.info(`Menu ${i + 1}/${menuItemCount} "${menuName}": dropdown opened with ${submenuCount} item(s)`);

            // Close the dropdown again; tolerate Kendo keeping it open briefly.
            await menuTrigger.click();
            await dropdown.waitFor({ state: 'hidden', timeout: 3000 }).catch(() => {});
        }
    });

    // ==========================================
    // MONITORING DASHBOARD - DEBUG LOG SEARCH
    // ==========================================

    await log.step('Monitoring Dashboard: open via Advanced menu', async () => {
        await openAdminMenuLink(page, { menu: /^Advanced/i, linkName: 'Monitoring Dashboard' }, log);

        await expect(page).toHaveURL(/\/monitoring\/dashboard/i);
        await page.waitForLoadState('domcontentloaded');
        log.info('Monitoring Dashboard page loaded');
    });

    await log.step("Monitoring Dashboard: search the Debug Log for today's date", async () => {
        const debugLogTab = page.getByRole('tab', { name: 'Debug Log', exact: true });
        await expect(debugLogTab).toBeVisible();
        await debugLogTab.click();

        log.info('Debug Log tab opened');

        // Today's date (browser time zone) in MM/DD/YYYY format.
        const currentDate = await page.evaluate(() => {
            const today = new Date();
            const month = String(today.getMonth() + 1).padStart(2, '0');
            const day = String(today.getDate()).padStart(2, '0');
            return `${month}/${day}/${today.getFullYear()}`;
        });

        const fromDateInput = page.getByRole('combobox', { name: 'From Date' });
        const toDateInput = page.getByRole('combobox', { name: 'To Date' });

        await expect(fromDateInput).toBeVisible();
        await expect(toDateInput).toBeVisible();

        await fromDateInput.fill(currentDate);
        await fromDateInput.press('Tab');
        await expect(fromDateInput).toHaveValue(currentDate);

        await toDateInput.fill(currentDate);
        await toDateInput.press('Tab');
        await expect(toDateInput).toHaveValue(currentDate);

        log.info(`From Date and To Date set to ${currentDate}`);

        const searchButton = page.getByRole('button', { name: 'Search', exact: true });
        await expect(searchButton).toBeVisible();
        await expect(searchButton).toBeEnabled();

        const status = await clickAndWaitForServer(page, searchButton);
        log.info(`Search request completed (HTTP ${status})`);
    });

    // ==========================================
    // MANAGE JOBS SEARCH
    // ==========================================

    await log.step('Manage Jobs: open via Manage Employers menu', async () => {
        await openAdminMenuLink(page, { menu: /^Manage Employers/, href: '/Content/ManageJobs' }, log);

        await expect(page).toHaveURL(/\/Content\/ManageJobs/i);
        await page.waitForLoadState('domcontentloaded');
        log.info('Manage Jobs page loaded');
    });

    await log.step('Manage Jobs: search by job headline', async () => {
        const searchTerm = 'job';

        const jobHeadlineInput = page.locator('#JobHeader');
        await expect(jobHeadlineInput).toBeVisible();
        await expect(jobHeadlineInput).toBeEnabled();
        await jobHeadlineInput.fill(searchTerm);

        log.info(`Job Headline set to "${searchTerm}"`);

        const searchButton = page.locator('#BtnSearch');
        await expect(searchButton).toBeVisible();
        await expect(searchButton).toBeEnabled();

        const status = await clickAndWaitForServer(page, searchButton);
        log.info(`Search request completed (HTTP ${status})`);
    });

    // ==========================================
    // MANAGE CONTENT BLOCKS SEARCH
    // ==========================================

    await log.step('Manage Content Blocks: open via Manage Content menu', async () => {
        await openAdminMenuLink(page, { menu: /^Manage Content/, href: '/Content/ManageContentBlocks' }, log);

        await expect(page).toHaveURL(/\/Content\/ManageContentBlocks/i);
        await page.waitForLoadState('domcontentloaded');
        log.info('Manage Content Blocks page loaded');
    });

    await log.step('Manage Content Blocks: search by title', async () => {
        const searchItem = 'Release';

        // Title field: the first visible text input on the page.
        const titleInput = page.locator('input[type="text"]:visible').first();
        await expect(titleInput).toBeVisible();
        await expect(titleInput).toBeEnabled();
        await titleInput.fill(searchItem);

        log.info(`Title set to "${searchItem}"`);

        const searchButton = page.getByRole('button', { name: 'Search', exact: true });
        await expect(searchButton).toBeVisible();
        await expect(searchButton).toBeEnabled();

        const status = await clickAndWaitForServer(page, searchButton);
        log.info(`Search request completed (HTTP ${status})`);
    });

    log.finish('Checked: dashboard scroll, menu dropdowns, Monitoring Debug Log, Manage Jobs and Manage Content Blocks searches.');
});
