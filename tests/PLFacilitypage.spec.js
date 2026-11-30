import { test, expect } from '@playwright/test';

const RESULTS_URL = 'https://jobs.practicelink.com/jobboard/jobsearchresults?';
const GAP_MS = 3500;
test.setTimeout(240000);

async function pause(page, label) {
  console.log(label);
  await page.waitForTimeout(GAP_MS);
}

// Prefer the recorded job, but do not depend on that daily listing being present.
async function pickAvailableJob(page) {
  const preferred = page.getByRole('link', { name: 'Hospitalist-Banner Baywood', exact: false }).first();
  if (await preferred.isVisible().catch(() => false) ||
      await preferred.waitFor({ state: 'visible', timeout: 5000 }).then(() => true).catch(() => false)) {
    return preferred;
  }
  console.log('The recorded Hospitalist job is not listed; selecting another available job.');
  let selected;
  await expect.poll(async () => {
    // Search the main results first, then featured-job frames.
    for (const frame of page.frames()) {
      if (frame !== page.mainFrame() && !/featured/i.test(frame.name()) &&
          !await frame.frameElement().then(el => el.getAttribute('title'))
            .then(title => /featured jobs/i.test(title || '')).catch(() => false)) continue;
      const links = frame.getByRole('link');
      for (let index = 0; index < await links.count(); index++) {
        const link = links.nth(index);
        const href = await link.getAttribute('href');
        if (isJobDetailsHref(href) && await link.isVisible()) {
          selected = link;
          return true;
        }
      }
    }
    return false;
  }, { timeout: 30000, message: 'At least one visible job-details link must be available' }).toBe(true);
  if (!selected) throw new Error('No available job found. Check whether the site shows a security screen.');
  return selected;
}

function isJobDetailsHref(href) {
  if (!href || /jobsearchresults|javascript:|^#|\/apply(?:\/|\?|$)/i.test(href)) return false;
  return /\/(?:jobs?\/[^/?#]+|jobdetails?(?:[/?]|$)|jobboard\/jobdetails?(?:[/?]|$))/i.test(href);
}

// Handle either a new tab or navigation in the same tab/frame.
async function openDetails(context, page, click) {
  const pagesBefore = new Set(context.pages());
  const oldUrl = page.url();
  const frameUrls = new Map(page.frames().map(frame => [frame, frame.url()]));
  await click();
  let destination;
  await expect.poll(() => {
    const popup = context.pages().find(candidate =>
      !pagesBefore.has(candidate) && candidate.url() !== 'about:blank');
    if (popup) destination = popup;
    else if (page.url() !== oldUrl) destination = page;
    else destination = page.frames().find(frame =>
      frameUrls.has(frame) && frame.url() !== frameUrls.get(frame));
    return Boolean(destination);
  }, { timeout: 30000, message: 'The clicked link must open a new page or frame' }).toBe(true);
  if (!destination) throw new Error('The job details did not open.');
  const detailsPage = destination.page ? destination.page() : destination;
  await detailsPage.bringToFront();
  await destination.waitForLoadState('domcontentloaded');
  await expect(destination.locator('body')).toBeVisible();
  console.log('Destination opened:', destination.url());
  return { target: destination, page: detailsPage };
}

// Use small real wheel movements and confirm actual scroll position changes.
async function scrollFacility(page, target) {
  await pause(page, 'Scrolling the Facility page down, then back up...');
  await target.evaluate(() => {
    document.querySelectorAll('[data-test-scroll-target]').forEach(el =>
      el.removeAttribute('data-test-scroll-target'));
    const root = document.scrollingElement || document.documentElement;
    const candidates = [root, ...document.querySelectorAll('*')].filter(el => {
      const box = el.getBoundingClientRect();
      return el.scrollHeight > el.clientHeight + 5 && box.width > 200 &&
        box.height > 150 && (el === root || /auto|scroll/.test(getComputedStyle(el).overflowY));
    });
    candidates.sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight);
    const selected = candidates[0] || root;
    selected.setAttribute('data-test-scroll-target', 'true');
    selected.scrollTop = 0;
  });
  const scroller = target.locator('[data-test-scroll-target="true"]');
  const state = () => scroller.evaluate(el => ({
    top: el.scrollTop, max: Math.max(0, el.scrollHeight - el.clientHeight),
  }));
  // Move onto the chosen area, including when it lives inside the featured iframe.
  const box = await scroller.boundingBox();
  const screen = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  await page.mouse.move(
    box ? Math.max(5, Math.min(screen.width - 5, box.x + box.width / 2)) : screen.width / 2,
    box ? Math.max(5, Math.min(screen.height - 5, box.y + Math.min(box.height / 2, 350))) : screen.height / 2,
  );
  const initial = await state();
  if (initial.max <= 5) {
    console.log('The entire details content fits on screen; there is no scrollable content.');
    return;
  }
  for (const direction of [1, -1]) {
    const deadline = Date.now() + 45000;
    let atEdge = 0;
    let stalled = 0;
    while (Date.now() < deadline && atEdge < 5) {
      const before = await state();
      await page.mouse.wheel(0, direction * 120);
      await page.waitForTimeout(100);
      const after = await state();
      const reached = direction > 0 ? after.top >= after.max - 5 : after.top <= 5;
      atEdge = reached ? atEdge + 1 : 0;
      stalled = !reached && Math.abs(after.top - before.top) < 1 ? stalled + 1 : 0;
      if (stalled >= 15) throw new Error('Mouse-wheel scrolling is blocked on the Facility page.');
    }
    const final = await state();
    expect(direction > 0 ? final.max - final.top : final.top,
      direction > 0 ? 'Facility must reach the bottom' : 'Facility must return to the top').toBeLessThanOrEqual(5);
    console.log(direction > 0 ? 'Reached the bottom of Facility page.' : 'Returned to the top of Facility page.');
    await page.waitForTimeout(1500);
  }
}

// Never depend on the facility name from a job that might no longer be listed.
function isFacilityHref(href) {
  if (!href || /javascript:|^#|jobsearchresults/i.test(href)) return false;
  return /(?:\/(?:facilities|facility)(?:[/?]|$)|facility(?:profile|details?)(?:[./?]|$)|[?&]facilityid=)/i.test(href);
}

async function pickFacility(target) {
  let selected;
  await expect.poll(async () => {
    // Prefer links explicitly identified as Facility or carrying a facility address.
    const links = target.getByRole('link');
    for (let index = 0; index < await links.count(); index++) {
      const link = links.nth(index);
      if (!await link.isVisible()) continue;
      const href = await link.getAttribute('href');
      const name = (await link.innerText()).trim();
      if (isFacilityHref(href) || /^facility(?:\s|$)/i.test(name)) {
        selected = link;
        return true;
      }
    }
    // Older detail layouts place the facility-name link immediately after its label.
    const labelledLink = target.locator('xpath=//*[self::dt or self::th or self::strong or self::b or self::label or self::span][normalize-space(.)="Facility" or normalize-space(.)="Facility:"]/following-sibling::*[1]//a | //dt[normalize-space(.)="Facility" or normalize-space(.)="Facility:"]/following-sibling::dd[1]//a');
    for (let index = 0; index < await labelledLink.count(); index++) {
      if (await labelledLink.nth(index).isVisible()) {
        selected = labelledLink.nth(index);
        return true;
      }
    }
    // Preserve the recorded link as a final fallback, not as a requirement.
    const recorded = target.getByRole('link', { name: 'Banner Hospital Physicians -', exact: false }).first();
    if (await recorded.isVisible()) {
      selected = recorded;
      return true;
    }
    return false;
  }, { timeout: 15000, message: 'The selected job must have an identifiable Facility link' }).toBe(true);
  if (!selected) throw new Error('No Facility link found on this job.');
  return selected;
}

test('select an available job, open Facility, and scroll only Facility', async ({ playwright }) => {
  // Separate browser avoids Desktop Chrome preset conflicts with viewport: null.
  const browser = await playwright.chromium.launch({
    headless: false,
    args: ['--start-maximized'],
  });
  const context = await browser.newContext({
    viewport: null,
    deviceScaleFactor: undefined,
    isMobile: false,
    hasTouch: false,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  page.setDefaultNavigationTimeout(60000);
  try {
    await page.goto(RESULTS_URL, { waitUntil: 'domcontentloaded' });
    const job = await pickAvailableJob(page);
    await pause(page, 'Opening the selected Facility page...');
    const details = await openDetails(context, page, () => job.click());
    // No scrolling is performed on results or on the job-details page.
    const facility = await pickFacility(details.target);
    await pause(details.page, 'Opening the selected job’s Facility...');
    const facilityPage = await openDetails(context, details.page, () => facility.click());
    await scrollFacility(facilityPage.page, facilityPage.target);
  } finally {
    await browser.close();
  }
});