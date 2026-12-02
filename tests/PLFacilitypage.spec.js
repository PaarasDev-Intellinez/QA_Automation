import { test } from '@playwright/test';
import { MAIN_SITE_VIEWPORT, RESULTS_URL, openJobProfile, openResultsPage, startMainSiteRun } from './helpers/main-site.js';

// Public site, no inputs: opens an available job that links a Facility profile,
// opens that Facility page and scrolls it. Not every job lists every profile, so
// up to twelve available jobs are tried; no job or Facility name is required.
// npx playwright test tests/PLFacilitypage.spec.js --project=chromium   (add --headed to watch)

test.use({ viewport: MAIN_SITE_VIEWPORT });

test('select an available job, open Facility, and scroll the Facility page', async ({ context, page, headless }) => {
  test.setTimeout(8 * 60 * 1000);
  const log = startMainSiteRun('Main Site Facility Page', { context, headless, target: RESULTS_URL });

  await openResultsPage(page, log);
  await openJobProfile(context, page, log, 'Facility');

  log.finish('Opened and scrolled the Facility page of an available job.');
});
