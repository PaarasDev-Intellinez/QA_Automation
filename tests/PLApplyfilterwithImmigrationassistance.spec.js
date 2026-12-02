import { test } from '@playwright/test';
import { MAIN_SITE_VIEWPORT, RESULTS_URL, filterResults, openResultsPage, startMainSiteRun } from './helpers/main-site.js';

// Public site, no inputs: opens the Immigration Assistance filter, selects its options, applies the filters,
// then clears the search.
// Daily job totals are never asserted.
// npx playwright test tests/PLApplyfilterwithImmigrationassistance.spec.js --project=chromium   (add --headed to watch)

const FILTER = { name: 'Immigration Assistance', ids: ['#chk_57251_ImmigrationAssistance', '#chk_57252_ImmigrationAssistance', '#chk_57253_ImmigrationAssistance'], clear: true };

test.use({ viewport: MAIN_SITE_VIEWPORT });

test('filter jobs by Immigration Assistance, apply, then clear search', async ({ context, page, headless }) => {
  test.setTimeout(5 * 60 * 1000);
  const log = startMainSiteRun('Main Site Filter: Immigration Assistance', { context, headless, target: RESULTS_URL });

  await openResultsPage(page, log);
  await filterResults(page, log, FILTER);

  log.finish('Filtered the job search results by Immigration Assistance, then cleared the search.');
});
