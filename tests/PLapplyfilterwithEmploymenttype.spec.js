import { test } from '@playwright/test';
import { MAIN_SITE_VIEWPORT, RESULTS_URL, filterResults, openResultsPage, startMainSiteRun } from './helpers/main-site.js';

// Public site, no inputs: opens the Employment Type filter, selects its options, applies the filters,
// then clears the search.
// Daily job totals are never asserted.
// npx playwright test tests/PLapplyfilterwithEmploymenttype.spec.js --project=chromium   (add --headed to watch)

const FILTER = { name: 'Employment Type', ids: ['#chk_54594_EmploymentTypes', '#chk_54595_EmploymentTypes', '#chk_54596_EmploymentTypes', '#chk_54597_EmploymentTypes'], clear: true };

test.use({ viewport: MAIN_SITE_VIEWPORT });

test('filter jobs by Employment Type, apply, then clear search', async ({ context, page, headless }) => {
  test.setTimeout(5 * 60 * 1000);
  const log = startMainSiteRun('Main Site Filter: Employment Type', { context, headless, target: RESULTS_URL });

  await openResultsPage(page, log);
  await filterResults(page, log, FILTER);

  log.finish('Filtered the job search results by Employment Type, then cleared the search.');
});
