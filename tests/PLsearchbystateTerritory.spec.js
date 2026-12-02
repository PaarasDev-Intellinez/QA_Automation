import { test } from '@playwright/test';
import { MAIN_SITE_VIEWPORT, RESULTS_URL, filterResults, openResultsPage, startMainSiteRun } from './helpers/main-site.js';

// Public site, no inputs: opens the State/Territory filter, selects its options, applies the filters,
// then clears the search.
// Daily job totals are never asserted.
// npx playwright test tests/PLsearchbystateTerritory.spec.js --project=chromium   (add --headed to watch)

const FILTER = { name: 'State/Territory', ids: ['#chk_251_States', '#chk_252_States'], clear: true };

test.use({ viewport: MAIN_SITE_VIEWPORT });

test('filter jobs by State/Territory, apply, then clear search', async ({ context, page, headless }) => {
  test.setTimeout(5 * 60 * 1000);
  const log = startMainSiteRun('Main Site Filter: State/Territory', { context, headless, target: RESULTS_URL });

  await openResultsPage(page, log);
  await filterResults(page, log, FILTER);

  log.finish('Filtered the job search results by State/Territory, then cleared the search.');
});
