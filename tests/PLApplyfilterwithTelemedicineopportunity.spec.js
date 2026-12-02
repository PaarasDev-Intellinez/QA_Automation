import { test } from '@playwright/test';
import { MAIN_SITE_VIEWPORT, RESULTS_URL, filterResults, openResultsPage, startMainSiteRun } from './helpers/main-site.js';

// Public site, no inputs: opens the Telemedicine Opportunity filter, selects its options, applies the filters,
// then clears the search.
// Daily job totals are never asserted.
// npx playwright test tests/PLApplyfilterwithTelemedicineopportunity.spec.js --project=chromium   (add --headed to watch)

const FILTER = { name: 'Telemedicine Opportunity', ids: ['#chk_0_Telemedicine'], clear: true };

test.use({ viewport: MAIN_SITE_VIEWPORT });

test('filter jobs by Telemedicine Opportunity, apply, then clear search', async ({ context, page, headless }) => {
  test.setTimeout(5 * 60 * 1000);
  const log = startMainSiteRun('Main Site Filter: Telemedicine Opportunity', { context, headless, target: RESULTS_URL });

  await openResultsPage(page, log);
  await filterResults(page, log, FILTER);

  log.finish('Filtered the job search results by Telemedicine Opportunity, then cleared the search.');
});
