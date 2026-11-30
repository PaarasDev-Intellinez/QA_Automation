import { test, expect } from '@playwright/test';

// Run: npx playwright test practicelink-forgot-password-v2.spec.js --project=chromium
const CLICK_GAP_MS = 3500;

// Find the next control whether navigation uses the same tab or a new tab.
async function findPageWithControl(context, role, name) {
  let target;
  await expect.poll(async () => {
    for (const candidate of [...context.pages()].reverse()) {
      if (candidate.isClosed()) continue;
      if (await candidate.getByRole(role, { name, exact: true }).isVisible()) {
        target = candidate;
        return true;
      }
    }
    return false;
  }, { timeout: 30000, message: `Expected the ${name} control to appear` }).toBe(true);
  if (!target) throw new Error(`Could not find a page containing ${name}.`);
  await target.bringToFront();
  return target;
}

async function clickControl(page, role, name) {
  const control = page.getByRole(role, { name, exact: true });
  await expect(control).toBeVisible();
  await control.scrollIntoViewIfNeeded();
  console.log(`Clicking: ${name}`);
  await control.click();
}

test('Sign in, Forgot Password, and Back to PracticeLink', async ({ playwright }) => {
  test.setTimeout(150000);

  // Separate browser avoids inherited Desktop Chrome deviceScaleFactor conflicts.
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
    let page = await context.newPage();
    context.setDefaultTimeout(30000);
    context.setDefaultNavigationTimeout(45000);

    await page.goto('https://jobs.practicelink.com/jobboard/jobsearchresults?', {
      waitUntil: 'domcontentloaded',
    });

    await clickControl(page, 'link', 'SIGN IN');
    page = await findPageWithControl(context, 'link', 'Forgot Password?');
    await page.waitForTimeout(CLICK_GAP_MS);

    await clickControl(page, 'link', 'Forgot Password?');
    page = await findPageWithControl(context, 'button', 'Back to PracticeLink');
    await page.waitForTimeout(CLICK_GAP_MS);

    const returnSource = page;
    const existingPages = new Set(context.pages());
    await clickControl(page, 'button', 'Back to PracticeLink');

    // Verify the returned screen, not a guessed domain or URL change.
    // The button may return to sign-in on the same address or another auth domain.
    let returnedPage;
    await expect.poll(async () => {
      for (const candidate of [...context.pages()].reverse()) {
        if (candidate.isClosed()) continue;
        // Do not mistake an untouched background tab for a successful return.
        if (!returnSource.isClosed() && candidate !== returnSource && existingPages.has(candidate)) continue;
        const signInScreen = candidate.getByRole('link', { name: 'Forgot Password?', exact: true });
        const mainSite = candidate.getByRole('link', { name: 'SIGN IN', exact: true });
        if (await signInScreen.isVisible() || await mainSite.isVisible()) {
          returnedPage = candidate;
          return true;
        }
      }
      return false;
    }, { timeout: 30000, message: 'Expected the sign-in screen or PracticeLink site after Back to PracticeLink' }).toBe(true);
    if (!returnedPage) throw new Error('The expected return screen did not appear.');
    await returnedPage.bringToFront();
    await returnedPage.waitForTimeout(CLICK_GAP_MS);
  } finally {
    await browser.close();
  }
});