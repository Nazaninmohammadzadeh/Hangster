import { expect, test, type Page, type Route } from '@playwright/test';

const CONFIRM = '**/api/auth/password-reset/confirm/';
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'content-type, accept',
};

/** Mocks the confirm endpoint (incl. the CORS preflight) and records request bodies. */
async function mockConfirm(page: Page, reply: { status: number; body?: unknown }) {
  const bodies: unknown[] = [];
  await page.route(CONFIRM, async (route: Route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS });
      return;
    }
    bodies.push(route.request().postDataJSON());
    await route.fulfill({
      status: reply.status,
      headers: { ...CORS, 'content-type': 'application/json' },
      body: reply.body === undefined ? '' : JSON.stringify(reply.body),
    });
  });
  return bodies;
}

async function fillPasswords(page: Page, password: string, confirm = password) {
  await page.getByLabel('New password', { exact: true }).fill(password);
  await page.getByLabel('Repeat new password').fill(confirm);
  await page.getByRole('button', { name: 'Save new password' }).click();
}

test('a link without uid/token is rejected up front', async ({ page }) => {
  await page.goto('/reset-password');

  // Next.js also renders an (empty) route announcer with role="alert"; match ours by text.
  await expect(page.getByRole('alert').filter({ hasText: 'invalid or has expired' })).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
});

test('validates the new password before calling the API', async ({ page }) => {
  const bodies = await mockConfirm(page, { status: 204 });
  await page.goto('/reset-password?uid=abc&token=def');

  await fillPasswords(page, 'short', 'different');

  await expect(page.getByText('Use at least 8 characters.')).toBeVisible();
  await expect(page.getByText("The passwords don't match.")).toBeVisible();
  expect(bodies).toHaveLength(0);
});

test('saves the new password', async ({ page }) => {
  const bodies = await mockConfirm(page, { status: 204 });
  await page.goto('/reset-password?uid=abc&token=def');

  await fillPasswords(page, 'a-brand-new-passphrase');

  await expect(page.getByRole('status')).toContainText('Your password has been changed.');
  expect(bodies).toEqual([{ uid: 'abc', token: 'def', new_password: 'a-brand-new-passphrase' }]);
});

test('an expired or used link shows how to get a new one', async ({ page }) => {
  await mockConfirm(page, {
    status: 400,
    body: {
      error: { code: 'invalid_token', message: 'This reset link is invalid or has expired.' },
    },
  });
  await page.goto('/reset-password?uid=abc&token=used');

  await fillPasswords(page, 'a-brand-new-passphrase');

  await expect(page.getByRole('alert').filter({ hasText: 'Forgot password?' })).toBeVisible();
});

test('server password rules are shown under the field', async ({ page }) => {
  await mockConfirm(page, {
    status: 400,
    body: {
      error: {
        code: 'validation_error',
        message: 'Invalid input.',
        fields: { new_password: [{ code: 'password_too_common', message: 'Too common.' }] },
      },
    },
  });
  await page.goto('/reset-password?uid=abc&token=def');

  await fillPasswords(page, 'password1234');

  await expect(page.getByText('This password is too common.')).toBeVisible();
});
