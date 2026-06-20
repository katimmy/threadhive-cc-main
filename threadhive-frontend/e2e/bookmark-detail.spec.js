import { test, expect } from '@playwright/test';
import { registerAndLogin, createThread, authedPage } from './helpers.js';

// Bookmarking from the thread detail page (ThreadCard).
test('save a thread from the detail page', async ({ page, request }) => {
  const { token, user } = await registerAndLogin(request);
  const { threadId, title } = await createThread(request, token);

  await authedPage(page, token, user, `/thread/${threadId}`);

  await expect(page.getByRole('heading', { name: title })).toBeVisible();

  const saveBtn = page.getByRole('button', { name: 'Save thread' });
  await expect(saveBtn).toBeVisible();
  await saveBtn.click();

  const savedBtn = page.getByRole('button', { name: 'Unsave thread' });
  await expect(savedBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(savedBtn.locator('.bi-bookmark-fill')).toBeVisible();
});
