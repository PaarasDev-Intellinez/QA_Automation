import { test, expect } from '@playwright/test';
import {
  HOME_URL, MAIN_SITE_VIEWPORT, click, firstVisible, linkText, openHomePage, openLink, pause, scrollPage, startMainSiteRun,
} from './helpers/main-site.js';

// Public site, no inputs: opens any visible Featured Employer from the home page
// and scrolls its profile. No employer name is required.
// npx playwright test tests/PLFeaturedemployers.spec.js --project=chromium   (add --headed to watch)

test.use({ viewport: MAIN_SITE_VIEWPORT });

test('Open any visible Featured Employer', async ({ context, page, headless }) => {
  test.setTimeout(3 * 60 * 1000);
  const log = startMainSiteRun('Main Site Featured Employers', { context, headless, target: HOME_URL });

  await openHomePage(page, log);

  const employer = await log.step('Find a visible Featured Employer', async () => {
    const heading = page.getByRole('heading', { name: 'Featured Employers', exact: true });
    await click(heading);
    // Scope to this section, excluding the separate New Employers list. The logos
    // load lazily, so wait for the first one before choosing any visible employer.
    const employers = heading.locator('..').locator('a[href*="/employerprofile/"]:has(img)');
    await expect(employers.first()).toBeVisible();
    const link = await firstVisible(employers);
    log.info(`Selected: ${await linkText(link)}`);
    await pause(page);
    return link;
  });

  const opened = await log.step('Open the employer profile', async () => {
    const result = await openLink(context, page, employer);
    await expect(result.owner).toHaveURL(/\/employerprofile\//i);
    log.info(`Employer profile opened: ${result.owner.url()}`);
    return result;
  });

  await log.step('Scroll the employer profile', async () => {
    await scrollPage(opened.target, log, 'employer profile');
    await pause(opened.owner);
  });

  log.finish('Opened and scrolled a Featured Employer profile from the home page.');
});
