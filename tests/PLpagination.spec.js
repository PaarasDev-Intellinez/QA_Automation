import { test, expect } from '@playwright/test';

// PracticeLink job results — pagination: page 2, Last page, and 50 per page.
// Real mouse-wheel scrolling so movement is visible on screen.

const RESULTS_URL = 'https://jobs.practicelink.com/jobboard/jobsearchresults?';
const GAP_MS = 3500;          // pause before each action so you can watch
const SCROLL_STEP = 400;      // px per wheel turn
const SCROLL_PAUSE_MS = 120;  // pause between wheel turns


test.setTimeout(180000);

async function pause(page, label) {
  console.log(label);
  await page.waitForTimeout(GAP_MS);
}

// Scroll with the real mouse wheel (visible on screen), top -> bottom -> top.
async function wheelScroll(page, label) {
  console.log(label);
  await page.mouse.move(640, 500);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(500);

  const height = await page.evaluate(() =>
    Math.max(document.body.scrollHeight, document.documentElement.scrollHeight),
  );

  // Down
  let pos = 0;
  while (pos < height) {
    await page.mouse.wheel(0, SCROLL_STEP);
    await page.waitForTimeout(SCROLL_PAUSE_MS);
    pos += SCROLL_STEP;
  }
  console.log('Reached bottom of page');
  await page.waitForTimeout(1500);

  // Back up
  while (pos > 0) {
    await page.mouse.wheel(0, -SCROLL_STEP);
    await page.waitForTimeout(SCROLL_PAUSE_MS);
    pos -= SCROLL_STEP;
  }
  console.log('Back at top of page');
  await page.waitForTimeout(800);
}

test('paginate results: page 2, Last page, and 50 per page', async ({ playwright }) => {
  // Own maximized browser (avoids the device preset's deviceScaleFactor conflict)
  const browser = await playwright.chromium.launch({ headless: false, args: ['--start-maximized'] });
  const context = await browser.newContext({ viewport: null, deviceScaleFactor: undefined, isMobile: false, hasTouch: false });
  const page = await context.newPage();
  try {
  await page.goto(RESULTS_URL, { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveTitle(/job/i);
  console.log('Results page loaded');

  await wheelScroll(page, 'Scrolling the first results page...');

  // 1) Go to page 2
  await pause(page, 'Clicking page "2" in the top pager...');
  await page.locator('#pagingTop').getByRole('link', { name: '2' }).click();
  await page.waitForLoadState('domcontentloaded');
  console.log('Now on page 2');
  await wheelScroll(page, 'Scrolling page 2...');

  // 2) Jump to the Last page
  await pause(page, 'Clicking "Last" to jump to the final page...');
  await page.getByRole('link', { name: 'Last' }).nth(1).click();
  await page.waitForLoadState('domcontentloaded');
  console.log('Now on the last page');
  await wheelScroll(page, 'Scrolling the last page...');

  // 3) Change page size to 50
  await pause(page, 'Opening the "per page" dropdown...');
  await page.locator('#select2-true-container').click();
  await pause(page, 'Selecting "50" per page...');
  await page.getByRole('treeitem', { name: '50' }).click();
  await page.waitForLoadState('domcontentloaded');
  console.log('Page size set to 50');
  await wheelScroll(page, 'Scrolling with 50 results per page...');

  console.log('Done — pagination flow finished.');
  } finally {
    await browser.close();
  }
});