import { test, expect } from '@playwright/test';
import { registerAndLogin, createThread, authedPage } from './helpers.js';

// AC-11, AC-12, AC-15: save/unsave from the feed and persistence across reload.
test('save and unsave a thread from the feed', async ({ page, request }) => {
  const { token, user } = await registerAndLogin(request);
  const { title } = await createThread(request, token);

  await authedPage(page, token, user, '/home');

  // Locate the feed card by its title, then its bookmark button.
  const card = page.locator('.thread-card', { hasText: title });
  await expect(card).toBeVisible();

  const saveBtn = card.getByRole('button', { name: 'Save thread' });
  await expect(saveBtn).toBeVisible();
  await saveBtn.click();

  // Now filled / saved (AC-11).
  const savedBtn = card.getByRole('button', { name: 'Unsave thread' });
  await expect(savedBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(savedBtn.locator('.bi-bookmark-fill')).toBeVisible();

  // Persisted on reload (AC-15, hydration from a cold load via Home's fetch).
  await page.reload();
  const cardAfter = page.locator('.thread-card', { hasText: title });
  await expect(
    cardAfter.getByRole('button', { name: 'Unsave thread' }),
  ).toHaveAttribute('aria-pressed', 'true');

  // Unsave returns it to empty (AC-12).
  await cardAfter.getByRole('button', { name: 'Unsave thread' }).click();
  await expect(
    cardAfter.getByRole('button', { name: 'Save thread' }),
  ).toHaveAttribute('aria-pressed', 'false');
});
