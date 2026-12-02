import { test, expect } from '@playwright/test';
import {
  MAIN_SITE_VIEWPORT, RESULTS_URL, countLabel, logResults, openResultsPage, startMainSiteRun, submitResults,
} from './helpers/main-site.js';

// Public site, no inputs: clicks each "Filter by Recruitment Type" option
// (Employer Direct, Search Firm, Both). Options match with any job count,
// e.g. "Employer Direct (28,006)", because the totals change daily.
// npx playwright test tests/PLFilterbyrecruitmenttype.spec.js --project=chromium   (add --headed to watch)

const RECRUITMENT_TYPES = ['Employer Direct', 'Search Firm', 'Both'];

test.use({ viewport: MAIN_SITE_VIEWPORT });

test('filter jobs by recruitment type (Employer Direct, Search Firm, Both)', async ({ context, page, headless }) => {
  test.setTimeout(5 * 60 * 1000);
  const log = startMainSiteRun('Main Site Filter: Recruitment Type', { context, headless, target: RESULTS_URL });

  await openResultsPage(page, log);

  await log.step('Find the "Filter by Recruitment Type" options', async () => {
    const section = page.getByRole('paragraph').filter({ hasText: 'Filter by Recruitment Type:' });
    await expect(section).toBeVisible();
    await section.scrollIntoViewIfNeeded();
    for (const name of RECRUITMENT_TYPES) {
      await expect(page.getByRole('button', { name: countLabel(name) })).toBeVisible();
    }
    log.info(`Found options: ${RECRUITMENT_TYPES.join(', ')}`);
  });

  for (const name of RECRUITMENT_TYPES) {
    await log.step(`Recruitment type: ${name}`, async () => {
      await submitResults(page, page.getByRole('button', { name: countLabel(name) }));
      await logResults(page, log);
    });
  }

  log.finish(`Filtered the job search results by each recruitment type: ${RECRUITMENT_TYPES.join(', ')}.`);
});
