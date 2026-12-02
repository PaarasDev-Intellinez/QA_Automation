import { test, expect } from '@playwright/test';
import {
  CONTROL_MS, MAIN_SITE_VIEWPORT, RESULTS_URL, click, openResultsPage, pageWithControl, pause, scrollPage,
  startMainSiteRun,
} from './helpers/main-site.js';

// Public site, no inputs: checks Create Account and Sign In navigation with
// EMPTY fields only. Nothing is typed, so no account is created and no sign-in
// is attempted; the empty submits must show validation.
// npx playwright test tests/PLsigninsignupview.spec.js --project=chromium   (add --headed to watch)

test.use({ viewport: MAIN_SITE_VIEWPORT });

/** Clicks each named textbox and checks it is still empty. */
async function focusEmptyFields(page, names, log) {
  for (const name of names) {
    const input = page.getByRole('textbox', { name, exact: true });
    await click(input);
    await expect(input).toBeEmpty();
    log.info(`${name}: focused, left empty`);
    await pause(page);
  }
}

/** Waits for invalid fields or a validation alert after an empty submit. */
async function expectValidation(page, message) {
  await expect.poll(async () =>
    await page.locator('input:invalid, [aria-invalid="true"], [role="alert"]').filter({ visible: true }).count(),
  { timeout: CONTROL_MS, message }).toBeGreaterThan(0);
}

test('Create Account and Sign In empty-field navigation', async ({ context, page, headless }) => {
  test.setTimeout(5 * 60 * 1000);
  const log = startMainSiteRun('Main Site Sign In and Create Account View', { context, headless, target: RESULTS_URL });

  await openResultsPage(page, log);

  await log.step('Scroll the job search results', async () => {
    await scrollPage(page, log, 'results page');
  });

  const signIn = await log.step('Open Sign In', async () => {
    await click(page.getByRole('link', { name: 'SIGN IN', exact: true }));
    const auth = await pageWithControl(context, 'link', 'Create an Account');
    log.info(`Sign-in screen: ${auth.url()}`);
    await scrollPage(auth, log, 'sign-in screen');
    return auth;
  });

  const signUp = await log.step('Open Create an Account', async () => {
    await click(signIn.getByRole('link', { name: 'Create an Account', exact: true }));
    const auth = await pageWithControl(context, 'textbox', 'Email address');
    log.info(`Create Account screen: ${auth.url()}`);
    await scrollPage(auth, log, 'Create Account screen');
    return auth;
  });

  await log.step('Create Account: Continue with empty fields shows validation', async () => {
    await focusEmptyFields(signUp, ['Email address', 'Phone number', 'Password'], log);
    await click(signUp.getByRole('button', { name: 'Continue', exact: true }));
    await expect(signUp.getByRole('textbox', { name: 'Email address', exact: true })).toBeVisible();
    await expectValidation(signUp, 'Empty Create Account must show invalid fields or a validation alert');
    log.info('Validation shown; no account created');
    await pause(signUp);
  });

  const login = await log.step('Go to Log in', async () => {
    await click(signUp.getByRole('link', { name: 'Log in', exact: true }));
    const auth = await pageWithControl(context, 'textbox', 'Username or Email address');
    log.info(`Log in screen: ${auth.url()}`);
    await scrollPage(auth, log, 'Log in screen');
    return auth;
  });

  await log.step('Sign In with empty fields shows validation', async () => {
    await focusEmptyFields(login, ['Username or Email address', 'Password'], log);
    await click(login.getByRole('button', { name: 'SIGN IN', exact: true }));
    await expect(login.getByRole('textbox', { name: 'Username or Email address', exact: true })).toBeVisible();
    await expectValidation(login, 'Empty Sign In must show invalid fields or a validation alert');
    log.info('Validation shown; no sign-in attempted');
    await pause(login);
  });

  await log.step('Click Back to PracticeLink.com', async () => {
    const back = await pageWithControl(context, 'link', '← Back to PracticeLink.com');
    const existingPages = new Set(context.pages());
    await click(back.getByRole('link', { name: '← Back to PracticeLink.com', exact: true }));
    // Check the returned screen rather than assuming a URL/domain change.
    let returned;
    await expect.poll(async () => {
      for (const candidate of [...context.pages()].reverse()) {
        if (candidate.isClosed()) continue;
        if (!back.isClosed() && candidate !== back && existingPages.has(candidate)) continue;
        if (await candidate.getByRole('button', { name: 'search jobs', exact: true }).isVisible() ||
            await candidate.getByRole('link', { name: 'SIGN IN', exact: true }).isVisible()) {
          returned = candidate;
          return true;
        }
      }
      return false;
    }, { timeout: CONTROL_MS, message: 'Expected the PracticeLink home or results screen' }).toBe(true);
    if (!returned) throw new Error('The expected PracticeLink screen did not appear.');
    await returned.bringToFront();
    log.info(`Returned to: ${returned.url()}`);
    await scrollPage(returned, log, 'PracticeLink page');
  });

  log.finish('Checked: Sign In and Create Account navigation with empty-field validation (nothing submitted).');
});
