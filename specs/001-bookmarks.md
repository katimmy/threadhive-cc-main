# Spec 001 — Bookmarks (Saved Threads)

**Status:** Draft
**Feature:** Let a logged-in user save/unsave a thread and see their saved threads on their profile.
**Related:** `docs/epic-discover-engage.md` → F2.

## Decisions locked for this spec

- **API shape:** explicit `POST /api/bookmarks` (save) + `DELETE /api/bookmarks/:threadId` (unsave) + `GET /api/bookmarks` (list). Mirrors the explicit endpoint style used by votes.
- **Button placement:** save/unsave toggle on every feed card (`ThreadList`/`ThreadCard`) **and** on the thread detail page (`ThreadPage`).
- **Saved-state source:** the frontend keeps a client-side set of saved thread IDs in a new `bookmarks` slice; buttons check membership. Thread endpoints (`GET /api/threads`, `GET /api/threads/:id`) are **not** modified.
- **Visibility:** bookmarks are private to the owner. The Profile page only ever shows the logged-in user's own profile today, so "their profile" = own profile.

---

## Problem / motivation

There is no way for a user to keep a thread for later. The feed (`GET /api/threads`) returns everything in reverse-chronological order, so a thread a user wants to revisit is quickly buried, and there is no per-user list to return to. Bookmarks add a lightweight, private "save for later" surface that improves engagement (a reason to return) and personal discovery (a curated list on the profile), without changing how threads are authored or ranked.

## User stories

1. As a logged-in user, I can save a thread from the feed or from the thread detail page so I can find it again later.
2. As a logged-in user, I can unsave a thread from anywhere I see it, and it disappears from my saved list.
3. As a logged-in user, I can see all my saved threads in a "Saved Threads" section on my profile, most recently saved first.
4. As a logged-in user, the save button shows whether a thread is already saved (filled vs. empty) the moment the feed renders.
5. As a logged-in user, my saved threads are private — no one else can see them, and I never see anyone else's.

## Acceptance criteria

Each criterion is independently testable.

### Backend

- **AC-1** `POST /api/bookmarks` with a valid `{ threadId }` and a valid token creates a bookmark and responds `201` with `success: true` and the bookmark (its `thread` populated).
- **AC-2** `POST /api/bookmarks` for a thread the user has already saved does **not** create a duplicate; it responds `200` with the existing bookmark. A subsequent `GET` lists that thread exactly once.
- **AC-3** `POST /api/bookmarks` with no `threadId` in the body responds `400`.
- **AC-4** `POST /api/bookmarks` with a `threadId` that does not exist responds `404`.
- **AC-5** `DELETE /api/bookmarks/:threadId` for a thread the user has saved removes it, responds `200`, and a subsequent `GET` no longer includes it.
- **AC-6** `DELETE /api/bookmarks/:threadId` for a thread the user has **not** saved responds `404`.
- **AC-7** `GET /api/bookmarks` returns only the current user's bookmarks, sorted most-recently-saved first, each with its `thread` populated (including the thread's `author` and `subreddit`).
- **AC-8** A user can never read or delete another user's bookmarks: all queries are scoped to `req.user.userId`. With users A and B each having saved threads, A's `GET` contains none of B's.
- **AC-9** All three endpoints respond `401` when the `Authorization` header is missing or the token is invalid.
- **AC-10** `GET /api/bookmarks` does not return bookmarks whose underlying thread has been deleted (orphans are excluded from the response).

### Frontend

- **AC-11** Clicking the bookmark button on a feed card saves the thread; the icon switches to its filled (saved) state without a page reload.
- **AC-12** Clicking the bookmark button again (filled state) unsaves the thread; the icon returns to its empty state.
- **AC-13** The Profile "Saved Threads" section lists the user's saved threads; unsaving a thread (from the profile, the feed, or the detail page) removes it from this list.
- **AC-14** When the user has no saved threads, the Profile section shows an empty state ("No saved threads yet").
- **AC-15** On initial feed render, each card's bookmark button reflects the correct saved/unsaved state from the loaded saved-ID set.

---

## API contract

Base URL: `http://localhost:5000/api` (per `axiosInstance.js`). All bookmark endpoints require authentication via `authHandler` (`Authorization: Bearer <jwt>`), consistent with every other route in the app. All responses use the standard envelope `{ success, message, data }`.

### `GET /api/bookmarks`

List the current user's saved threads.

- **Auth:** required.
- **Success `200`:**

```json
{
  "success": true,
  "message": "Bookmarks fetched successfully",
  "data": [
    {
      "_id": "<bookmarkId>",
      "user": "<userId>",
      "thread": {
        "_id": "<threadId>",
        "title": "…",
        "content": "…",
        "voteCount": 3,
        "author": { "_id": "…", "name": "…" },
        "subreddit": { "_id": "…", "name": "…", "description": "…" },
        "createdAt": "…",
        "updatedAt": "…"
      },
      "createdAt": "<savedAt>",
      "updatedAt": "…"
    }
  ]
}
```

- `data` is ordered by the bookmark's `createdAt` descending (most recently saved first).
- Bookmarks whose `thread` no longer exists are omitted (see Edge cases).

### `POST /api/bookmarks`

Save a thread.

- **Auth:** required.
- **Request body:** `{ "threadId": "<threadId>" }`
- **Success `201`** (new bookmark) / **`200`** (already saved — idempotent):

```json
{
  "success": true,
  "message": "Thread bookmarked successfully",
  "data": {
    "_id": "<bookmarkId>",
    "user": "<userId>",
    "thread": { "_id": "<threadId>", "title": "…", "…": "populated" },
    "createdAt": "…",
    "updatedAt": "…"
  }
}
```

- When already saved, `message` is `"Thread already bookmarked"` and status is `200`.

### `DELETE /api/bookmarks/:threadId`

Unsave a thread. The path uses the **thread's** id (not the bookmark's id) so the client only needs the `threadId` it already has on the card.

- **Auth:** required.
- **Success `200`:**

```json
{
  "success": true,
  "message": "Bookmark removed successfully",
  "data": { "_id": "<bookmarkId>", "user": "<userId>", "thread": "<threadId>" }
}
```

### Status codes

| Code  | When                                                                                |
| ----- | ----------------------------------------------------------------------------------- |
| `200` | Successful `GET`, successful `DELETE`, idempotent `POST` of an already-saved thread |
| `201` | New bookmark created                                                                |
| `400` | `POST` with missing `threadId`                                                      |
| `401` | Missing/invalid token (enforced by `authHandler`)                                   |
| `404` | `POST` for a non-existent thread; `DELETE` for a bookmark that doesn't exist        |

Error responses use the envelope from `errorHandler`: `{ success: false, message }` (plus `stack` only in development).

---

## Data model changes

### New model — `threadhive-backend/src/models/Bookmark.js`

A new collection, mirroring the one-model-per-resource convention (chosen over a `savedThreads` array on `User` for scalability and to fit the existing layering).

Schema deltas (fields and options):

- `user` — `ObjectId`, `ref: "User"`, `required: true`
- `thread` — `ObjectId`, `ref: "Thread"`, `required: true`
- `{ timestamps: true }` (provides `createdAt` used for sort ordering)
- **Compound unique index:** `{ user: 1, thread: 1 }`, `{ unique: true }` — guarantees a user can save a given thread at most once (DB-level duplicate prevention).

### Registration

- Add `import "./models/Bookmark.js";` to the model-registration imports in `src/app.js` (alongside the existing `Thread`/`Subreddit`/`User` imports).

### No other model changes

`Thread`, `User`, `Subreddit`, and `Comment` are unchanged. In particular, no `isBookmarked` field is added to thread payloads (per the locked decision).

---

## Backend implementation surface (layering)

Mirrors the existing per-resource flow `routes → controller → service → model`. No logic is specified here — only the file/function map.

- **`src/models/Bookmark.js`** — schema above.
- **`src/services/bookmarkService.js`**
  - `createBookmark(userId, threadId)` — verify thread exists (else `createAppError("Thread not found", 404)`); create or return existing bookmark; return it populated.
  - `removeBookmark(userId, threadId)` — delete the `{ user, thread }` bookmark; `createAppError("Bookmark not found", 404)` if none.
  - `fetchUserBookmarks(userId)` — find by `user`, populate `thread` (and the thread's `author` + `subreddit`), sort `createdAt: -1`, drop orphans.
- **`src/controllers/bookmarkController.js`**
  - `getBookmarks`, `addBookmark` (validates `threadId` → `400`), `deleteBookmark` — each returns the `{ success, message, data }` envelope; no try/catch (Express 5 forwards thrown errors).
- **`src/routes/bookmarks.js`** — `GET /`, `POST /`, `DELETE /:threadId`, each guarded by `authHandler`.
- **`src/app.js`** — mount `app.use("/api/bookmarks", bookmarkRoutes)` and register the model import.

---

## UI changes (frontend)

### API config — `src/config/apiConfig.js`

Add a `BOOKMARK_API` block:

- `GET_ALL: "/bookmarks"`
- `CREATE: "/bookmarks"`
- `DELETE: (threadId) => "/bookmarks/" + threadId`

### Service — `src/services/bookmarkService.js` (new)

Three functions following the existing service pattern (`axiosInstance` + `getAuthHeaders()`, returning `res.data.data`): `fetchBookmarks()`, `addBookmark(threadId)`, `removeBookmark(threadId)`.

### Redux slice — `src/reducers/bookmarkSlice.js` (new); register as `bookmarks` in `src/store/store.js`

- **State:** `{ items: [], savedIds: [], loading: false, error: null }`
  - `items` — array of saved **thread** objects (for the Profile list).
  - `savedIds` — array of thread id strings (membership check for buttons).
- **Thunks** (via `createAsyncThunk` + `handleApiError`): `fetchBookmarks`, `addBookmarkThunk(threadId)`, `removeBookmarkThunk(threadId)`.
- **Reducers:**
  - `fetchBookmarks.fulfilled` → `items = payload.map(b => b.thread)`, `savedIds = payload.map(b => b.thread._id)`.
  - `addBookmarkThunk.fulfilled` → prepend `payload.thread` to `items`, add `payload.thread._id` to `savedIds`.
  - `removeBookmarkThunk.fulfilled` → remove the thread from `items` and its id from `savedIds`.
  - `pending`/`rejected` set `loading`/`error` as in other slices.

### Components

- **`src/components/Shared/BookmarkButton.jsx`** (new) — takes a `threadId`, reads `state.bookmarks.savedIds` to decide filled vs. empty, dispatches `addBookmarkThunk`/`removeBookmarkThunk` on click. Reused in both places below.
- **`src/components/ThreadList/ThreadList.jsx`** (+ `ThreadCard`) — render `<BookmarkButton threadId={thread._id} />` on each card.
- **`src/pages/User/ThreadPage.jsx`** — render `<BookmarkButton>` near the thread title.
- **`src/pages/User/Profile.jsx`** — add a "Saved Threads" section. Profile is currently presentational (reads `auth.user` only); it gains `useDispatch`/`useSelector`, dispatches `fetchBookmarks()` on mount, and renders `items` (reusing `ThreadList` or a simple list), with an empty state.

### Initial load of saved state

So feed buttons render correctly on first paint, dispatch `fetchBookmarks()` when an authenticated user first loads the feed (in `Home.jsx`'s mount effect, mirroring how `RightSidebar` lazy-loads subreddits: only fetch if `items.length === 0 && !loading`). `Profile.jsx` dispatches the same thunk; the guard avoids a redundant refetch.

### Routes

**No route or `App.jsx` change.** Saved threads live on the already-routed Profile page; no new page is added.

---

## Edge cases & error handling

- **Duplicate save (idempotency):** the compound unique index prevents duplicates at the DB level. `createBookmark` either pre-checks existence or catches the duplicate-key (`E11000`) error and returns the existing bookmark with `200` / `"Thread already bookmarked"` — never a `500`.
- **Concurrent double-click / two tabs saving the same thread:** the unique index serializes this; the loser resolves to the idempotent `200` path.
- **Unsave something already removed (another tab):** `DELETE` responds `404`; the frontend treats "already gone" as success-equivalent for UI state (removes from `savedIds`/`items` regardless) so the button doesn't get stuck.
- **Deleted thread → orphan bookmark:** `GET /api/bookmarks` filters out bookmarks whose populated `thread` is `null`, so the saved list never renders broken entries. (Optional hardening: delete orphaned bookmark docs during the fetch; not required for v1.)
- **Malformed `threadId` (not a valid ObjectId):** to match existing app behavior this would surface via the `errorHandler` (today other endpoints let a Mongoose `CastError` become `500`). Recommended improvement for this feature: guard with `mongoose.isValidObjectId(threadId)` and throw `createAppError("Thread not found", 404)` so bad IDs return `404`/`400` instead of `500`. Called out so reviewers can decide.
- **Token expiry mid-session:** any endpoint returns `401`; handled by the existing `handleApiError` path used by the other slices.
- **Cross-user access:** every service query is scoped by `userId` from the JWT; no endpoint accepts a user id from the client.
- **Large saved lists:** v1 returns all bookmarks unpaginated (consistent with `GET /api/threads`). Pagination is out of scope (below).

---

## Out of scope

- Bookmark folders, collections, or labels.
- Per-thread bookmark **counts** or a "most bookmarked" discovery surface.
- Viewing other users' saved lists / public profiles.
- Pagination of the saved list (returns all for v1).
- Bookmarking comments (threads only).
- Notifications related to bookmarks.
- Adding an `isBookmarked` flag to thread payloads (explicitly rejected in favor of the client-side saved-ID set).
- Bookmark import/export or sync across devices beyond what the API naturally provides.

---

## Test plan

Test conventions are taken from the existing suites: backend integration uses `supertest` against `app` with the in-memory Mongo from `tests/setup.js` (`fileParallelism: false`); backend unit tests `vi.mock` the models; frontend uses Vitest + Testing Library + MSW.

### Backend — unit

- **`tests/unit/services/bookmarkService.test.js`** (mock `Bookmark` and `Thread` models):
  - `createBookmark` creates and returns a populated bookmark for a valid thread.
  - `createBookmark` throws `404` when the thread does not exist.
  - `createBookmark` returns the existing bookmark (no duplicate) when one already exists / on `E11000`.
  - `removeBookmark` deletes and returns the bookmark; throws `404` when none exists.
  - `fetchUserBookmarks` queries scoped by `user`, sorts `createdAt: -1`, and excludes orphaned (null-thread) entries.
- **`tests/unit/controllers/bookmarkController.test.js`** (mock the service):
  - `addBookmark` returns `400` when `threadId` is missing; otherwise calls the service and returns the `201`/`200` envelope.
  - `getBookmarks` / `deleteBookmark` return the correct envelope and delegate to the service.

### Backend — integration

- **`tests/integration/bookmark.test.js`** (register + login helper as in `vote.test.js`; `beforeEach` clears `Bookmark`/`Thread`/`Subreddit`):
  - `POST` creates a bookmark → `201`, `data.thread._id` matches (**AC-1**).
  - `POST` twice → no duplicate, second is `200`, `GET` lists once (**AC-2**).
  - `POST` without `threadId` → `400` (**AC-3**); with unknown thread → `404` (**AC-4**).
  - `DELETE` removes it → `200`, then `GET` excludes it (**AC-5**); `DELETE` again → `404` (**AC-6**).
  - `GET` returns only the caller's bookmarks, newest first, with `thread.author` + `thread.subreddit` populated (**AC-7**).
  - Two-user isolation: A's `GET` never contains B's saved threads (**AC-8**).
  - All three endpoints without a token → `401` (**AC-9**).
  - Save a thread, delete the thread, then `GET` → orphan excluded (**AC-10**).

### Frontend — unit

- **`tests/unit/reducers/bookmarkSlice.test.js`:** initial state; `fetchBookmarks` pending/fulfilled (populates `items` + `savedIds`)/rejected; `addBookmarkThunk.fulfilled` adds to both; `removeBookmarkThunk.fulfilled` removes from both.
- **`tests/unit/components/BookmarkButton.test.jsx`:** renders filled when `threadId ∈ savedIds`, empty otherwise (**AC-15**); dispatches add when empty and remove when filled on click (**AC-11**, **AC-12**).
- **`tests/unit/pages/Profile.test.jsx`** (extend existing): renders the "Saved Threads" list from store state; shows the empty state when there are none (**AC-13**, **AC-14**).
- **MSW:** add `GET`/`POST`/`DELETE` `/bookmarks` handlers to `tests/mocks/handlers.js` and fixtures to `tests/mocks/mockData.js`.

### Frontend — integration

- **`tests/integration/bookmarkFlow.test.jsx`** (mirrors the existing `*Flow.test.jsx`): save a thread from the feed → button becomes filled → the thread appears in the Profile "Saved Threads" section → unsave → it disappears from both the button state and the profile list.
