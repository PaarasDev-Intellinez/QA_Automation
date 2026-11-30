import { test, expect } from '@playwright/test';

// Use a separate browser so device presets cannot conflict with viewport: null.
test('click Search Jobs, scroll results and click filters', async ({ playwright }) => {
  test.setTimeout(240_000);

  const browser = await playwright.chromium.launch({
    headless: false,
    args: ['--start-maximized'],
  });
  const context = await browser.newContext({
    viewport: null,
    deviceScaleFactor: undefined,
    isMobile: false,
  });
  let page = await context.newPage();

  try {
    await page.goto('https://www.practicelink.com/', {
      waitUntil: 'domcontentloaded',
      timeout: 60_000,
    });
    const searchJobs = page.getByRole('button', { name: 'search jobs', exact: true });
    const isResultsPage = (tab) => {
      const url = new URL(tab.url());
      return url.hostname === 'jobs.practicelink.com'
        && url.pathname.toLowerCase().startsWith('/jobboard/jobsearchresults');
    };

    await test.step('Click Search Jobs and wait for the results page', async () => {
      await expect(searchJobs).toBeVisible({ timeout: 30_000 });
      await expect(searchJobs).toBeEnabled();
      await searchJobs.scrollIntoViewIfNeeded();

      // Let the homepage finish initializing its search form.
      await page.waitForTimeout(2_000);
      await searchJobs.click({ timeout: 30_000, noWaitAfter: true });

      // Support navigation in either the same tab or a newly opened tab.
      try {
        await expect.poll(() => context.pages().some(isResultsPage), {
          timeout: 10_000,
        }).toBe(true);
      } catch {
        // Retry once if an early click was ignored while the homepage initialized.
        if (!context.pages().some(isResultsPage)
          && new URL(page.url()).hostname === 'www.practicelink.com') {
          await searchJobs.click({ timeout: 15_000, noWaitAfter: true });
        }
      }
      await expect.poll(() => context.pages().some(isResultsPage), {
        message: 'Search Jobs did not open the results page. Check the browser for an error or blocked navigation.',
        timeout: 60_000,
      }).toBe(true);
      const resultsPage = context.pages().find(isResultsPage);
      if (!resultsPage) throw new Error('The results tab was closed before it could be used.');
      page = resultsPage;
      await page.bringToFront();
      await page.waitForLoadState('domcontentloaded');
    });

    await test.step('Wait for job filters before scrolling', async () => {
      // If the site displays security verification, complete it manually in the
      // visible browser. This script does not bypass the site's verification.
      await expect(page.locator('.select2-selection__arrow').first()).toBeVisible({
        timeout: 90_000,
      });
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    });

    // Scroll the results from top to bottom and back over 15 seconds total.
    await page.evaluate(async (duration) => {
      await new Promise((resolve) => {
        const start = performance.now();
        const frame = (now) => {
          const progress = Math.min((now - start) / duration, 1);
          const distance = Math.max(
            document.documentElement.scrollHeight,
            document.body.scrollHeight,
          ) - window.innerHeight;
          let position;
          if (progress < 0.45) position = progress / 0.45;
          else if (progress < 0.55) position = 1;
          else position = (1 - progress) / 0.45;
          window.scrollTo({ top: Math.max(0, distance) * position, behavior: 'instant' });
          if (progress < 1) requestAnimationFrame(frame);
          else resolve(undefined);
        };
        requestAnimationFrame(frame);
      });
    }, 15_000);

    const professionArrow = page.locator('.select2-selection__arrow').first();
    await expect(professionArrow).toBeVisible({ timeout: 60_000 });
    await professionArrow.click();
    await expect(page.locator('.select2-container--open .select2-dropdown')).toBeVisible();
    await page.waitForTimeout(1_500);
    await page.keyboard.press('Escape');

    const specialtyArrow = page.locator(
      '.form-group-jsr.specialty > .select2 > .selection > .select2-selection > .select2-selection__arrow',
    );
    await expect(specialtyArrow).toBeVisible();
    await specialtyArrow.click();
    await expect(page.locator('.select2-container--open .select2-dropdown')).toBeVisible();
    await page.waitForTimeout(1_500);
    await page.keyboard.press('Escape');

    const location = page.getByRole('textbox', { name: 'City and State, or Postal Code' });
    await location.click();
    await expect(location).toBeFocused();
    await page.waitForTimeout(1_500);

    const keyword = page.getByRole('textbox', { name: 'Keyword', exact: true });
    await keyword.click();
    await expect(keyword).toBeFocused();
    await page.waitForTimeout(3_000);
  } finally {
    await browser.close();
  }
});