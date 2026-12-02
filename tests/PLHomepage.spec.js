import { test, expect } from '@playwright/test';
import { HOME_URL, MAIN_SITE_VIEWPORT, click, openHomePage, pause, scrollPage, startMainSiteRun } from './helpers/main-site.js';

// Public site, no inputs: views the home page, scrolls it, then opens the
// Profession, Specialty and Location controls.
// npx playwright test tests/PLHomepage.spec.js --project=chromium   (add --headed to watch)

test.use({ viewport: MAIN_SITE_VIEWPORT });

test('view homepage and click Profession, Specialty, and Location', async ({ context, page, headless }) => {
  test.setTimeout(3 * 60 * 1000);
  const log = startMainSiteRun('Main Site Home Page', { context, headless, target: HOME_URL });

  await openHomePage(page, log);

  await log.step('Scroll the home page', async () => {
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await scrollPage(page, log, 'home page');
  });

  await log.step('Open the Profession dropdown', async () => {
    await click(page.getByTestId('professions-dropdown'));
    await pause(page);
    await page.keyboard.press('Escape');
  });

  await log.step('Open the Specialty dropdown', async () => {
    await click(page.getByTestId('specialties-dropdown'));
    await pause(page);
    await page.keyboard.press('Escape');
  });

  await log.step('Focus the Location field', async () => {
    const location = page.getByRole('combobox', { name: 'Location' });
    await click(location);
    await expect(location).toBeFocused();
    await pause(page);
    await page.keyboard.press('Escape');
  });

  log.finish('Checked: home page scroll and the Profession, Specialty and Location controls.');
});
