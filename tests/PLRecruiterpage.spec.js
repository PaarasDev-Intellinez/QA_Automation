import { test } from '@playwright/test';
import { MAIN_SITE_VIEWPORT, RESULTS_URL, openJobProfile, openResultsPage, startMainSiteRun } from './helpers/main-site.js';

// Public site, no inputs: opens an available job that links a Recruiter profile,
// opens that Recruiter page and scrolls it. Not every job lists every profile, so
// up to twelve available jobs are tried; no job or Recruiter name is required.
// npx playwright test tests/PLRecruiterpage.spec.js --project=chromium   (add --headed to watch)

test.use({ viewport: MAIN_SITE_VIEWPORT });

test('select an available job, open Recruiter profile, and scroll the Recruiter profile', async ({ context, page, headless }) => {
  test.setTimeout(8 * 60 * 1000);
  const log = startMainSiteRun('Main Site Recruiter Profile Page', { context, headless, target: RESULTS_URL });

  await openResultsPage(page, log);
  await openJobProfile(context, page, log, 'Recruiter');

  log.finish('Opened and scrolled the Recruiter page of an available job.');
});
