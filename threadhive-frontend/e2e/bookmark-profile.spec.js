import { test, expect } from '@playwright/test';
import { registerAndLogin, createThread, authedPage } from './helpers.js';

const API = 'http://localhost:5050/api';

// AC-13: a saved thread appears in the Profile "Saved Threads" section, and
// unsaving it there removes it.
test('saved thread shows on profile and can be unsaved there', async ({ page, request }) => {
  const { token, user } = await registerAndLogin(request);
  const { threadId, title } = await createThread(request, token);

  // Seed the save via the API, then load the profile.
  const saved = await request.post(`${API}/bookmarks`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { threadId },
  });
  expect(saved.ok()).toBeTruthy();

  await authedPage(page, token, user, '/profile');

  const section = page.locator('.profile-card', { hasText: 'Saved Threads' });
  await expect(section).toBeVisible();

  const card = section.locator('.thread-card', { hasText: title });
  await expect(card).toBeVisible();

  // Unsave from the profile card → it disappears from the list.
  await card.getByRole('button', { name: 'Unsave thread' }).click();
  await expect(
    section.locator('.thread-card', { hasText: title }),
  ).toHaveCount(0);
});

// AC-14: a fresh user with no saves sees the empty state.
test('empty state when the user has no saved threads', async ({ page, request }) => {
  const { token, user } = await registerAndLogin(request);

  await authedPage(page, token, user, '/profile');

  const section = page.locator('.profile-card', { hasText: 'Saved Threads' });
  await expect(section.getByText('No saved threads yet')).toBeVisible();
});
