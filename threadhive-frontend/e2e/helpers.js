// Self-contained E2E seeding + auth helpers so specs don't depend on existing
// dev data. They drive the real backend API at :5050.

const API = 'http://localhost:5050/api';

let counter = 0;
// Include a random suffix so IDs stay unique across parallel worker processes
// (each worker has its own counter and can share a Date.now() value).
const unique = (prefix) =>
  `${prefix}${Date.now()}${counter++}${Math.floor(Math.random() * 1e6)}`;

export async function registerAndLogin(request) {
  const email = `${unique('e2e')}@example.com`;
  const password = 'pass1234';
  const name = 'E2E User';

  const reg = await request.post(`${API}/auth/register`, {
    data: { name, email, password },
  });
  if (!reg.ok()) {
    throw new Error(`register failed: ${reg.status()} ${await reg.text()}`);
  }

  const res = await request.post(`${API}/auth/login`, {
    data: { email, password },
  });
  if (!res.ok()) {
    throw new Error(`login failed: ${res.status()} ${await res.text()}`);
  }
  const body = await res.json();
  return { token: body.data.token, user: body.data.user };
}

export async function createThread(request, token) {
  const headers = { Authorization: `Bearer ${token}` };

  const subRes = await request.post(`${API}/subreddits`, {
    headers,
    data: { name: unique('sub'), description: 'e2e subreddit' },
  });
  if (!subRes.ok()) {
    throw new Error(`create subreddit failed: ${subRes.status()} ${await subRes.text()}`);
  }
  const subreddit = (await subRes.json()).data;

  const title = unique('E2E Thread ');
  const threadRes = await request.post(`${API}/threads`, {
    headers,
    data: { title, content: 'e2e thread content', subreddit: subreddit._id },
  });
  if (!threadRes.ok()) {
    throw new Error(`create thread failed: ${threadRes.status()} ${await threadRes.text()}`);
  }
  const thread = (await threadRes.json()).data;
  return { threadId: thread._id, title };
}

// Seed localStorage with token + user before the SPA boots, then navigate.
export async function authedPage(page, token, user, path = '/home') {
  await page.addInitScript(
    ([t, u]) => {
      window.localStorage.setItem('token', t);
      window.localStorage.setItem('user', JSON.stringify(u));
    },
    [token, user],
  );
  await page.goto(path);
}
