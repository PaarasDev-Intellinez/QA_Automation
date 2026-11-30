import { test, expect } from '@playwright/test';

// Launch a separate Chromium window so project device presets cannot
// inject deviceScaleFactor into a context with viewport: null.
test('view homepage and click Profession, Specialty, and Location', async ({ playwright }) => {
  test.setTimeout(120_000);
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
  await page.goto('https://www.practicelink.com/', {
    waitUntil: 'domcontentloaded',
    timeout: 60_000,
  });

  const profession = page.getByTestId('professions-dropdown');
  const specialty = page.getByTestId('specialties-dropdown');
  const location = page.getByRole('combobox', { name: 'Location' });

  await expect(profession).toBeVisible();
  await expect(specialty).toBeVisible();
  await expect(location).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));

  // Scroll down, pause briefly at the bottom, and return to the top in 15 seconds.
  // Recalculate the page height as images and other content load.
  await page.evaluate(async (duration) => {
    await new Promise((resolve) => {
      const start = performance.now();
      const frame = (now) => {
        const progress = Math.min((now - start) / duration, 1);
        const distance = Math.max(
          document.documentElement.scrollHeight,
          document.body.scrollHeight,
        ) - window.innerHeight;
        let position;
        if (progress < 0.45) position = progress / 0.45;
        else if (progress < 0.55) position = 1;
        else position = (1 - progress) / 0.45;

        window.scrollTo({ top: Math.max(0, distance) * position, behavior: 'instant' });
        if (progress < 1) requestAnimationFrame(frame);
        else resolve(undefined);
      };
      requestAnimationFrame(frame);
    });
  }, 15_000);

  // The pauses below let you view each dropdown; they are outside the 15-second scroll.
  await profession.scrollIntoViewIfNeeded();
  await profession.click();
  await page.waitForTimeout(1_500);
  await page.keyboard.press('Escape');

  await specialty.scrollIntoViewIfNeeded();
  await specialty.click();
  await page.waitForTimeout(1_500);
  await page.keyboard.press('Escape');

  await location.scrollIntoViewIfNeeded();
  await location.click();
  await expect(location).toBeFocused();
  await page.waitForTimeout(3_000);
  } finally {
    await browser.close();
  }
});