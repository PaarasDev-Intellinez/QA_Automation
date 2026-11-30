import { test, expect } from '@playwright/test';

// Run: npx playwright test practicelink-featured-employer.spec.js --project=chromium
// A separate browser avoids conflicts with Desktop Chrome device presets.
test('Open any visible Featured Employer', async ({ playwright }) => {
  test.setTimeout(90000);
  const browser = await playwright.chromium.launch({
    headless: false,
    args: ['--start-maximized'],
  });

  try {
    const context = await browser.newContext({
      viewport: null,
      deviceScaleFactor: undefined,
      isMobile: false,
      hasTouch: false,
    });
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    page.setDefaultNavigationTimeout(45000);
    await page.goto('https://www.practicelink.com/', {
      waitUntil: 'domcontentloaded',
    });

    const heading = page.getByRole('heading', {
      name: 'Featured Employers', exact: true,
    });
    await expect(heading).toBeVisible();
    await heading.scrollIntoViewIfNeeded();
    await heading.click();
    await page.waitForTimeout(3500);

    // Scope to this section, excluding the separate New Employers list.
    const section = heading.locator('..');
    const employers = section.locator('a[href*="/employerprofile/"]:has(img)');
    await expect(employers.first()).toBeVisible();
    let selected;
    for (let i = 0; i < await employers.count(); i++) {
      const employer = employers.nth(i);
      if (await employer.isVisible() && await employer.isEnabled()) {
        selected = employer;
        break;
      }
    }
    if (!selected) throw new Error('No visible Featured Employer link was found.');

    await selected.scrollIntoViewIfNeeded();
    const name = await selected.getAttribute('aria-label') || await selected.innerText();
    console.log(`Opening Featured Employer: ${name}`);

    // Supports either same-tab navigation or a new employer tab.
    await selected.click();
    let employerPage;
    await expect.poll(() => {
      employerPage = context.pages().find(candidate =>
        /\/employerprofile\//i.test(candidate.url())
      );
      return Boolean(employerPage);
    }, { timeout: 30000, message: 'The employer profile should open after the click' }).toBe(true);
    if (!employerPage) throw new Error('The employer profile did not open.');
    await employerPage.bringToFront();
    await employerPage.waitForLoadState('domcontentloaded');
    await expect(employerPage).toHaveURL(/\/employerprofile\//i);
    const securityCheck = employerPage.getByText(
      /performing security verification|verify you are human|just a moment/i
    ).first();
    if (await securityCheck.isVisible()) {
      throw new Error('PracticeLink security verification blocked the employer profile.');
    }
    await expect(employerPage.locator('body')).toBeVisible();
    await employerPage.waitForTimeout(3500);
  } finally {
    await browser.close();
  }
});