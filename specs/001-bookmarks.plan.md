# Implementation Plan — Spec 001: Bookmarks (Saved Threads)

Plan for `specs/001-bookmarks.md`. Work is sequenced **bottom-up**: model →
service → controller → route → backend tests → Redux slice → frontend service →
component → wire-up → frontend tests, with **Playwright E2E verification woven
through the frontend phase** (each UI piece is verified by me before hand-off,
not at the very end).

All new code mirrors existing patterns: the backend layered flow
(`routes → controller → service → model`), the `{ success, message, data }`
envelope, `createAppError` + Express-5 auto-forwarding (no try/catch in
controllers), and on the frontend the `axiosInstance` + `getAuthHeaders()`
service style and `createAsyncThunk` + `handleApiError` slices.

## Decisions folded in from review

- **Integration tests are cut** (both backend `tests/integration/bookmark.test.js`
  and the frontend `bookmarkFlow.test.jsx`). Coverage is unit tests + Playwright
  E2E. Trade-off, noted so it's a conscious choice: the API-only acceptance
  criteria — AC-3 (400), AC-4/AC-6 (404), AC-8 (cross-user isolation), AC-9 (401),
  AC-10 (orphan exclusion) — are now asserted only by **service/controller unit
  tests** (mocked), not at the HTTP layer. Playwright covers the happy-path UI
  flows end-to-end. If we later want HTTP-level belt-and-suspenders, re-add a
  small integration file.
- **E2E runs against the real backend + real dev MongoDB** (whatever
  `threadhive-backend/.env` `MONGODB_URI` points at). Dev data is disposable;
  `cd threadhive-backend && npm run populate` resets it. Playwright starts both
  servers (reusing them if already running) — no in-memory Mongo.
- **Profile list populate (answer to review Q1):** the profile reuses
  `ThreadList.jsx`, which reads only `voteCount`, `title`, `content`, and
  `subreddit?.name` — **not** author. So `subreddit` _must_ be populated (else the
  badge shows "unknown"); author is not required and is optional-chained anyway.
  The spec's `fetchUserBookmarks` already populates both; keep author populated
  too — it's nearly free and future-proofs swapping the list to `ThreadCard`
  (which _does_ read author).

## Grounding notes (read before starting)

- **Two card render paths.** The feed renders cards from inline markup in
  `ThreadList.jsx`; it does **not** use `ThreadCard.jsx`. The thread detail page
  (`ThreadPage.jsx`) renders via `<ThreadCard>`. So the feed button goes in
  `ThreadList.jsx` and the detail button goes in `ThreadCard.jsx`.
- **Icon clash.** `ThreadCard.jsx` already uses `bi bi-bookmark` decoratively for
  the subreddit badge. The action button must be visually distinct — use
  `bi-bookmark` (empty) / `bi-bookmark-fill` (saved), placed near the title.
- **Backend mount style.** `app.js` mounts routers with
  `app.use("/api/<resource>", router)` and registers models via bare
  `import "./models/<Model>.js";`. Routers guard every verb with `authHandler`
  (see `routes/votes.js`).

---

## Phase 1 — Backend

### Task 1 — Model

- **Create** `threadhive-backend/src/models/Bookmark.js`
- `BookmarkSchema`:
  - `user` — `ObjectId`, `ref: "User"`, `required: true`
  - `thread` — `ObjectId`, `ref: "Thread"`, `required: true`
  - options `{ timestamps: true }`
  - compound unique index: `BookmarkSchema.index({ user: 1, thread: 1 }, { unique: true })`
- `export default mongoose.model("Bookmark", BookmarkSchema)`

### Task 2 — Service

- **Create** `threadhive-backend/src/services/bookmarkService.js` (imports `Bookmark`, `Thread`, `createAppError`).
- **`createBookmark(userId, threadId)`**
  - `Thread.findById(threadId)` → if missing, `throw createAppError("Thread not found", 404)`.
  - `Bookmark.findOne({ user, thread })`: if found → `{ bookmark: <populated>, created: false }`.
  - Else create; on duplicate-key (`E11000`) race, re-fetch existing → `created: false`.
  - Populate `thread` (with `author` select `name`, `subreddit` select `name description`) on the returned bookmark.
- **`removeBookmark(userId, threadId)`**
  - `Bookmark.findOneAndDelete({ user, thread })`; if `null` → `throw createAppError("Bookmark not found", 404)`; return deleted doc.
- **`fetchUserBookmarks(userId)`**
  - `Bookmark.find({ user })`, `.populate({ path: "thread", populate: [{ path: "author", select: "name" }, { path: "subreddit", select: "name description" }] })`, `.sort({ createdAt: -1 })`; filter out null-thread orphans.
- (Optional) `mongoose.isValidObjectId(threadId)` guard → 404 instead of a CastError 500.

### Task 3 — Controller

- **Create** `threadhive-backend/src/controllers/bookmarkController.js` (imports services + `createAppError`; no try/catch).
- **`getBookmarks`** → `fetchUserBookmarks(req.user.userId)`; `200` envelope, message `"Bookmarks fetched successfully"`.
- **`addBookmark`** → read `req.body.threadId`; if falsy `throw createAppError("threadId is required", 400)`; `{ bookmark, created } = createBookmark(...)`; respond `created ? 201 : 200` with message `created ? "Thread bookmarked successfully" : "Thread already bookmarked"`.
- **`deleteBookmark`** → `removeBookmark(req.user.userId, req.params.threadId)`; `200`, message `"Bookmark removed successfully"`.

### Task 4 — Route + wiring

- **Create** `threadhive-backend/src/routes/bookmarks.js`: `GET /`, `POST /`, `DELETE /:threadId`, each `authHandler`-guarded; `export default router`.
- **Edit** `threadhive-backend/src/app.js`: add `import bookmarkRoutes from "./routes/bookmarks.js";`, add `import "./models/Bookmark.js";`, mount `app.use("/api/bookmarks", bookmarkRoutes);` before `app.use(errorHandler)`.

### Task 5 — Backend unit tests

- **Create** `tests/unit/services/bookmarkService.test.js` (`vi.mock` `Bookmark` + `Thread`, pattern from `subredditService.test.js`):
  - `createBookmark` → `{ created: true }` + populated bookmark for valid thread.
  - `createBookmark` → `404` when thread missing.
  - `createBookmark` → `{ created: false }` when already exists / on simulated `E11000` **(AC-2)**.
  - `removeBookmark` deletes + returns; `404` when none **(AC-6 logic)**.
  - `fetchUserBookmarks` scopes by `user`, sorts `createdAt: -1`, excludes orphans **(AC-7, AC-10 logic)**.
- **Create** `tests/unit/controllers/bookmarkController.test.js` (mock the service):
  - `addBookmark` → `400` when `threadId` missing **(AC-3)**; `201`/`200` per `created` **(AC-1, AC-2)**.
  - `getBookmarks` / `deleteBookmark` delegate + return correct envelope.

**Backend checkpoint:** `cd threadhive-backend && npx vitest run tests/unit` green.

---

## Phase 2 — Frontend + Playwright E2E

> Dependency note: the slice (Task 7) imports the service (Task 8) which imports
> the `BOOKMARK_API` config. Listed in the requested order; if building strictly
> top-to-bottom, add the `apiConfig` entry + service signatures first so the slice
> compiles.

### Task 6 — Playwright harness (set up first, used by every UI task below)

- **Add dev dependency** to `threadhive-frontend`: `@playwright/test`; run `npx playwright install chromium`.
- **Create** `threadhive-frontend/playwright.config.js`:
  - `testDir: './e2e'`, `use: { baseURL: 'http://localhost:5173' }`, chromium project.
  - `webServer` (array, both with `reuseExistingServer: true` so it reuses anything already running):
    - backend: `{ command: 'npm start', cwd: '../threadhive-backend', port: 5000, timeout: 60000 }` — runs the **real** backend against the dev `MONGODB_URI`.
    - frontend: `{ command: 'npm run dev', port: 5173, timeout: 60000 }`.
- **Create** `threadhive-frontend/e2e/helpers.js` (API seeding + auth, so specs are self-contained and don't depend on existing dev data):
  - `registerAndLogin(request)` → POST `/api/auth/register` with a unique email, then POST `/api/auth/login`; returns `{ token, user }`.
  - `createThread(request, token)` → POST `/api/subreddits` (unique name) then POST `/api/threads`; returns `{ threadId, title }`.
  - `authedPage(page, token, user)` → `page.addInitScript` to set `localStorage` `token` + `user` before app boot, then caller navigates.
- **Add script** to `threadhive-frontend/package.json`: `"e2e": "playwright test"`.
- Note: requires the dev MongoDB to be reachable; if a spec needs a clean slate, `cd threadhive-backend && npm run populate`.

### Task 7 — Redux slice + store registration

- **Create** `threadhive-frontend/src/reducers/bookmarkSlice.js`
  - State: `{ items: [], savedIds: [], loading: false, error: null }`.
  - Thunks (`createAsyncThunk` + `handleApiError`): `fetchBookmarks`, `addBookmarkThunk(threadId)`, `removeBookmarkThunk(threadId)` (return `threadId` so the reducer can filter on remove).
  - `extraReducers`:
    - `fetchBookmarks.fulfilled` → `items = payload.map(b => b.thread)`, `savedIds = payload.map(b => b.thread._id)`.
    - `addBookmarkThunk.fulfilled` → unshift `payload.thread` into `items`, add id to `savedIds` (dedupe).
    - `removeBookmarkThunk.fulfilled` → remove by `threadId` from `items` + `savedIds`.
    - `pending`/`rejected` set `loading`/`error`.
- **Edit** `threadhive-frontend/src/store/store.js` → add `bookmarks: bookmarkReducer`.

### Task 8 — API config + frontend service

- **Edit** `threadhive-frontend/src/config/apiConfig.js` → add:
  ```
  export const BOOKMARK_API = {
    GET_ALL: "/bookmarks",
    CREATE: "/bookmarks",
    DELETE: (threadId) => `/bookmarks/${threadId}`,
  };
  ```
- **Create** `threadhive-frontend/src/services/bookmarkService.js` (mirror `threadService.js`): `fetchBookmarks()`, `addBookmark(threadId)`, `removeBookmark(threadId)` — `axiosInstance` + `getAuthHeaders()`, return `res.data.data`.

### Task 9 — BookmarkButton component

- **Create** `threadhive-frontend/src/components/Shared/BookmarkButton.jsx`
  - Props: `threadId`, optional `ariaLabel`.
  - `const saved = useSelector(s => s.bookmarks.savedIds.includes(threadId))`.
  - onClick → dispatch `saved ? removeBookmarkThunk(threadId) : addBookmarkThunk(threadId)`.
  - Render a react-bootstrap `Button` (size `sm`) with `bi-bookmark-fill` when saved else `bi-bookmark`; set **`aria-pressed={saved}`** and a stable accessible name ("Save thread" / "Unsave thread") — these are the E2E selectors.

### Task 10 — Mount the button (feed + detail) → **E2E gate**

- **Edit** `threadhive-frontend/src/components/ThreadList/ThreadList.jsx` → render `<BookmarkButton threadId={thread._id} />` in each `.thread-card` (in the header row by the title/badge).
- **Edit** `threadhive-frontend/src/components/ThreadList/ThreadCard.jsx` → render `<BookmarkButton threadId={thread._id} />` near `<h3 className="thread-title">`.
- **Create + run** `threadhive-frontend/e2e/bookmark-feed.spec.js`:
  - seed a thread; `authedPage` → `/home`; locate the card by its title heading; click the bookmark button (empty) → assert `aria-pressed=true` + `bi-bookmark-fill` (**AC-11**); reload → still filled (**AC-15**, persistence); click again → empty (**AC-12**).
- **Create + run** `threadhive-frontend/e2e/bookmark-detail.spec.js`:
  - seed a thread; open `/thread/:id`; click the detail bookmark button → assert filled; (cross-check in profile happens in Task 11's spec).
- Run `npx playwright test e2e/bookmark-feed.spec.js e2e/bookmark-detail.spec.js`; fix until green before moving on.

### Task 11 — Profile "Saved Threads" section → **E2E gate**

- **Edit** `threadhive-frontend/src/pages/User/Profile.jsx`
  - Add `useDispatch`/`useSelector`; read `{ items, loading } = useSelector(s => s.bookmarks)`.
  - `useEffect` mount → `dispatch(fetchBookmarks())` (guard `items.length === 0 && !loading`).
  - Add a "Saved Threads" section rendering `<ThreadList threadsToDisplay={items} />`; empty state "No saved threads yet" when `items.length === 0 && !loading` (**AC-14**).
- **Create + run** `threadhive-frontend/e2e/bookmark-profile.spec.js`:
  - seed + save a thread (UI or API), `/profile` → assert it's listed (**AC-13**); unsave it from the profile card → assert it disappears (**AC-13**); fresh user with no saves → assert empty-state text (**AC-14**).
- Run `npx playwright test e2e/bookmark-profile.spec.js`; fix until green.

### Task 12 — Initial saved-state load on the feed → **E2E gate**

- **Edit** `threadhive-frontend/src/pages/User/Home.jsx` → in the mount effect, `dispatch(fetchBookmarks())` once when authed (guard `savedIds.length === 0 && !loading`), so feed buttons reflect saved state on first paint (**AC-15**).
- Re-run `npx playwright test e2e/bookmark-feed.spec.js` (the reload assertion now exercises hydration from a cold load); fix until green.

### Task 13 — Frontend unit tests

- **Create** `tests/unit/reducers/bookmarkSlice.test.js` (pattern from `subredditSlice.test.js`): initial state; `fetchBookmarks` pending/fulfilled (populates `items` + `savedIds`)/rejected; add/remove fulfilled mutate both arrays.
- **Create** `tests/unit/components/BookmarkButton.test.jsx` (render in a redux `Provider` with a preloaded store): filled icon when `threadId ∈ savedIds`, empty otherwise (**AC-15**); click dispatches add when empty, remove when filled (**AC-11, AC-12**).
- **Edit** `tests/unit/pages/Profile.test.jsx`: render the "Saved Threads" list from a preloaded store; empty state when none (**AC-13, AC-14**). (Use a preloaded store so no network/MSW is needed; add a `/bookmarks` MSW handler only if a test actually fetches.)

**Frontend checkpoint:** `cd threadhive-frontend && npx vitest run tests/unit` green; `npm run lint` clean.

---

## Final verification (all by me, before hand-off)

- Backend unit: `cd threadhive-backend && npx vitest run tests/unit`.
- Frontend unit: `cd threadhive-frontend && npx vitest run tests/unit` + `npm run lint`.
- Full E2E: `cd threadhive-frontend && npx playwright test` (Playwright boots the real backend + frontend; reset dev data first with `cd threadhive-backend && npm run populate` if needed).
- Re-read each acceptance criterion (AC-1…AC-15); confirm each is covered by a unit test and/or an E2E assertion (note the cut-integration trade-off above for the API-only ACs).

---

## Task checklist

Backend:

- [ ] **T1** `src/models/Bookmark.js` (schema + compound unique index)
- [ ] **T2** `src/services/bookmarkService.js` (`createBookmark`, `removeBookmark`, `fetchUserBookmarks`)
- [ ] **T3** `src/controllers/bookmarkController.js` (`getBookmarks`, `addBookmark`, `deleteBookmark`)
- [ ] **T4** `src/routes/bookmarks.js` + wire mount & model import in `src/app.js`
- [ ] **T5** Unit tests: `bookmarkService.test.js`, `bookmarkController.test.js`
- [ ] Backend `npx vitest run tests/unit` green

Frontend + E2E:

- [ ] **T6** Playwright harness: `@playwright/test`, `playwright.config.js` (real backend + frontend webServers), `e2e/helpers.js`, `e2e` script
- [ ] **T7** `src/reducers/bookmarkSlice.js` + register `bookmarks` in `src/store/store.js`
- [ ] **T8** `BOOKMARK_API` in `apiConfig.js` + `src/services/bookmarkService.js`
- [ ] **T9** `src/components/Shared/BookmarkButton.jsx` (aria-pressed + stable name)
- [ ] **T10** Mount in `ThreadList.jsx` + `ThreadCard.jsx` → write & pass `bookmark-feed.spec.js`, `bookmark-detail.spec.js`
- [ ] **T11** Profile "Saved Threads" section → write & pass `bookmark-profile.spec.js`
- [ ] **T12** Lazy-load `fetchBookmarks()` in `Home.jsx` → re-run `bookmark-feed.spec.js`
- [ ] **T13** Unit tests: `bookmarkSlice.test.js`, `BookmarkButton.test.jsx`, extend `Profile.test.jsx`
- [ ] Frontend `npx vitest run tests/unit` green + `npm run lint` clean

Cross-cutting:

- [ ] Full Playwright suite green (`npx playwright test`)
- [ ] All acceptance criteria (AC-1…AC-15) verified
