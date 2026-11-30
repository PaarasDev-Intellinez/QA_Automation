// practicelink-recruitment-type.spec.js
// Opens the PracticeLink job search results page and clicks the
// "Filter by Recruitment Type" options: Employer Direct, Search Firm, Both.
// - 3-4 second gap before each click so you can watch what happens
// - Count-proof: matches buttons by name with ANY count, e.g. "Employer Direct (28006)"
//   works even when the daily job counts change
// - Runs in a maximized Chromium window
//
// Run:  npx playwright test practicelink-recruitment-type.spec.js --project=chromium --headed

const { test, expect } = require('@playwright/test');

// Gap between clicks: 3.5 seconds (within your 3-4 second range)
const CLICK_GAP_MS = 3500;

// Wait, printing what we are waiting for
async function gap(page, label) {
  console.log(`Waiting ${CLICK_GAP_MS / 1000}s before: ${label}`);
  await page.waitForTimeout(CLICK_GAP_MS);
}

// Match a filter button by its label with ANY count, e.g. "Employer Direct (28006)"
// or "Employer Direct (31,500)" - the number can change daily and the test still passes.
function filterButton(page, label) {
  const anyCount = new RegExp(`^${label}\\s*\\(\\d[\\d,]*\\)$`);
  return page.getByRole('button', { name: anyCount });
}

test.describe.configure({ mode: 'serial' });

test('filter jobs by recruitment type (Employer Direct, Search Firm, Both)', async ({ playwright }) => {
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

    // 2) Click the "Filter by Recruitment Type:" section
    const filterHeading = page
      .getByRole('paragraph')
      .filter({ hasText: 'Filter by Recruitment Type:' });
    await filterHeading.waitFor({ state: 'visible', timeout: 15000 });
    await gap(page, 'clicking "Filter by Recruitment Type:"');
    await filterHeading.click();
    console.log('Clicked "Filter by Recruitment Type:".');

    // 3) Click "Employer Direct (...)" - any count
    const employerDirect = filterButton(page, 'Employer Direct');
    await employerDirect.waitFor({ state: 'visible', timeout: 15000 });
    await gap(page, 'clicking "Employer Direct"');
    await employerDirect.click();
    console.log('Clicked "Employer Direct".');

    // 4) Click "Search Firm (...)" - any count
    const searchFirm = filterButton(page, 'Search Firm');
    await searchFirm.waitFor({ state: 'visible', timeout: 15000 });
    await gap(page, 'clicking "Search Firm"');
    await searchFirm.click();
    console.log('Clicked "Search Firm".');

    // 5) Click "Both (...)" - any count
    const both = filterButton(page, 'Both');
    await both.waitFor({ state: 'visible', timeout: 15000 });
    await gap(page, 'clicking "Both"');
    await both.click();
    console.log('Clicked "Both".');

    // 6) Short final pause so you can see the filtered results
    await page.waitForTimeout(3000);
    console.log('All recruitment type filters clicked. Test finished.');
  } finally {
    await context.close();
    await browser.close();
  }
});