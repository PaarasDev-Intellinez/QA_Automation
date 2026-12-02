import { test } from '@playwright/test';
import {
  HOME_URL, MAIN_SITE_VIEWPORT, click, countLabel, findJobs, firstVisible, logResults, openHomePage, scrollPage,
  searchJobsFromHome, searchLocation, startMainSiteRun,
} from './helpers/main-site.js';

// Public site, no inputs: Search Jobs from the home page, scroll the results,
// then Find Jobs by Zip code (998), City (New York) and Profession + Specialty.
// Job counts change daily, so no exact numbers are checked.
// npx playwright test tests/PLFindjobswithfilter.spec.js --project=chromium   (add --headed to watch)

// Recorded specialty; any other listed specialty is used when it is not offered.
const PREFERRED_SPECIALTY = 'Addiction Psychiatry';

test.use({ viewport: MAIN_SITE_VIEWPORT });

test('Search Jobs, scroll, then Find Jobs by Zip, City, Profession + Specialty', async ({ context, page, headless }) => {
  test.setTimeout(6 * 60 * 1000);
  const log = startMainSiteRun('Main Site Find Jobs with Filters', { context, headless, target: HOME_URL });

  await openHomePage(page, log);
  const results = await searchJobsFromHome(context, page, log);

  await log.step('Scroll the job search results', async () => {
    await scrollPage(results, log, 'results page');
  });

  for (const text of ['998', 'New York']) {
    await log.step(`Location ${text}: choose a suggestion and Find Jobs`, async () => {
      await searchLocation(results, text, log);
    });
  }

  await log.step('Profession + Specialty: Find Jobs', async () => {
    // Clear the location so the search is by profession and specialty only.
    await results.getByRole('textbox', { name: 'City and State, or Postal Code' }).fill('');

    await click(results.locator('.select2-selection__arrow').first());
    await click(results.getByRole('treeitem', { name: countLabel('Physician') }).first());
    log.info('Profession: Physician');

    await click(results.locator('.form-group-jsr.specialty .select2-selection__arrow'));
    const preferred = results.getByRole('treeitem', { name: countLabel(PREFERRED_SPECIALTY) }).first();
    const specialty = await preferred.isVisible()
      ? preferred
      : await firstVisible(results.getByRole('treeitem').filter({ hasText: /\S/ }).filter({ hasNotText: /^All Special/i }));
    log.info(`Specialty: ${(await specialty.innerText()).replace(/\s*\(\d[\d,]*\)\s*$/, '').trim()}`);
    await click(specialty);

    await findJobs(results);
    await logResults(results, log);
  });

  log.finish('Checked: Search Jobs, results scroll, and Find Jobs by Zip code, City and Profession + Specialty.');
});
