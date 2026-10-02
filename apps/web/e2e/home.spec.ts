import { expect, test } from '@playwright/test';

import { mockBackend } from './fixtures';

test.describe('landing page', () => {
  test('renders the brand, headline and SEO metadata', async ({ page }) => {
    await mockBackend(page, { health: 'ok', websocket: 'ok' });
    await page.goto('/');

    await expect(page).toHaveTitle('Hangster — quizzes & party games with friends');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'What do you want to play tonight?',
    );
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      'content',
      /quiz night, party games/i,
    );
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  });

  test('has no horizontal overflow', async ({ page }) => {
    await mockBackend(page, { health: 'ok', websocket: 'ok' });
    await page.goto('/');
    await expect(page.getByTestId('system-status-summary')).toHaveText(/All systems operational/);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

test.describe('system status diagnostics', () => {
  test('reports all systems operational when the backend is healthy', async ({ page }) => {
    await mockBackend(page, { health: 'ok', websocket: 'ok' });
    await page.goto('/');

    await expect(page.getByTestId('system-status-summary')).toHaveText(/All systems operational/);
    for (const row of ['api', 'database', 'redis', 'channelLayer', 'websocket']) {
      await expect(page.getByTestId(`status-row-${row}`)).toContainText('OK');
    }
    await expect(page.getByTestId('status-row-clockOffset')).toContainText(/ms/);
    await expect(page.getByTestId('status-backend-url')).toHaveText('http://localhost:8000');
  });

  test('points at the failing dependency when the backend is degraded', async ({ page }) => {
    await mockBackend(page, { health: 'degraded', websocket: 'ok' });
    await page.goto('/');

    await expect(page.getByTestId('system-status-summary')).toHaveText(/Some services are down/);
    await expect(page.getByTestId('status-row-redis')).toContainText('Error');
    await expect(page.getByTestId('status-row-redis')).toContainText('ConnectionError: refused');
    await expect(page.getByTestId('status-row-database')).toContainText('OK');
  });

  test('explains an unreachable backend and recovers on retry', async ({ page }) => {
    const backend = await mockBackend(page, { health: 'down', websocket: 'down' });
    await page.goto('/');

    await expect(page.getByTestId('system-status-summary')).toHaveText(/Can't reach the backend/);
    await expect(page.getByText(/manage\.py runserver 0\.0\.0\.0:8000/)).toBeVisible();
    await expect(page.getByTestId('status-row-redis')).toContainText('Unknown');

    backend.health = 'ok';
    backend.websocket = 'ok';
    await page.getByRole('button', { name: 'Check again' }).click();

    await expect(page.getByTestId('system-status-summary')).toHaveText(/All systems operational/);
  });
});
