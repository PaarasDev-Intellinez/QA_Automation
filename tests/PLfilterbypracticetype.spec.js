import { test } from '@playwright/test';
import { MAIN_SITE_VIEWPORT, RESULTS_URL, filterResults, openResultsPage, startMainSiteRun } from './helpers/main-site.js';

// Public site, no inputs: opens the Practice Type filter, selects its options and applies the filters.
// Daily job totals are never asserted.
// npx playwright test tests/PLfilterbypracticetype.spec.js --project=chromium   (add --headed to watch)

const FILTER = { name: 'Practice Type', ids: ['#chk_54415_PracticeTypes', '#chk_53728_PracticeTypes'], clear: false };

test.use({ viewport: MAIN_SITE_VIEWPORT });

test('filter jobs by Practice Type and apply filters', async ({ context, page, headless }) => {
  test.setTimeout(5 * 60 * 1000);
  const log = startMainSiteRun('Main Site Filter: Practice Type', { context, headless, target: RESULTS_URL });

  await openResultsPage(page, log);
  await filterResults(page, log, FILTER);

  log.finish('Filtered the job search results by Practice Type.');
});
