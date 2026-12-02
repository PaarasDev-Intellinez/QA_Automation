import { test } from '@playwright/test';
import {
  MAIN_SITE_VIEWPORT, RESULTS_URL, click, openResultsPage, pause, ready, scrollPage, startMainSiteRun,
} from './helpers/main-site.js';

// Public site, no inputs: scrolls the job search results, then switches the
// results view (grid / list / grid) and scrolls after every view change.
// npx playwright test tests/PLGridviewlistview.spec.js --project=chromium   (add --headed to watch)

// Positional view-toggle images from the recording; a site layout change can break them.
const VIEW_TOGGLES = [5, 4, 5];

test.use({ viewport: MAIN_SITE_VIEWPORT });

test('click each view, then scroll results top to bottom and back up', async ({ context, page, headless }) => {
  test.setTimeout(5 * 60 * 1000);
  const log = startMainSiteRun('Main Site Grid and List View', { context, headless, target: RESULTS_URL });

  await openResultsPage(page, log);

  await log.step('Scroll the job search results', async () => {
    await scrollPage(page, log, 'results page');
  });

  for (const [index, image] of VIEW_TOGGLES.entries()) {
    await log.step(`Switch the results view (${index + 1} of ${VIEW_TOGGLES.length}) and scroll`, async () => {
      log.info(`Clicking view toggle image ${image + 1}`);
      await click(page.getByRole('img').nth(image));
      await pause(page);
      await ready(page);
      await scrollPage(page, log, 'results page');
    });
  }

  log.finish('Switched the results view three times (grid / list / grid) and scrolled after each change.');
});
