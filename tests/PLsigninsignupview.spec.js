import { test, expect } from '@playwright/test';

// Run: npx playwright test practicelink-create-account-sign-in-v2.spec.js --project=chromium
const CLICK_GAP_MS = 2500;

// Scroll the document or its largest visible scrolling panel.
// Short pages without overflow cannot visibly scroll at a maximized size.
async function smoothPageScroll(page) {
  await page.evaluate(async () => {
    const root = document.scrollingElement;
    if (!root) throw new Error('Page has no scrolling element.');
    const candidates = [root, ...document.querySelectorAll('body *')];
    let target = root;
    let bestArea = 0;
    for (const el of candidates) {
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      const visibleWidth = Math.max(0, Math.min(rect.right, innerWidth) - Math.max(rect.left, 0));
      const visibleHeight = Math.max(0, Math.min(rect.bottom, innerHeight) - Math.max(rect.top, 0));
      const canScroll = el === root || /auto|scroll/.test(style.overflowY);
      const area = el === root ? innerWidth * innerHeight : visibleWidth * visibleHeight;
      if (canScroll && el.scrollHeight > el.clientHeight + 2 && area > bestArea) {
        target = el;
        bestArea = area;
      }
    }
    if (target.scrollHeight <= target.clientHeight + 2) {
      console.log('No scroll needed: this page fits within the window.');
      return;
    }
    const oldBehavior = target.style.scrollBehavior;
    const oldSnap = target.style.scrollSnapType;
    target.style.scrollBehavior = 'auto';
    target.style.scrollSnapType = 'none';
    const animate = (down) => new Promise(resolve => {
      const start = performance.now();
      const initial = target.scrollTop;
      function frame(now) {
        const progress = Math.min((now - start) / 2500, 1);
        const eased = (1 - Math.cos(Math.PI * progress)) / 2;
        const end = down ? target.scrollHeight - target.clientHeight : 0;
        target.scrollTop = initial + (end - initial) * eased;
        if (progress < 1) requestAnimationFrame(frame);
        else resolve();
      }
      requestAnimationFrame(frame);
    });
    try {
      target.scrollTop = 0;
      await animate(true);
      await animate(false);
    } finally {
      target.style.scrollBehavior = oldBehavior;
      target.style.scrollSnapType = oldSnap;
    }
  });
}

async function pageWithControl(context, role, name, exact = true) {
  let selectedPage;
  await expect.poll(async () => {
    for (const candidate of [...context.pages()].reverse()) {
      if (candidate.isClosed()) continue;
      if (await candidate.getByRole(role, { name, exact }).isVisible()) {
        selectedPage = candidate;
        return true;
      }
    }
    return false;
  }, { timeout: 30000, message: `Expected ${name} to appear` }).toBe(true);
  if (!selectedPage) throw new Error(`No open page contains ${name}.`);
  await selectedPage.bringToFront();
  return selectedPage;
}

async function clickAndPause(page, role, name, exact = true) {
  const control = page.getByRole(role, { name, exact });
  await expect(control).toBeVisible();
  await control.scrollIntoViewIfNeeded();
  console.log(`Clicking: ${name}`);
  await control.click();
  // Viewing delay only; assertions handle readiness, not this pause.
  if (!page.isClosed()) await page.waitForTimeout(CLICK_GAP_MS);
}

test('Create Account and Sign In empty-field navigation', async ({ playwright }) => {
  test.setTimeout(210000);
  // Separate browser prevents inherited Desktop Chrome preset conflicts.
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
    context.setDefaultTimeout(30000);
    context.setDefaultNavigationTimeout(45000);
    let page = await context.newPage();
    await page.goto('https://jobs.practicelink.com/jobboard/jobsearchresults?', {
      waitUntil: 'domcontentloaded',
    });

    await expect(page.getByRole('link', { name: 'SIGN IN', exact: true })).toBeVisible();
    await smoothPageScroll(page);
    await clickAndPause(page, 'link', 'SIGN IN');
    page = await pageWithControl(context, 'link', 'Create an Account');
    await smoothPageScroll(page);
    await clickAndPause(page, 'link', 'Create an Account');
    page = await pageWithControl(context, 'textbox', 'Email address');
    await smoothPageScroll(page);

    await clickAndPause(page, 'textbox', 'Email address');
    await clickAndPause(page, 'textbox', 'Phone number');
    await clickAndPause(page, 'textbox', 'Password');
    // Fields remain empty, as in your recording: no account is created.
    await clickAndPause(page, 'button', 'Continue');

    page = await pageWithControl(context, 'link', 'Log in');
    await clickAndPause(page, 'link', 'Log in');
    page = await pageWithControl(context, 'textbox', 'Username or Email address');
    await smoothPageScroll(page);
    await clickAndPause(page, 'textbox', 'Username or Email address');
    await clickAndPause(page, 'textbox', 'Password');
    // No credentials are entered; this is not a successful-login test.
    await clickAndPause(page, 'button', 'SIGN IN');

    page = await pageWithControl(context, 'link', '← Back to PracticeLink.com');
    const returnSource = page;
    const existingPages = new Set(context.pages());
    await clickAndPause(page, 'link', '← Back to PracticeLink.com');

    // Check the returned screen rather than assuming a URL/domain change.
    let returnedPage;
    await expect.poll(async () => {
      for (const candidate of [...context.pages()].reverse()) {
        if (candidate.isClosed()) continue;
        if (!returnSource.isClosed() && candidate !== returnSource && existingPages.has(candidate)) continue;
        const homepage = candidate.getByRole('button', { name: 'search jobs', exact: true });
        const resultsPage = candidate.getByRole('link', { name: 'SIGN IN', exact: true });
        if (await homepage.isVisible() || await resultsPage.isVisible()) {
          returnedPage = candidate;
          return true;
        }
      }
      return false;
    }, { timeout: 30000, message: 'Expected the PracticeLink home or results screen' }).toBe(true);
    if (!returnedPage) throw new Error('The expected PracticeLink screen did not appear.');
    await returnedPage.bringToFront();
    await smoothPageScroll(returnedPage);
    await returnedPage.waitForTimeout(CLICK_GAP_MS);
  } finally {
    await browser.close();
  }
});