import { test } from '@playwright/test';
import {
  MAIN_SITE_VIEWPORT, RESULTS_URL, click, logResults, openResultsPage, scrollPage, startMainSiteRun, submitResults,
} from './helpers/main-site.js';

// Public site, no inputs: paginates the job search results (page 2, Last page,
// 50 per page) and scrolls each page. Each click must load a new results document.
// npx playwright test tests/PLpagination.spec.js --project=chromium   (add --headed to watch)

test.use({ viewport: MAIN_SITE_VIEWPORT });

test('paginate results: page 2, Last page, and 50 per page', async ({ context, page, headless }) => {
  test.setTimeout(5 * 60 * 1000);
  const log = startMainSiteRun('Main Site Pagination', { context, headless, target: RESULTS_URL });

  await openResultsPage(page, log);

  await log.step('Scroll the first results page', async () => {
    await scrollPage(page, log, 'first results page');
  });

  await log.step('Go to page 2', async () => {
    await submitResults(page, page.locator('#pagingTop').getByRole('link', { name: '2', exact: true }));
    log.info(`Now on: ${page.url()}`);
    await logResults(page, log);
  });

  await log.step('Go to the Last page', async () => {
    await submitResults(page, page.getByRole('link', { name: 'Last', exact: true }).nth(1));
    log.info(`Now on: ${page.url()}`);
  });

  await log.step('Show 50 results per page', async () => {
    await click(page.locator('#select2-true-container'));
    await submitResults(page, page.getByRole('treeitem', { name: '50', exact: true }));
    log.info(`Now on: ${page.url()}`);
    await logResults(page, log);
  });

  log.finish('Paginated the results (page 2, Last page, 50 per page) and scrolled each page.');
});
