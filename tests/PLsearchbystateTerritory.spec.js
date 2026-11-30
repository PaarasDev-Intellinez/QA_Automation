// practicelink-state-filter.spec.js
// Opens the PracticeLink job search results page and filters by State/Territory:
// opens the State/Territory filter, checks two states, applies the filters,
// then clears the search.
// - 3.5 second gap before each action so you can watch what happens
// - Runs in a maximized Chromium window
//
// Run:  npx playwright test practicelink-state-filter.spec.js --project=chromium --headed

const { test, expect } = require('@playwright/test');

// Gap between actions so you can follow along
const GAP_MS = 3500;

async function gap(page, label) {
  console.log(`Waiting ${GAP_MS / 1000}s before: ${label}`);
  await page.waitForTimeout(GAP_MS);
}

test('filter jobs by State/Territory, apply, then clear search', async ({ playwright }) => {
  test.setTimeout(120000);

  // Separate browser so the window is truly maximized and we avoid the
  // "deviceScaleFactor not supported with null viewport" error from device presets.
  const browser = await playwright.chromium.launch({
    headless: false,
    args: ['--start-maximized'],
  });
  const context = await browser.newContext({
    viewport: null,
    deviceScaleFactor: undefined,
    isMobile: false,
  });
  const page = await context.newPage();

  try {
    // 1) Open the job search results page
    await page.goto('https://jobs.practicelink.com/jobboard/jobsearchresults?', {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    await expect(page).toHaveURL(/jobboard\/jobsearchresults/i);
    console.log('Opened the job search results page.');

    // 2) Open the State/Territory filter
    const stateButton = page.getByRole('button', { name: 'State/Territory' });
    await stateButton.waitFor({ state: 'visible', timeout: 15000 });
    await gap(page, 'clicking "State/Territory"');
    await stateButton.click();
    console.log('Clicked "State/Territory".');

    // 3) Check the first state checkbox
    const state1 = page.locator('#chk_251_States');
    await state1.waitFor({ state: 'attached', timeout: 15000 });
    await gap(page, 'checking the first state');
    await state1.check();
    console.log('Checked state checkbox #chk_251_States.');

    // 4) Check the second state checkbox
    const state2 = page.locator('#chk_252_States');
    await gap(page, 'checking the second state');
    await state2.check();
    console.log('Checked state checkbox #chk_252_States.');

    // 5) Apply the filters
    const applyFilters = page.getByRole('button', { name: 'Apply Filters' });
    await gap(page, 'clicking "Apply Filters"');
    await applyFilters.click();
    console.log('Clicked "Apply Filters".');

    // 6) Clear the search
    const clearSearch = page.getByRole('link', { name: 'Clear Search' });
    await clearSearch.waitFor({ state: 'visible', timeout: 15000 });
    await gap(page, 'clicking "Clear Search"');
    await clearSearch.click();
    console.log('Clicked "Clear Search".');

    // 7) Short final pause so you can see the cleared results
    await page.waitForTimeout(3000);
    console.log('State/Territory filter flow finished.');
  } finally {
    await context.close();
    await browser.close();
  }
});