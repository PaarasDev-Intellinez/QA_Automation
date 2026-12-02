import { test, expect } from '@playwright/test';
import {
  HOME_URL, MAIN_SITE_VIEWPORT, click, openHomePage, pause, scrollPage, searchJobsFromHome, startMainSiteRun,
} from './helpers/main-site.js';

// Public site, no inputs: clicks Search Jobs on the home page, scrolls the job
// search results, then opens the Profession and Specialty filters and focuses
// the Location and Keyword fields.
// npx playwright test tests/PLJSRPageview.spec.js --project=chromium   (add --headed to watch)

test.use({ viewport: MAIN_SITE_VIEWPORT });

test('click Search Jobs, scroll results and click filters', async ({ context, page, headless }) => {
  test.setTimeout(4 * 60 * 1000);
  const log = startMainSiteRun('Main Site Job Search Results View', { context, headless, target: HOME_URL });

  await openHomePage(page, log);
  const results = await searchJobsFromHome(context, page, log);

  await log.step('Scroll the job search results', async () => {
    await expect(results.locator('.select2-selection__arrow').first()).toBeVisible();
    await scrollPage(results, log, 'results page');
  });

  const openDropdown = results.locator('.select2-container--open .select2-dropdown');

  await log.step('Open the Profession filter', async () => {
    await click(results.locator('.select2-selection__arrow').first());
    await expect(openDropdown).toBeVisible();
    await pause(results);
    await results.keyboard.press('Escape');
    await expect(openDropdown).toHaveCount(0);
  });

  await log.step('Open the Specialty filter', async () => {
    await click(results.locator('.form-group-jsr.specialty .select2-selection__arrow'));
    await expect(openDropdown).toBeVisible();
    await pause(results);
    await results.keyboard.press('Escape');
    await expect(openDropdown).toHaveCount(0);
  });

  await log.step('Focus the Location field', async () => {
    const location = results.getByRole('textbox', { name: 'City and State, or Postal Code' });
    await click(location);
    await expect(location).toBeFocused();
    await pause(results);
  });

  await log.step('Focus the Keyword field', async () => {
    const keyword = results.getByRole('textbox', { name: 'Keyword', exact: true });
    await click(keyword);
    await expect(keyword).toBeFocused();
    await pause(results);
  });

  log.finish('Checked: Search Jobs, results scroll, Profession and Specialty filters, Location and Keyword fields.');
});
