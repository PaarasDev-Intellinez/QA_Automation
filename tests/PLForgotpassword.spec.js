import { test, expect } from '@playwright/test';
import {
  CONTROL_MS, MAIN_SITE_VIEWPORT, RESULTS_URL, click, openResultsPage, pageWithControl, pause, startMainSiteRun,
} from './helpers/main-site.js';

// Public site, no inputs: opens Sign In, then Forgot Password, then Back to
// PracticeLink. Nothing is typed and no reset email is requested.
// npx playwright test tests/PLForgotpassword.spec.js --project=chromium   (add --headed to watch)

test.use({ viewport: MAIN_SITE_VIEWPORT });

test('Sign in, Forgot Password, and Back to PracticeLink', async ({ context, page, headless }) => {
  test.setTimeout(4 * 60 * 1000);
  const log = startMainSiteRun('Main Site Forgot Password', { context, headless, target: RESULTS_URL });

  await openResultsPage(page, log);

  const signIn = await log.step('Open Sign In', async () => {
    await click(page.getByRole('link', { name: 'SIGN IN', exact: true }));
    const auth = await pageWithControl(context, 'link', 'Forgot Password?');
    log.info(`Sign-in screen: ${auth.url()}`);
    await pause(auth);
    return auth;
  });

  const forgot = await log.step('Open Forgot Password', async () => {
    await click(signIn.getByRole('link', { name: 'Forgot Password?', exact: true }));
    const auth = await pageWithControl(context, 'button', 'Back to PracticeLink');
    log.info(`Forgot Password screen: ${auth.url()}`);
    await pause(auth);
    return auth;
  });

  await log.step('Click Back to PracticeLink', async () => {
    const existingPages = new Set(context.pages());
    await click(forgot.getByRole('button', { name: 'Back to PracticeLink', exact: true }));
    // Verify the returned screen, not a guessed domain or URL change: the button may
    // return to sign-in on the same address or to the PracticeLink site.
    let returned;
    await expect.poll(async () => {
      for (const candidate of [...context.pages()].reverse()) {
        if (candidate.isClosed()) continue;
        // Do not mistake an untouched background tab for a successful return.
        if (!forgot.isClosed() && candidate !== forgot && existingPages.has(candidate)) continue;
        if (await candidate.getByRole('link', { name: 'Forgot Password?', exact: true }).isVisible() ||
            await candidate.getByRole('link', { name: 'SIGN IN', exact: true }).isVisible()) {
          returned = candidate;
          return true;
        }
      }
      return false;
    }, { timeout: CONTROL_MS, message: 'Expected the sign-in screen or PracticeLink site after Back to PracticeLink' }).toBe(true);
    if (!returned) throw new Error('The expected return screen did not appear.');
    await returned.bringToFront();
    log.info(`Returned to: ${returned.url()}`);
    await pause(returned);
  });

  log.finish('Checked: Sign In, Forgot Password and Back to PracticeLink navigation (nothing submitted).');
});
