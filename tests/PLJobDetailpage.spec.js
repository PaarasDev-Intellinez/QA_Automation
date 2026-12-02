import { test, expect } from '@playwright/test';
import {
  MAIN_SITE_VIEWPORT, RESULTS_URL, featuredJobLink, jobHref, linkText, nextJobLink, openLink, openResultsPage, pause,
  scrollPage, startMainSiteRun,
} from './helpers/main-site.js';

// Public site, no inputs: opens any available featured job from the job search
// results, scrolls its details, then clicks Next and scrolls the next job.
// No job name is required because listings change daily.
// npx playwright test tests/PLJobDetailpage.spec.js --project=chromium   (add --headed to watch)

test.use({ viewport: MAIN_SITE_VIEWPORT });

test('open featured job, scroll details, and click Next', async ({ context, page, headless }) => {
  test.setTimeout(5 * 60 * 1000);
  const log = startMainSiteRun('Main Site Job Detail Page', { context, headless, target: RESULTS_URL });

  await openResultsPage(page, log);

  const job = await log.step('Open an available featured job', async () => {
    let featured;
    await expect.poll(async () => Boolean(featured = await featuredJobLink(page).catch(() => undefined)), {
      message: 'An available job is required in the Featured jobs frame',
    }).toBe(true);
    log.info(`Selected: ${await linkText(featured.link)}`);
    await pause(page);
    const opened = await openLink(context, page, featured.link, featured.source);
    log.info(`Job details opened: ${opened.target.url()}`);
    return opened;
  });

  await log.step('Scroll the job details', async () => {
    await scrollPage(job.target, log, 'job details');
  });

  const next = await log.step('Click Next to open the next job', async () => {
    let link;
    let source;
    for (const frame of job.owner.frames()) {
      link = await nextJobLink(frame);
      if (link) { source = frame; break; }
    }
    if (!link || !source) throw new Error('No working Next job link on the job details page');
    const before = source.url();
    await pause(job.owner);
    const opened = await openLink(context, job.owner, link, source);
    expect(opened.target.url(), 'Next must open a different job detail address').not.toBe(before);
    expect(jobHref(opened.target.url()), 'Next must open job details, not results pagination').toBe(true);
    log.info(`Next job opened: ${opened.target.url()}`);
    return opened;
  });

  await log.step('Scroll the next job details', async () => {
    await scrollPage(next.target, log, 'next job details');
    await pause(next.owner);
  });

  log.finish('Opened a featured job, scrolled its details, then opened and scrolled the next job.');
});
