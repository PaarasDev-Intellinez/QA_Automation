// Shared building blocks for the PracticeLink main (public) site scripts.
//
// These scripts take no run inputs and never sign in, create accounts or send
// emails: they only view public pages and check that controls respond. The
// helpers come from the verified PLBasicsanity.spec.js flow so every main-site
// script behaves and reports the same way (header, numbered STEP / PASS / FAIL
// lines, final RESULT) as the Admin scripts.
//
// Security verification screens are reported as failures and never bypassed.

import { expect } from '@playwright/test';
import { isDevKitRun } from './devkit-bridge.js';
import { createRunLog } from './run-log.js';

export const HOME_URL = 'https://www.practicelink.com/';
export const RESULTS_URL = 'https://jobs.practicelink.com/jobboard/jobsearchresults?';

// Fixed desktop-sized viewport so layouts match in headless and headed runs.
// Apply in each spec with test.use({ viewport: MAIN_SITE_VIEWPORT }).
export const MAIN_SITE_VIEWPORT = { width: 1920, height: 1080 };

export const CONTROL_MS = 20000;
const NAVIGATION_MS = 45000;
const GAP_MS = 2500; // Viewing pauses only; readiness always uses assertions.
const SCROLL_LEG_MS = 4500;

const LOCATION_LABEL = 'City and State, or Postal Code';

/** Matches a label with or without a changing job count, e.g. "Physician (32,677)". */
export const countLabel = name =>
  new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\s*\\(\\d[\\d,]*\\))?\\s*$`, 'i');

/**
 * Applies the shared timeouts and prints the run header.
 * @param {string} title  Script name shown in the header and summary.
 * @param {{ context: import('@playwright/test').BrowserContext, headless: boolean, target: string }} options
 */
export function startMainSiteRun(title, { context, headless, target }) {
  context.setDefaultTimeout(CONTROL_MS);
  context.setDefaultNavigationTimeout(NAVIGATION_MS);
  const log = createRunLog(title);
  log.start({
    Target: target,
    Mode: isDevKitRun() ? 'DevKit (public site; no inputs)' : 'Standalone CLI (public site; no inputs)',
    Browser: headless ? 'Chromium (headless)' : 'Chromium (headed)',
  });
  return log;
}

// ---- Page readiness, clicks and pauses --------------------------------------

export async function ready(target) {
  await expect(target.locator('body')).toBeVisible();
  if (await target.getByText(/performing security verification|verify you are human|just a moment/i).first().isVisible()) {
    throw new Error('PracticeLink security verification blocked this flow; it is not bypassed.');
  }
}

export async function click(locator) {
  await expect(locator).toBeVisible({ timeout: CONTROL_MS });
  await locator.click({ timeout: CONTROL_MS });
}

/** Short viewing pause so headed runs can be followed; never used as a readiness wait. */
export async function pause(page) {
  if (!page.isClosed()) await page.waitForTimeout(GAP_MS);
}

export async function firstVisible(locator) {
  for (let i = 0; i < await locator.count(); i++) {
    if (await locator.nth(i).isVisible()) return locator.nth(i);
  }
  throw new Error('No visible matching link/option available');
}

/** Visible text or aria-label of a link, for log lines. */
export async function linkText(locator) {
  const text = (await locator.getAttribute('aria-label').catch(() => null)) || await locator.innerText().catch(() => '');
  return text.replace(/\s+/g, ' ').trim().slice(0, 120) || '(no text)';
}

// ---- Scrolling ---------------------------------------------------------------

/**
 * Smoothly scrolls the document (or its largest visible scrolling panel) to the
 * bottom and back to the top. Works on a Page or a Frame.
 * @returns {Promise<{ overflow: boolean }>}
 */
export async function smoothPageScroll(page) {
  const state = await page.evaluate(async (legMs) => {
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
    if (target.scrollHeight <= target.clientHeight + 2) return { overflow: false };
    const oldBehavior = target.style.scrollBehavior;
    const oldSnap = target.style.scrollSnapType;
    target.style.scrollBehavior = 'auto';
    target.style.scrollSnapType = 'none';
    const animate = (down) => new Promise(resolve => {
      const start = performance.now();
      const initial = target.scrollTop;
      function frame(now) {
        const progress = Math.min((now - start) / legMs, 1);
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
      await new Promise(resolve => setTimeout(resolve, 800));
      // Lazy-loaded content can extend the page after reaching the old bottom.
      for (let i = 0; i < 3 && target.scrollHeight - target.clientHeight - target.scrollTop > 5; i++) {
        await animate(true);
        await new Promise(resolve => setTimeout(resolve, 300));
      }
      const bottomGap = target.scrollHeight - target.clientHeight - target.scrollTop;
      await animate(false);
      return { overflow: true, bottomGap, top: target.scrollTop };
    } finally {
      target.style.scrollBehavior = oldBehavior;
      target.style.scrollSnapType = oldSnap;
    }
  }, SCROLL_LEG_MS);
  if (state.overflow) {
    expect(state.bottomGap, 'Smooth scrolling must reach the bottom').toBeLessThanOrEqual(5);
    expect(state.top, 'Smooth scrolling must return to the top').toBeLessThanOrEqual(5);
  }
  return state;
}

/** Scrolls a Page or Frame and reports the outcome in the run log. */
export async function scrollPage(target, log, label) {
  const { overflow } = await smoothPageScroll(target);
  log.info(overflow
    ? `Scrolled the ${label} to the bottom and back to the top`
    : `The ${label} fits in the window; no scrolling needed`);
}

// ---- Navigation --------------------------------------------------------------

/** Finds the page (same tab or a new tab) that shows a control, and brings it to the front. */
export async function pageWithControl(context, role, name) {
  let found;
  await expect.poll(async () => {
    for (const p of [...context.pages()].reverse()) {
      if (!p.isClosed() && await p.getByRole(role, { name, exact: true }).isVisible()) { found = p; return true; }
    }
    return false;
  }, { timeout: CONTROL_MS, message: `Expected ${name}` }).toBe(true);
  if (!found) throw new Error(`Missing ${name}`);
  await found.bringToFront();
  return found;
}

/**
 * Clicks a link and returns where it opened: the same tab, a parent or source
 * frame, or a new tab. `target` is the Page or Frame showing the destination
 * and `owner` is the Page that contains it.
 */
export async function openLink(context, page, locator, source = page) {
  const tabs = new Set(context.pages());
  const pageUrl = page.url();
  const previous = source.url();
  const navigated = new Set();
  // Capture same-URL document navigation as well as iframe-to-parent navigation.
  const onNavigation = frame => navigated.add(frame);
  page.on('framenavigated', onNavigation);
  let target;
  try {
    await click(locator);
    await expect.poll(() => {
      target = context.pages().find(p => !tabs.has(p) && !p.isClosed() && p.url() !== 'about:blank');
      if (!target && !page.isClosed() && (page.url() !== pageUrl || navigated.has(page.mainFrame()))) target = page;
      if (!target && source !== page && !source.isDetached() && (source.url() !== previous || navigated.has(source))) target = source;
      return Boolean(target);
    }, { timeout: CONTROL_MS, message: 'Clicked link must navigate in the same tab, parent frame, source frame, or a new tab' }).toBe(true);
  } finally {
    page.off('framenavigated', onNavigation);
  }
  if (!target) throw new Error('Clicked link did not open a destination');
  const owner = typeof target.page === 'function' ? target.page() : target;
  await owner.bringToFront();
  await target.waitForLoadState('domcontentloaded', { timeout: CONTROL_MS });
  await ready(target);
  return { target, owner };
}

/** Step: open the PracticeLink home page. */
export async function openHomePage(page, log) {
  await log.step('Open the PracticeLink home page', async () => {
    await page.goto(HOME_URL, { waitUntil: 'domcontentloaded' });
    await ready(page);
    log.info(`Home page loaded: ${page.url()}`);
  });
}

/** Step: open the job search results page directly. */
export async function openResultsPage(page, log) {
  await log.step('Open the job search results page', async () => {
    await page.goto(RESULTS_URL, { waitUntil: 'domcontentloaded' });
    await ready(page);
    await expect(page).toHaveURL(/jobboard\/jobsearchresults/i);
    await expect(page.getByRole('textbox', { name: LOCATION_LABEL })).toBeVisible();
    log.info(`Results page loaded: ${page.url()}`);
  });
}

/** Step: click Search Jobs on the home page; returns the results page (same or new tab). */
export async function searchJobsFromHome(context, page, log) {
  return log.step('Click Search Jobs on the home page', async () => {
    const button = page.getByRole('button', { name: 'search jobs', exact: true });
    await expect(button).toBeVisible();
    await pause(page); // let the home search form finish initializing
    const opened = await openLink(context, page, button);
    const results = opened.owner;
    await expect(results).toHaveURL(/jobboard\/jobsearchresults/i);
    await expect(results.getByRole('textbox', { name: LOCATION_LABEL })).toBeVisible();
    log.info(`Results page opened: ${results.url()}`);
    return results;
  });
}

// ---- Job search results ------------------------------------------------------

/** Reads the results heading, e.g. "Physician Jobs (1,234)", without waiting. */
async function resultsHeading(page) {
  const heading = page.getByRole('heading', { name: /jobs.*\(\d[\d,]*\)/i }).first();
  return await heading.isVisible() ? (await heading.innerText()).replace(/\s+/g, ' ').trim() : null;
}

/** Logs the results heading when shown, otherwise the results address. */
export async function logResults(page, log) {
  const heading = await resultsHeading(page).catch(() => null);
  log.info(heading ? `Results: ${heading}` : `Results page: ${page.url()}`);
}

/** Clicks a control that reloads the results and waits for the new document; never accepts stale results. */
export async function submitResults(page, locator) {
  const navigation = page.waitForEvent('framenavigated', {
    predicate: frame => frame === page.mainFrame(), timeout: CONTROL_MS,
  });
  await Promise.all([navigation, click(locator)]);
  await ready(page);
  await expect(page.getByRole('textbox', { name: LOCATION_LABEL })).toBeVisible();
  await smoothPageScroll(page);
  await pause(page);
}

export async function findJobs(page) {
  await submitResults(page, page.getByRole('button', { name: 'Find Jobs', exact: true }).first());
}

/**
 * Steps: open a results filter, select its options, Apply Filters and,
 * optionally, Clear Search. Daily job totals are never asserted.
 * @param {{ name: string, ids: string[], clear?: boolean }} filter
 */
export async function filterResults(page, log, { name, ids, clear = false }) {
  await log.step(`Open the "${name}" filter`, async () => {
    await click(page.getByRole('button', { name, exact: true }));
    await pause(page);
  });
  await log.step(`Select ${ids.length} "${name}" option(s)`, async () => {
    for (const id of ids) {
      const box = page.locator(id);
      await box.check();
      await expect(box).toBeChecked();
      const label = await box.evaluate(el => el.labels?.[0]?.innerText || '').catch(() => '');
      log.info(`Checked ${label ? `"${label.replace(/\s+/g, ' ').trim()}"` : id}`);
      await pause(page);
    }
  });
  await log.step('Apply Filters', async () => {
    await submitResults(page, page.getByRole('button', { name: 'Apply Filters', exact: true }));
    await logResults(page, log);
  });
  if (clear) {
    await log.step('Clear Search', async () => {
      await submitResults(page, page.getByRole('link', { name: 'Clear Search', exact: true }));
      await logResults(page, log);
    });
  }
}

// ---- Location autocomplete ---------------------------------------------------

async function locationOptions(page, input) {
  // Re-read the association AFTER typing: many widgets set it only when opened.
  const ids = (await input.getAttribute('aria-controls') || await input.getAttribute('aria-owns') || '').split(/\s+/).filter(Boolean);
  const containers = ids.map(id => `[id=${JSON.stringify(id)}]`);
  // Common autocomplete families; current PracticeLink markup is unverified here.
  containers.push('.ui-autocomplete', '.autocomplete-suggestions', '.autocomplete-results', '.typeahead', '.tt-menu', '.tt-dropdown-menu', '[role="listbox"]', '[class*="autocomplete" i][class*="dropdown" i]');
  const selectors = containers.map(container => `${container} [role="option"]:visible, ${container} [role="treeitem"]:visible, ${container} .ui-menu-item:visible, ${container} .autocomplete-suggestion:visible, ${container} .tt-suggestion:visible, ${container} li:visible`);
  selectors.push('.pac-container:visible .pac-item:visible');
  return page.locator(selectors.join(', ')).filter({ hasText: /\S/ });
}

// Preferred suggestion per typed text; any other real suggestion is accepted as a fallback.
const LOCATION_PREFERRED = {
  '998': /Haines,\s*Alaska\s*-\s*99827/i,
  'New York': /New York/i,
};
const LOCATION_ANY = {
  '998': /\b998\d{2}\b/,
  'New York': /New York/i,
};

async function markSuggestion(page, preferredSource, anySource, phase) {
  // Scans the live DOM for the deepest VISIBLE element whose text matches,
  // ignoring anything that already matched before typing (job cards etc.).
  return page.evaluate(({ preferredSource, anySource, phase }) => {
    const preferred = new RegExp(preferredSource, 'i');
    const any = new RegExp(anySource, 'i');
    const visible = el => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
    };
    const nodes = [...document.querySelectorAll('li, a, div, span, p, [role="option"], [role="treeitem"]')]
      .filter(el => !el.closest('input, textarea, select, script, style, label'));
    const leaf = (el, re) => re.test(el.innerText || '') && ![...el.children].some(c => re.test(c.innerText || ''));
    if (phase === 'before') {
      document.querySelectorAll('[data-pl-pre]').forEach(el => el.removeAttribute('data-pl-pre'));
      nodes.forEach(el => { if (visible(el) && any.test(el.innerText || '')) el.setAttribute('data-pl-pre', '1'); });
      return '';
    }
    document.querySelectorAll('[data-pl-suggestion]').forEach(el => el.removeAttribute('data-pl-suggestion'));
    for (const re of [preferred, any]) {
      const hit = nodes.find(el => visible(el) && !el.hasAttribute('data-pl-pre') && !el.closest('[data-pl-pre]') && leaf(el, re) && (el.innerText || '').trim().length < 120);
      if (hit) { hit.setAttribute('data-pl-suggestion', '1'); return hit.innerText.trim(); }
    }
    return '';
  }, { preferredSource, anySource, phase });
}

/** Types a location, picks a dropdown suggestion and runs Find Jobs. */
export async function searchLocation(page, text, log) {
  const input = page.getByRole('textbox', { name: LOCATION_LABEL });
  const preferred = (LOCATION_PREFERRED[text] || new RegExp(text, 'i')).source;
  const any = (LOCATION_ANY[text] || new RegExp(text, 'i')).source;
  let picked = '';
  for (let attempt = 0; attempt < 3 && !picked; attempt++) {
    await click(input);
    await input.fill('');
    await page.keyboard.press('Escape').catch(() => {});
    await markSuggestion(page, preferred, any, 'before');
    await click(input);
    await input.pressSequentially(text, { delay: 250 });
    await expect.poll(async () => {
      // Classic widget containers first, then the generic DOM scan.
      const options = await locationOptions(page, input);
      const n = await options.count();
      for (let i = 0; i < n; i++) {
        const o = options.nth(i);
        const t = (await o.innerText().catch(() => '')).trim();
        if (new RegExp(preferred, 'i').test(t)) { await o.evaluate(el => el.setAttribute('data-pl-suggestion', '1')); picked = t; return true; }
      }
      picked = await markSuggestion(page, preferred, any, 'after');
      if (!picked && n) { const o = options.first(); picked = (await o.innerText()).trim(); await o.evaluate(el => el.setAttribute('data-pl-suggestion', '1')); }
      return !!picked;
    }, { timeout: 10000, message: `Expected a location dropdown suggestion for ${text}` }).toBe(true).catch(error => {
      if (attempt === 2) throw error;
    });
  }
  log.info(`Location ${text}: selecting "${picked}"`);
  await pause(page);
  const option = page.locator('[data-pl-suggestion]').first();
  await option.hover().catch(() => {});
  await option.click();
  await expect(input).not.toHaveValue('');
  log.info(`Location field now: ${await input.inputValue()}`);
  await pause(page);
  await findJobs(page);
  await logResults(page, log);
}

// ---- Job details and profile pages -------------------------------------------

/** True for a job-details address (not results, apply or script links). */
export function jobHref(href) {
  return Boolean(href) && !/jobsearchresults|javascript:|^#|\/apply(?:\/|\?|$)/i.test(href) &&
    /\/(?:jobs?\/[^/?#]+|jobdetails?(?:[/?]|$)|jobboard\/jobdetails?(?:[/?]|$))/i.test(href);
}

/** Finds the first visible job link in the "Featured jobs" frame of the results page. */
export async function featuredJobLink(results) {
  for (const frame of results.frames()) {
    if (frame === results.mainFrame()) continue;
    const element = await frame.frameElement();
    if (!/featured jobs/i.test(await element.getAttribute('title') || '')) continue;
    const anchors = frame.locator('a[href]');
    for (let i = 0; i < await anchors.count(); i++) {
      const a = anchors.nth(i);
      if (jobHref(await a.getAttribute('href')) && await a.isVisible()) return { link: a, source: frame };
    }
  }
  throw new Error('No available job link in the Featured jobs frame');
}

/** Addresses of every visible job-details link on the results page (all frames). */
export async function availableJobHrefs(results) {
  const jobs = [];
  for (const frame of results.frames()) {
    const links = await frame.locator('a[href]')
      .evaluateAll(nodes => nodes.filter(a => a.getClientRects().length).map(a => a.href))
      .catch(() => []);
    for (const href of links) if (jobHref(href) && !jobs.includes(href)) jobs.push(href);
  }
  return jobs;
}

/** Finds a working "Next" job link in any frame of a job-details page. */
export async function nextJobLink(target) {
  const variants = [
    target.getByRole('link', { name: /^(?:next(?:\s+job)?|next\s*[›»→]|[›»→]\s*next)$/i }),
    target.locator('a[rel="next"], a[title*="Next" i], a[aria-label*="next job" i]'),
    target.getByRole('button', { name: /^next(?:\s+job)?$/i }),
  ];
  for (const links of variants) {
    for (let i = 0; i < await links.count(); i++) {
      const a = links.nth(i);
      if (await a.isVisible() && await a.isEnabled() && await a.getAttribute('aria-disabled') !== 'true') return a;
    }
  }
  return undefined;
}

const profilePatterns = {
  Facility: /\/facilit(?:y|ies|yprofile)(?:[./?]|$)|[?&]facilityid=/i,
  Employer: /\/employer(?:s|profile)?(?:[./?]|$)|[?&](?:employer|member)id=|\/jobboard\/members?(?:[/?]|$)/i,
  Recruiter: /\/recruiter(?:s|profile|details?)?(?:[./?]|$)|[?&](?:recruiter|contact|agent)id=|\/jobboard\/(?:recruiter|agent)(?:[/?]|$)/i,
};

/**
 * Finds a Facility, Employer or Recruiter profile link on a job-details Page or Frame.
 * @param {'Facility' | 'Employer' | 'Recruiter'} kind
 */
export async function profileLink(target, kind) {
  const anchors = target.getByRole('link');
  for (let i = 0; i < await anchors.count(); i++) {
    const a = anchors.nth(i);
    const href = await a.getAttribute('href');
    const text = (await a.innerText()).trim();
    if (href && profilePatterns[kind].test(href) && !/^(employers?|recruiters?|post a job)$/i.test(text) && await a.isVisible()) return a;
  }
  const label = kind === 'Recruiter' ? 'Recruiter|Recruiter Profile|Posted By|Contact Recruiter' : kind === 'Employer' ? 'Employer|Employer Profile|Organization' : 'Facility';
  const labelled = target.locator('dt, th, strong, b, label, span').filter({ hasText: new RegExp(`^(?:${label}):?$`, 'i') });
  for (let i = 0; i < await labelled.count(); i++) {
    const sibling = labelled.nth(i).locator('xpath=following-sibling::*[1]').locator('a');
    for (let j = 0; j < await sibling.count(); j++) if (await sibling.nth(j).isVisible()) return sibling.nth(j);
  }
  const named = target.getByRole('link', { name: new RegExp(`^(?:view )?${kind}(?:'s)? profile`, 'i') });
  if (await named.count()) return firstVisible(named);
  if (kind === 'Recruiter') {
    const card = target.locator('[class*="recruiter" i] h2 a[href], [class*="recruiter" i] h3 a[href], [class*="recruiter" i] a[href*="recruiter" i]');
    for (let i = 0; i < await card.count(); i++) if (await card.nth(i).isVisible()) return card.nth(i);
  }
  return undefined;
}

/**
 * Steps: find an available job that links a Facility / Employer / Recruiter
 * profile, open that profile and scroll it. Not every job lists every profile,
 * so up to twelve available jobs are tried; no job or profile name is required.
 * @param {'Facility' | 'Employer' | 'Recruiter'} kind
 */
export async function openJobProfile(context, results, log, kind) {
  const found = await log.step(`Find an available job with a ${kind} link`, async () => {
    let jobs = [];
    await expect.poll(async () => (jobs = await availableJobHrefs(results)).length, {
      timeout: CONTROL_MS, message: 'At least one available job is required (or the site is showing a security check)',
    }).toBeGreaterThan(0);
    log.info(`${jobs.length} available job(s) on the results page`);
    const checked = jobs.slice(0, 12);
    for (const [index, href] of checked.entries()) {
      const detail = await context.newPage();
      await detail.goto(href, { waitUntil: 'domcontentloaded' });
      await ready(detail);
      for (const frame of detail.frames()) {
        const link = await profileLink(frame, kind).catch(() => undefined);
        if (link) {
          log.info(`Job ${index + 1} of ${checked.length} has a ${kind} link: ${detail.url()}`);
          return { detail, frame, link };
        }
      }
      log.info(`Job ${index + 1} of ${checked.length} has no ${kind} link; trying the next job`);
      await detail.close();
    }
    throw new Error(`None of the ${checked.length} checked job(s) has a visible ${kind} profile link`);
  });

  const opened = await log.step(`Open the ${kind} page`, async () => {
    log.info(`Clicking ${kind}: ${await linkText(found.link)}`);
    await pause(found.detail);
    const result = await openLink(context, found.detail, found.link, found.frame);
    log.info(`${kind} page opened: ${result.target.url()}`);
    return result;
  });

  await log.step(`Scroll the ${kind} page`, async () => {
    await scrollPage(opened.target, log, `${kind} page`);
    await pause(opened.owner);
  });
}
