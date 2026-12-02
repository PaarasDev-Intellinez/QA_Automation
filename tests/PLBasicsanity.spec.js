import { test, expect } from '@playwright/test';
import { isDevKitRun } from './helpers/devkit-bridge.js';
import { createRunLog } from './helpers/run-log.js';

// npx playwright test tests/PLBasicsanity.spec.js --project=chromium --workers=1 --retries=0
// Runs headless by default (the browser comes from the Playwright config, like the
// Admin specs); add --headed to watch it.
// Relaxed 15-minute safety timeout; no artificial five-minute cut-off.
// Security blocks, unavailable required links and failed checks remain failures.
// Sign-up/sign-in cover empty-field validation only: no accounts or emails created.
const HOME = 'https://www.practicelink.com/';
const RESULTS = 'https://jobs.practicelink.com/jobboard/jobsearchresults?';
const GAP_MS = 2500; // Viewing pauses; readiness always uses assertions.
const CONTROL_MS = 20000;
const SCROLL_LEG_MS = 4500;
const MAX_RUN_MS = 15 * 60 * 1000;
const countLabel = name => new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\s*\\(\\d[\\d,]*\\))?\\s*$`, 'i');

async function smoothPageScroll(page) {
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
    if (target.scrollHeight <= target.clientHeight + 2) {
      console.log('No scroll needed: this page fits within the window.');
      return { overflow: false };
    }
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
}



async function ready(target) {
  await expect(target.locator('body')).toBeVisible();
  if (await target.getByText(/performing security verification|verify you are human|just a moment/i).first().isVisible()) {
    throw new Error('PracticeLink security verification blocked this flow; it is not bypassed.');
  }
}
async function show(page) {
  await page.bringToFront();
  await ready(page);
  await smoothPageScroll(page);
}
async function click(locator) {
  await expect(locator).toBeVisible({ timeout: CONTROL_MS });
  await locator.click({ timeout: CONTROL_MS });
}
async function pause(page) {
  if (!page.isClosed()) await page.waitForTimeout(GAP_MS);
}
async function screen(context, role, name) {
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
async function openLink(context, page, locator, source = page) {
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
async function firstVisible(locator) {
  for (let i = 0; i < await locator.count(); i++) {
    if (await locator.nth(i).isVisible()) return locator.nth(i);
  }
  throw new Error('No visible matching link/option available');
}
async function submitResults(page, locator) {
  // Arm a document-navigation wait before submit; never accept stale results.
  const navigation = page.waitForEvent('framenavigated', {
    predicate: frame => frame === page.mainFrame(), timeout: CONTROL_MS,
  });
  await Promise.all([navigation, click(locator)]);
  await ready(page);
  await expect(page.getByRole('textbox', { name: 'City and State, or Postal Code' })).toBeVisible();
  await smoothPageScroll(page);
  await pause(page);
}
async function findJobs(page) {
  await submitResults(page, page.getByRole('button', { name: 'Find Jobs', exact: true }).first());
}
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
async function location(page, text, log) {
  const input = page.getByRole('textbox', { name: 'City and State, or Postal Code' });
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
}
async function nextJobLink(target) {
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
function jobHref(href) {
  return Boolean(href) && !/jobsearchresults|javascript:|^#|\/apply(?:\/|\?|$)/i.test(href) &&
    /\/(?:jobs?\/[^/?#]+|jobdetails?(?:[/?]|$)|jobboard\/jobdetails?(?:[/?]|$))/i.test(href);
}
const profilePatterns = {
  Facility: /\/facilit(?:y|ies|yprofile)(?:[./?]|$)|[?&]facilityid=/i,
  Employer: /\/employer(?:s|profile)?(?:[./?]|$)|[?&](?:employer|member)id=|\/jobboard\/members?(?:[/?]|$)/i,
  Recruiter: /\/recruiter(?:s|profile|details?)?(?:[./?]|$)|[?&](?:recruiter|contact|agent)id=|\/jobboard\/(?:recruiter|agent)(?:[/?]|$)/i,
};
async function profileLink(target, kind) {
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

// Filter selections taken from your recordings; never assert daily job totals.
const FILTERS = [
  ['State/Territory', ['#chk_251_States', '#chk_252_States']],
  ['Practice Type', ['#chk_54415_PracticeTypes', '#chk_53728_PracticeTypes']],
  ['Employment Type', ['#chk_54594_EmploymentTypes', '#chk_54595_EmploymentTypes', '#chk_54596_EmploymentTypes', '#chk_54597_EmploymentTypes']],
  ['Loan Assistance', ['#chk_5609_LoanAssistance', '#chk_-1_LoanAssistance']],
  ['Organization', ['#chk_15401_Members', '#chk_5669_Members']],
  ['Immigration Assistance', ['#chk_57251_ImmigrationAssistance', '#chk_57252_ImmigrationAssistance', '#chk_57253_ImmigrationAssistance']],
  ['Telemedicine Opportunity', ['#chk_0_Telemedicine']],
];

test.describe.configure({ retries: 0 });
// Headless/headed comes from the Playwright config and the --headed flag. A fixed
// desktop-sized viewport replaces the old maximized window so layouts match in both modes.
test.use({ viewport: { width: 1920, height: 1080 } });
test('PracticeLink complete basic sanity from Home', async ({ context, page, headless }) => {
  test.setTimeout(MAX_RUN_MS);
  const started = Date.now();
  const failures = [];
  const completed = [];
  const failedSteps = [];
  const log = createRunLog('Main Site Basic Sanity');
  log.start({
    Target: HOME,
    Mode: isDevKitRun() ? 'DevKit (public site; no inputs)' : 'Standalone CLI (public site; no inputs)',
    Browser: headless ? 'Chromium (headless)' : 'Chromium (headed)',
  });
  { // Block kept from the former try/finally; the context fixture now closes the browser.
    context.setDefaultTimeout(CONTROL_MS);
    context.setDefaultNavigationTimeout(45000);
    const base = page;
    let results = base;
    async function step(name, action) {
      // Stop explicitly with missing coverage, never silently skip to a pass.
      if (Date.now() - started > MAX_RUN_MS - 30000) throw new Error(`Safety timeout nearly exhausted; unfinished: ${name}. Completed: ${completed.join(', ')}`);
      // A failed step is recorded and the run continues; the final check fails the test.
      try { await log.step(name, action); completed.push(name); }
      catch (error) {
        failures.push(`${name}: ${error.message}`);
        failedSteps.push(name);
        log.info(`Error: ${String(error && error.message).split('\n')[0].slice(0, 300)}`);
        const active = context.pages().filter(p => !p.isClosed()).at(-1);
        if (active) await test.info().attach(`${name.replace(/[^a-z0-9]/gi, '-').slice(0, 80)}.png`, {
          body: await active.screenshot(), contentType: 'image/png',
        }).catch(() => {});
      }
    }
    async function resetResults() {
      if (results.isClosed()) results = await context.newPage();
      await results.goto(RESULTS, { waitUntil: 'domcontentloaded' });
      await ready(results);
      await show(results);
    }
    // Without the home page nothing else can run, so this step stops the run on failure.
    await log.step('Open the PracticeLink home page', async () => {
      await base.goto(HOME, { waitUntil: 'domcontentloaded' });
      await ready(base);
      log.info(`Home page loaded: ${base.url()}`);
    });
    await step('Home scroll and Profession / Specialty / Location controls', async () => {
      await show(base);
      await click(base.getByTestId('professions-dropdown')); await pause(base); await base.keyboard.press('Escape');
      await click(base.getByTestId('specialties-dropdown')); await pause(base); await base.keyboard.press('Escape');
      await click(base.getByRole('combobox', { name: 'Location' })); await pause(base); await base.keyboard.press('Escape');
    });
    await step('Featured Employer: click any visible employer and scroll profile', async () => {
      const heading = base.getByRole('heading', { name: 'Featured Employers', exact: true });
      await click(heading);
      const link = await firstVisible(heading.locator('..').locator('a[href*="/employerprofile/"]:has(img)'));
      const opened = await openLink(context, base, link);
      await smoothPageScroll(opened.target);
      await pause(opened.owner);
    });
    await base.goto(HOME, { waitUntil: 'domcontentloaded' });
    await step('Home Search Jobs button opens results', async () => {
      const opened = await openLink(context, base, base.getByRole('button', { name: 'search jobs', exact: true }));
      results = opened.owner;
      await expect(results).toHaveURL(/jobboard\/jobsearchresults/i);
      await show(results);
    });
    // Continue other coverage if Search Jobs failed; the failed step remains FAILED.
    if (!/jobboard\/jobsearchresults/i.test(results.url())) await resetResults();

    await step('Sign in / signup / forgot password / return', async () => {
      await click(results.getByRole('link', { name: 'SIGN IN', exact: true }));
      let auth = await screen(context, 'link', 'Create an Account');
      await show(auth); await pause(auth);
      await click(auth.getByRole('link', { name: 'Create an Account', exact: true }));
      auth = await screen(context, 'textbox', 'Email address');
      await show(auth); await pause(auth);
      for (const name of ['Email address', 'Phone number', 'Password']) {
        const input = auth.getByRole('textbox', { name, exact: true });
        await click(input); await expect(input).toBeEmpty(); await pause(auth);
      }
      await click(auth.getByRole('button', { name: 'Continue', exact: true }));
      await expect(auth.getByRole('textbox', { name: 'Email address', exact: true })).toBeVisible();
      await expect.poll(async () =>
        await auth.locator('input:invalid, [aria-invalid="true"], [role="alert"]').filter({ visible: true }).count(),
      { timeout: CONTROL_MS, message: 'Empty signup must show invalid fields or a validation alert' }).toBeGreaterThan(0);
      await pause(auth);
      await click(auth.getByRole('link', { name: 'Log in', exact: true }));
      auth = await screen(context, 'textbox', 'Username or Email address');
      await show(auth);
      for (const name of ['Username or Email address', 'Password']) {
        await click(auth.getByRole('textbox', { name, exact: true }));
        await expect(auth.getByRole('textbox', { name, exact: true })).toBeEmpty(); await pause(auth);
      }
      await click(auth.getByRole('button', { name: 'SIGN IN', exact: true }));
      await expect(auth.getByRole('textbox', { name: 'Username or Email address', exact: true })).toBeVisible();
      await expect.poll(async () =>
        await auth.locator('input:invalid, [aria-invalid="true"], [role="alert"]').filter({ visible: true }).count(),
      { timeout: CONTROL_MS, message: 'Empty sign-in must show invalid fields or a validation alert' }).toBeGreaterThan(0);
      await pause(auth);
      await click(auth.getByRole('link', { name: 'Forgot Password?', exact: true }));
      auth = await screen(context, 'button', 'Back to PracticeLink');
      await show(auth); await pause(auth);
      await click(auth.getByRole('button', { name: 'Back to PracticeLink', exact: true }));
      auth = await screen(context, 'link', 'Forgot Password?');
      await show(auth);
      await click(auth.getByRole('link', { name: '← Back to PracticeLink.com', exact: true }));
      // Verify a changed screen rather than guessing the return URL.
      await expect.poll(async () => {
        for (const p of context.pages()) {
          if (p.isClosed() || (p !== auth && !auth.isClosed())) continue;
          if (await p.getByRole('button', { name: 'search jobs', exact: true }).isVisible() || await p.getByRole('link', { name: 'SIGN IN', exact: true }).isVisible()) return true;
        }
        return false;
      }, { timeout: CONTROL_MS }).toBe(true);
    });
    await resetResults();
    for (const text of ['998', 'New York']) await step(`Location ${text}: choose suggestion and Find Jobs`, async () => {
      await location(results, text, log);
    });
    await resetResults();
    await step('Profession / Specialty / Keyword / Find Jobs', async () => {
      await click(results.locator('.select2-selection__arrow').first());
      await click(results.getByRole('treeitem', { name: countLabel('Physician') }).first());
      await click(results.locator('.form-group-jsr.specialty .select2-selection__arrow'));
      await click(await firstVisible(results.getByRole('treeitem').filter({ hasText: /\S/ }).filter({ hasNotText: /^All Special/i })));
      await click(results.getByRole('textbox', { name: 'Keyword', exact: true }));
      await findJobs(results);
    });
    await resetResults();
    for (const name of ['Employer Direct', 'Search Firm', 'Both']) await step(`Recruitment type: ${name}`, async () => {
      await submitResults(results, results.getByRole('button', { name: countLabel(name) }));
    });
    for (const [name, ids] of FILTERS) await step(`Filter ${name}, Apply Filters, Clear Search`, async () => {
      await click(results.getByRole('button', { name, exact: true }));
      for (const id of ids) {
        const box = results.locator(id);
        await box.check(); await expect(box).toBeChecked(); await pause(results);
      }
      await submitResults(results, results.getByRole('button', { name: 'Apply Filters', exact: true }));
      await submitResults(results, results.getByRole('link', { name: 'Clear Search', exact: true }));
    });
    await resetResults();
    await step('Grid / list / grid: scroll after every view change', async () => {
      // These positional image selectors are from your recordings; site changes can break them.
      for (const index of [5, 4, 5]) {
        await click(results.getByRole('img').nth(index));
        await pause(results); await ready(results); await smoothPageScroll(results);
      }
    });
    await step('Pagination: 2, Last, 50 per page, with scrolling', async () => {
      await submitResults(results, results.locator('#pagingTop').getByRole('link', { name: '2', exact: true }));
      await smoothPageScroll(results);
      await submitResults(results, results.getByRole('link', { name: 'Last', exact: true }).nth(1));
      await smoothPageScroll(results);
      await click(results.locator('#select2-true-container'));
      await submitResults(results, results.getByRole('treeitem', { name: '50', exact: true }));
      await smoothPageScroll(results);
    });
    await resetResults();
    await step('Featured job: click any available featured job and scroll details', async () => {
      let picked;
      let source;
      for (const frame of results.frames()) {
        if (frame === results.mainFrame()) continue;
        const element = await frame.frameElement();
        if (!/featured jobs/i.test(await element.getAttribute('title') || '')) continue;
        const anchors = frame.locator('a[href]');
        for (let i = 0; i < await anchors.count(); i++) {
          const a = anchors.nth(i);
          if (jobHref(await a.getAttribute('href')) && await a.isVisible()) { picked = a; source = frame; break; }
        }
        if (picked) break;
      }
      if (!picked || !source) throw new Error('No available job link in the Featured jobs frame');
      const opened = await openLink(context, results, picked, source);
      await smoothPageScroll(opened.target);
      if (opened.owner !== results) await opened.owner.close();
    });
    await resetResults();
    await step('Any job details, Next job, Facility / Employer / Recruiter profiles', async () => {
      const jobs = [];
      for (const frame of results.frames()) {
        const anchors = frame.locator('a[href]');
        const links = await anchors.evaluateAll(nodes => nodes.filter(a => a.getClientRects().length).map(a => a.href));
        for (const href of links) if (jobHref(href) && !jobs.includes(href)) jobs.push(href);
      }
      expect(jobs.length, 'At least one available job required').toBeGreaterThan(0);
      const missing = new Set(['Facility', 'Employer', 'Recruiter']);
      let detailsCovered = false;
      let nextCovered = false;
      // Try up to twelve available jobs because not every job lists all profiles.
      for (const href of jobs.slice(0, 12)) {
        let picked;
        let source;
        for (const frame of results.frames()) {
          const anchors = frame.locator('a[href]');
          for (let i = 0; i < await anchors.count(); i++) {
            const a = anchors.nth(i);
            if (await a.evaluate(el => el.href) === href && await a.isVisible()) { picked = a; source = frame; break; }
          }
          if (picked) break;
        }
        if (!picked || !source) continue;
        const openedJob = await openLink(context, results, picked, source);
        const detail = openedJob.owner;
        if (openedJob.target !== detail) await detail.goto(href, { waitUntil: 'domcontentloaded' });
        await ready(detail);
        if (!detailsCovered) { await show(detail); detailsCovered = true; }
        for (const kind of [...missing]) {
          const link = await profileLink(detail, kind);
          if (!link) continue;
          const profileHref = await link.getAttribute('href');
          if (!profileHref) continue;
          const opened = await openLink(context, detail, link);
          await smoothPageScroll(opened.target); await pause(opened.owner);
          missing.delete(kind);
          if (opened.owner !== detail) await opened.owner.close();
          else { await detail.goto(href, { waitUntil: 'domcontentloaded' }); await ready(detail); }
        }
        if (!nextCovered) {
          let next;
          let nextSource;
          for (const frame of detail.frames()) {
            next = await nextJobLink(frame);
            if (next) { nextSource = frame; break; }
          }
          if (next && nextSource) {
            const before = nextSource.url();
            const opened = await openLink(context, detail, next, nextSource);
            expect(opened.target.url(), 'Next must open a different job detail address').not.toBe(before);
            expect(jobHref(opened.target.url()), 'Next must open job details, not results pagination').toBe(true);
            await smoothPageScroll(opened.target); nextCovered = true;
            if (opened.owner !== detail) await opened.owner.close();
          }
        }
        if (detail !== results) await detail.close();
        else await resetResults();
        if (!missing.size && nextCovered) break;
      }
      expect([...missing], 'Missing profile coverage on available jobs').toEqual([]);
      expect(nextCovered, 'No working Next job link found across up to twelve available jobs; this coverage is NOT passed').toBe(true);
    });
    await test.info().attach('sanity-summary.json', {
      body: Buffer.from(JSON.stringify({ elapsedSeconds: (Date.now() - started) / 1000, completed, failures }, null, 2)),
      contentType: 'application/json',
    });
    if (failures.length) {
      log.warn(`${failedSteps.length} of ${completed.length + failedSteps.length} checked flow(s) failed: ${failedSteps.join('; ')}`);
    }
    expect(failures, 'Every sanity flow must pass; see named steps and summary').toEqual([]);
    log.finish('Checked: home controls, featured employer, search, sign-in/sign-up/forgot password, location, profession/specialty, recruitment types, filters, grid/list views, pagination, featured job, job details, Next job and profile pages.');
  }
});