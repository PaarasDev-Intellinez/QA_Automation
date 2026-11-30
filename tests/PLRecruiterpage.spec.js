import { test, expect } from '@playwright/test';

const RESULTS_URL = 'https://jobs.practicelink.com/jobboard/jobsearchresults?';
const GAP_MS = 3500;
test.setTimeout(360000);

async function pause(page, label) {
  console.log(label);
  await page.waitForTimeout(GAP_MS);
}

// Collect current job addresses from results and featured-job frames.
function isJobDetailsHref(href) {
  if (!href || /jobsearchresults|javascript:|^#|\/apply(?:\/|\?|$)/i.test(href)) return false;
  return /\/(?:jobs?\/[^/?#]+|jobdetails?(?:[/?]|$)|jobboard\/jobdetails?(?:[/?]|$))/i.test(href);
}

async function availableJobs(page) {
  let jobs = [];
  await expect.poll(async () => {
    const found = new Set();
    for (const frame of page.frames()) {
      const links = await frame.locator('a[href]').evaluateAll(anchors =>
        anchors.map(a => ({ href: a.href, visible: a.getClientRects().length > 0 }))
      ).catch(() => []);
      for (const link of links) {
        if (link.visible && isJobDetailsHref(link.href)) found.add(link.href);
      }
    }
    jobs = [...found];
    return jobs.length;
  }, { timeout: 30000, message: 'No jobs available, or the site is showing a security check.' }).toBeGreaterThan(0);
  return jobs;
}

// Handle either a new tab or navigation in the same tab/frame.
async function openDetails(context, page, click, source) {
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
    else if (source && source !== page) destination = page.frames().find(frame =>
      frame === source && frameUrls.has(frame) && frame.url() !== frameUrls.get(frame));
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
async function scrollRecruiter(page, target) {
  await pause(page, 'Scrolling the Recruiter profile page down, then back up...');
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
      if (stalled >= 15) throw new Error('Mouse-wheel scrolling is blocked on the Recruiter profile page.');
    }
    const final = await state();
    expect(direction > 0 ? final.max - final.top : final.top,
      direction > 0 ? 'Recruiter profile must reach the bottom' : 'Recruiter profile must return to the top').toBeLessThanOrEqual(5);
    console.log(direction > 0 ? 'Reached the bottom of Recruiter profile page.' : 'Returned to the top of Recruiter profile page.');
    await page.waitForTimeout(1500);
  }
}

// Never depend on the recruiter name from a job that might no longer be listed.
function isRecruiterHref(href) {
  if (!href || /javascript:|^#|jobsearchresults|\/facilit(?:y|ies)(?:[/?]|$)|\/(?:employers?|employer)(?:[/?]|$)/i.test(href)) return false;
  return /(?:\/(?:recruiters?|recruiter)(?:[/?]|$)|recruiter(?:profile|details?)(?:[./?]|$)|[?&](?:recruiter|contact|agent)id=|\/jobboard\/(?:recruiter|agent)(?:[/?]|$))/i.test(href);
}

async function pickRecruiter(target) {
  let selected;
  await expect.poll(async () => {
    const links = target.getByRole('link');
    // First prefer recruiter-profile addresses over generic navigation links.
    for (let index = 0; index < await links.count(); index++) {
      const link = links.nth(index);
      if (!await link.isVisible()) continue;
      const href = await link.getAttribute('href');
      const name = ((await link.getAttribute('aria-label')) || await link.innerText()).trim();
      if (isRecruiterHref(href) && !/^(?:recruiters?|for recruiters|recruiter login|post a job)$/i.test(name)) {
        selected = link;
        return true;
      }
    }
    const labelledLink = target.locator('xpath=//*[self::dt or self::th or self::strong or self::b or self::label or self::span][normalize-space(.)="Recruiter" or normalize-space(.)="Recruiter:" or normalize-space(.)="Recruiter Profile" or normalize-space(.)="Contact Recruiter" or normalize-space(.)="Posted By" or normalize-space(.)="Posted By:"]/following-sibling::*[1]//a | //dt[normalize-space(.)="Recruiter" or normalize-space(.)="Recruiter:" or normalize-space(.)="Contact Recruiter" or normalize-space(.)="Posted By" or normalize-space(.)="Posted By:"]/following-sibling::dd[1]//a');
    for (let index = 0; index < await labelledLink.count(); index++) {
      if (await labelledLink.nth(index).isVisible()) {
        selected = labelledLink.nth(index);
        return true;
      }
    }
    const named = target.getByRole('link', { name: /^(?:view\s+)?recruiter(?:'s)?\s+profile(?:\s|$)/i }).first();
    if (await named.isVisible()) {
      selected = named;
      return true;
    }
    // Some recruiter cards are the recruiter's own name inside the details page.
    const card = target.locator('[class*="recruiter" i] h2 a[href], [class*="recruiter" i] h3 a[href], [class*="recruiter" i] a[href*="recruiter" i]').first();
    if (await card.isVisible().catch(() => false)) {
      selected = card;
      return true;
    }
    return false;
  }, { timeout: 5000, message: 'The selected job must have an identifiable Recruiter Profile link' }).toBe(true);
  if (!selected) throw new Error('No Recruiter Profile link found on this job.');
  return selected;
}

test('select an available job, open Recruiter profile, and scroll only Recruiter profile', async ({ playwright }) => {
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
    const jobs = await availableJobs(page);
    let selected;
    // Some jobs have no recruiter profile: try another instead of requiring a name.
    for (const url of jobs.slice(0, 12)) {
      const detailsPage = await context.newPage();
      await detailsPage.bringToFront();
      await detailsPage.goto(url, { waitUntil: 'domcontentloaded' });
      console.log('Checking available job:', url);
      let recruiter;
      for (const frame of detailsPage.frames()) {
        try {
          recruiter = await pickRecruiter(frame);
          selected = { page: detailsPage, target: frame, recruiter };
          break;
        } catch (error) {
          console.log('No identifiable recruiter in this job frame; continuing.');
        }
      }
      if (selected) break;
      await detailsPage.close();
    }
    if (!selected) {
      throw new Error('None of the checked jobs has a visible recruiter-profile link. Check the site security screen or share the failed step.');
    }
    // Do not scroll results or job details. Click the recruiter name on this job.
    console.log('Selected recruiter:', await selected.recruiter.innerText());
    await pause(selected.page, 'Opening this job’s recruiter profile...');
    const recruiterPage = await openDetails(context, selected.page,
      () => selected.recruiter.click(), selected.target);
    await scrollRecruiter(recruiterPage.page, recruiterPage.target);
  } finally {
    await browser.close();
  }
});