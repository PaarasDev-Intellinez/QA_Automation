// practicelink-practice-type.spec.js
// Opens the PracticeLink job search results page and filters by Practice Type:
// opens the Practice Type filter, checks two practice types, then applies the filters.
// - 3.5 second gap before each action so you can watch what happens
// - Runs in a maximized Chromium window
//
// Run:  npx playwright test practicelink-practice-type.spec.js --project=chromium --headed

const { test, expect } = require('@playwright/test');

// Gap between actions so you can follow along
const GAP_MS = 3500;

async function gap(page, label) {
  console.log(`Waiting ${GAP_MS / 1000}s before: ${label}`);
  await page.waitForTimeout(GAP_MS);
}

test('filter jobs by Practice Type and apply filters', async ({ playwright }) => {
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

    // 2) Open the Practice Type filter
    const practiceTypeButton = page.getByRole('button', { name: 'Practice Type' });
    await practiceTypeButton.waitFor({ state: 'visible', timeout: 15000 });
    await gap(page, 'clicking "Practice Type"');
    await practiceTypeButton.click();
    console.log('Clicked "Practice Type".');

    // 3) Check the first practice type checkbox
    const type1 = page.locator('#chk_54415_PracticeTypes');
    await type1.waitFor({ state: 'attached', timeout: 15000 });
    await gap(page, 'checking the first practice type');
    await type1.check();
    console.log('Checked practice type checkbox #chk_54415_PracticeTypes.');

    // 4) Check the second practice type checkbox
    const type2 = page.locator('#chk_53728_PracticeTypes');
    await gap(page, 'checking the second practice type');
    await type2.check();
    console.log('Checked practice type checkbox #chk_53728_PracticeTypes.');

    // 5) Apply the filters
    const applyFilters = page.getByRole('button', { name: 'Apply Filters' });
    await gap(page, 'clicking "Apply Filters"');
    await applyFilters.click();
    console.log('Clicked "Apply Filters".');

    // 6) Short final pause so you can see the filtered results
    await page.waitForTimeout(3000);
    console.log('Practice Type filter flow finished.');
  } finally {
    await context.close();
    await browser.close();
  }
});