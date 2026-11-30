import { test, expect } from '@playwright/test';

// Same flow as before: maximized window -> Home page -> Search Jobs ->
// 15s slow scroll -> then the Find Jobs searches.
// Counts like "Physician (32677)" change daily, so nothing checks exact numbers.

const anyCount = (name) => new RegExp(`^${name}\\s*\\(\\d[\\d,]*\\)`, 'i');

async function slowScroll(page, duration = 15_000) {
  await page.evaluate(async (d) => {
    await new Promise((resolve) => {
      const start = performance.now();
      const frame = (now) => {
        const p = Math.min((now - start) / d, 1);
        const dist = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight) - window.innerHeight;
        const pos = p < 0.45 ? p / 0.45 : p < 0.55 ? 1 : (1 - p) / 0.45;
        window.scrollTo({ top: Math.max(0, dist) * pos, behavior: 'instant' });
        if (p < 1) requestAnimationFrame(frame); else resolve(undefined);
      };
      requestAnimationFrame(frame);
    });
  }, duration);
}

async function enterLocation(page, text) {
  const location = page.getByRole('textbox', { name: 'City and State, or Postal Code' });
  await location.scrollIntoViewIfNeeded();
  await location.click();
  await location.fill('');
  await location.pressSequentially(text, { delay: 200 });
  // Pick the first suggestion shown (city name not hard-coded)
  const suggestion = page.locator('.ui-menu-item:visible, .autocomplete-suggestion:visible, [role="option"]:visible').first();
  try {
    await suggestion.waitFor({ state: 'visible', timeout: 10_000 });
    await suggestion.click();
  } catch {
    await location.press('Enter'); // no suggestion list – keep typed text
  }
  await page.waitForTimeout(1_000);
}

async function clickFindJobs(page) {
  await page.getByRole('button', { name: 'Find Jobs' }).first().click();
  await page.waitForLoadState('domcontentloaded');
  // Any result count is accepted, e.g. "(14)" today, "(20)" tomorrow
  await expect(page.getByRole('heading', { name: /Jobs.*\(\d[\d,]*\)/i }).first())
    .toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(3_000); // time to view results
}

test('Search Jobs, scroll, then Find Jobs by Zip, City, Profession + Specialty', async ({ playwright }) => {
  test.setTimeout(300_000);

  const browser = await playwright.chromium.launch({ headless: false, args: ['--start-maximized'] });
  const context = await browser.newContext({ viewport: null, deviceScaleFactor: undefined, isMobile: false });
  let page = await context.newPage();

  const isResultsPage = (tab) => {
    const u = new URL(tab.url());
    return u.hostname === 'jobs.practicelink.com' && u.pathname.toLowerCase().startsWith('/jobboard/jobsearchresults');
  };

  try {
    await page.goto('https://www.practicelink.com/', { waitUntil: 'domcontentloaded', timeout: 60_000 });

    await test.step('Click Search Jobs', async () => {
      const searchJobs = page.getByRole('button', { name: 'search jobs', exact: true });
      await expect(searchJobs).toBeVisible({ timeout: 30_000 });
      await page.waitForTimeout(2_000);
      await searchJobs.click({ noWaitAfter: true });
      try {
        await expect.poll(() => context.pages().some(isResultsPage), { timeout: 10_000 }).toBe(true);
      } catch {
        if (!context.pages().some(isResultsPage)) await searchJobs.click({ noWaitAfter: true });
      }
      await expect.poll(() => context.pages().some(isResultsPage), { timeout: 60_000 }).toBe(true);
      page = context.pages().find(isResultsPage);
      await page.bringToFront();
      await page.waitForLoadState('domcontentloaded');
      await expect(page.locator('.select2-selection__arrow').first()).toBeVisible({ timeout: 90_000 });
    });

    await test.step('Scroll top to bottom and back (15s)', async () => {
      await slowScroll(page, 15_000);
    });

    await test.step('Location Zip code 998 -> Find Jobs', async () => {
      await enterLocation(page, '998');
      await clickFindJobs(page);
    });

    await test.step('Location New York -> Find Jobs', async () => {
      await enterLocation(page, 'New York');
      await clickFindJobs(page);
    });

    await test.step('Profession + Specialty -> Find Jobs', async () => {
      // Clear location so the search is only by profession/specialty
      await page.getByRole('textbox', { name: 'City and State, or Postal Code' }).fill('');

      await page.locator('.select2-selection__arrow').first().click();
      await page.getByRole('treeitem', { name: anyCount('Physician') }).first().click();
      await page.waitForTimeout(1_500);

      await page.locator('.form-group-jsr.specialty > .select2 > .selection > .select2-selection > .select2-selection__arrow').click();
      await page.getByRole('treeitem', { name: anyCount('Addiction Psychiatry') }).first().click();
      await page.waitForTimeout(1_500);

      await clickFindJobs(page);
    });
  } finally {
    await browser.close();
  }
});