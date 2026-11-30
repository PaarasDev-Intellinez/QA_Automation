import { test, expect } from '@playwright/test';

// Run: npx playwright test practicelink-image-clicks-scroll-v4.spec.js --project=chromium --headed
const GAP_MS = 3500;      // gap before each click
const WHEEL_STEP_PX = 120; // size of each mouse-wheel step
const WHEEL_DELAY_MS = 60; // pause between wheel steps (smaller = faster scroll)
const MAX_STEPS = 400;     // safety limit per direction

// Finds whatever is really scrolling on the page: the window OR an inner results box.
async function markScrollTarget(page) {
  return page.evaluate(() => {
    document.querySelectorAll('[data-pw-scroll]').forEach((e) => e.removeAttribute('data-pw-scroll'));
    const root = document.scrollingElement || document.documentElement;
    let best = root;
    let bestRange = root.scrollHeight - root.clientHeight;
    for (const el of document.querySelectorAll('body *')) {
      const style = getComputedStyle(el);
      if (!/(auto|scroll|overlay)/.test(style.overflowY)) continue;
      const range = el.scrollHeight - el.clientHeight;
      const rect = el.getBoundingClientRect();
      if (range > bestRange && rect.width > 200 && rect.height > 200) {
        best = el;
        bestRange = range;
      }
    }
    best.setAttribute('data-pw-scroll', '1');
    const rect = best === root
      ? { x: innerWidth / 2, y: innerHeight / 2 }
      : (() => { const r = best.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + Math.min(r.height / 2, innerHeight / 2) }; })();
    return { isWindow: best === root, range: bestRange, ...rect };
  });
}

async function getScrollTop(page) {
  return page.evaluate(() => {
    const el = document.querySelector('[data-pw-scroll]');
    const root = document.scrollingElement || document.documentElement;
    return !el || el === root ? window.scrollY : el.scrollTop;
  });
}

// Scrolls like a real user with the mouse wheel, so you SEE it move on screen.
async function wheelScroll(page, direction) {
  const target = await markScrollTarget(page);
  console.log(`Scroll target: ${target.isWindow ? 'whole page' : 'inner results panel'} (${target.range}px).`);
  await page.mouse.move(target.x, target.y);

  const delta = direction === 'down' ? WHEEL_STEP_PX : -WHEEL_STEP_PX;
  let last = await getScrollTop(page);
  let stuck = 0;
  for (let i = 0; i < MAX_STEPS; i++) {
    await page.mouse.wheel(0, delta);
    await page.waitForTimeout(WHEEL_DELAY_MS);
    const now = await getScrollTop(page);
    // Stop when the position hasn't changed for a few steps (reached end).
    stuck = Math.abs(now - last) < 1 ? stuck + 1 : 0;
    last = now;
    if (stuck >= 8) break;
  }

  // Fallback: if the wheel didn't move anything, scroll the target directly with animation.
  if (direction === 'down' && last < 5 && target.range > 0) {
    console.log('Wheel did not move the page; using direct smooth scroll.');
    await page.evaluate(async () => {
      const el = document.querySelector('[data-pw-scroll]');
      const root = document.scrollingElement || document.documentElement;
      const box = el && el !== root ? el : root;
      const end = box.scrollHeight - box.clientHeight;
      for (let y = 0; y <= end; y += 40) {
        box.scrollTop = y;
        if (box === root) window.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 20));
      }
    });
  }
  console.log(`Scrolled ${direction}. Position now: ${await getScrollTop(page)}px.`);
}

async function clickImage(page, index) {
  const image = page.getByRole('img').nth(index);
  await expect(image).toBeVisible({ timeout: 30000 });
  console.log(`Waiting 3.5 seconds before clicking image ${index + 1}.`);
  await page.waitForTimeout(GAP_MS);
  await image.click();
}

test('click each view, then scroll results top to bottom and back up', async ({ playwright }) => {
  test.setTimeout(300000);

  // Separate maximized browser avoids the Desktop Chrome preset conflict.
  const browser = await playwright.chromium.launch({
    headless: false,
    args: ['--start-maximized'],
  });

  try {
    const context = await browser.newContext({
      viewport: null,
      deviceScaleFactor: undefined,
      isMobile: false,
    });
    const page = await context.newPage();
    page.setDefaultTimeout(30000);

    await page.goto('https://jobs.practicelink.com/jobboard/jobsearchresults?', {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    await expect(page).toHaveURL(/jobboard\/jobsearchresults/i);
    await page.waitForLoadState('load').catch(() => {});
    await page.waitForTimeout(2000);

    // First scroll the results page once, before any view click.
    console.log('Scrolling results page top to bottom.');
    await wheelScroll(page, 'down');
    await page.waitForTimeout(1500);
    await wheelScroll(page, 'up');

    // Your recorded clicks, each followed by a full scroll down and up.
    for (const index of [5, 4, 5]) {
      await clickImage(page, index);
      await page.waitForLoadState('networkidle').catch(() => {});
      await page.waitForTimeout(1500);

      console.log(`View ${index + 1} clicked. Scrolling top to bottom.`);
      await wheelScroll(page, 'down');
      await page.waitForTimeout(1500);
      console.log('Scrolling bottom back to top.');
      await wheelScroll(page, 'up');
    }

    await page.waitForTimeout(GAP_MS);
  } finally {
    await browser.close();
  }
});