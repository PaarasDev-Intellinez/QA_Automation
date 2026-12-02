import { test } from '@playwright/test';
import { MAIN_SITE_VIEWPORT, RESULTS_URL, filterResults, openResultsPage, startMainSiteRun } from './helpers/main-site.js';

// Public site, no inputs: opens the Loan Assistance filter, selects its options and applies the filters.
// Daily job totals are never asserted.
// npx playwright test tests/PLApplyFilterwithloanassistance.spec.js --project=chromium   (add --headed to watch)

const FILTER = { name: 'Loan Assistance', ids: ['#chk_5609_LoanAssistance', '#chk_-1_LoanAssistance'], clear: false };

test.use({ viewport: MAIN_SITE_VIEWPORT });

test('filter jobs by Loan Assistance and apply filters', async ({ context, page, headless }) => {
  test.setTimeout(5 * 60 * 1000);
  const log = startMainSiteRun('Main Site Filter: Loan Assistance', { context, headless, target: RESULTS_URL });

  await openResultsPage(page, log);
  await filterResults(page, log, FILTER);

  log.finish('Filtered the job search results by Loan Assistance.');
});
