import { test } from '@playwright/test';
import { MAIN_SITE_VIEWPORT, RESULTS_URL, openJobProfile, openResultsPage, startMainSiteRun } from './helpers/main-site.js';

// Public site, no inputs: opens an available job that links a Employer profile,
// opens that Employer page and scrolls it. Not every job lists every profile, so
// up to twelve available jobs are tried; no job or Employer name is required.
// npx playwright test tests/PLemployerprofilepage.spec.js --project=chromium   (add --headed to watch)

test.use({ viewport: MAIN_SITE_VIEWPORT });

test('select an available job, open Employer profile, and scroll the Employer profile', async ({ context, page, headless }) => {
  test.setTimeout(8 * 60 * 1000);
  const log = startMainSiteRun('Main Site Employer Profile Page', { context, headless, target: RESULTS_URL });

  await openResultsPage(page, log);
  await openJobProfile(context, page, log, 'Employer');

  log.finish('Opened and scrolled the Employer page of an available job.');
});
