# Epic: Content Discovery & Engagement

Five independent, full-stack features that extend ThreadHive's discovery and
engagement surface. Each can be designed, built, and shipped on its own and
delivers value standalone. They are written to fit the existing architecture
rather than reshape it.

## Architecture conventions every feature must follow

These are the patterns observed in the current codebase; new code mirrors them.

**Backend** (`threadhive-backend/`)

- Layered flow per resource: `routes/ → middleware/authHandler → controllers/ → services/ → models/`.
- Every route is guarded by `authHandler` (sets `req.user.userId`).
- Controllers validate input and return the envelope `{ success, message, data }`; they do **not** try/catch.
- Services hold all Mongoose logic and throw with `createAppError(message, statusCode)` — Express 5 auto-forwards to `errorHandler`.
- New models must be imported once in `src/app.js`; new routers are mounted there too.
- Route ordering caveat: static segments must be declared **before** `/:id` in `routes/threads.js` (e.g. `/rephrase` precedes `/:id` today).

**Frontend** (`threadhive-frontend/`)

- Endpoint paths live in `src/config/apiConfig.js`; calls go through `src/api/axiosInstance.js` (base `http://localhost:5000/api`).
- `src/services/*` attach auth via the local `getAuthHeaders()` helper and return `res.data.data`.
- State is Redux Toolkit slices in `src/reducers/`, wired in `src/store/store.js`; async via `createAsyncThunk` + `handleApiError`.
- Protected pages are wrapped in `PrivateRoute` and routed in `src/App.jsx`.

**Baseline that informs these proposals**

- There is no search of any kind today.
- `GET /api/threads` returns _all_ threads; sort + pagination are done client-side in `Home.jsx`.
- Subreddits have no membership/subscription concept; "Hot Communities" in `RightSidebar` is sorted alphabetically.
- The AI provider (`generateAIContent`) is available but only used for thread summary + rephrase.

---

## F1 — Global Search (threads + communities)

**Value:** Let users find threads by keyword from a search bar in the header — the single biggest discovery gap today.

**Data-model changes**

- No new collection required.
- Recommended (additive): add a text index to `Thread` (`{ title: 'text', content: 'text' }`) for relevance + performance. Falls back to case-insensitive `$regex` if you skip indexes for v1.

**Endpoints** (new `routes/search.js` → `searchController` → `searchService`, mounted at `/api/search`)

| Method | Path                                            | Purpose                                                                      |
| ------ | ----------------------------------------------- | ---------------------------------------------------------------------------- |
| GET    | `/api/search` | Returns `{ threads }`, threads populated with author + subreddit |

A standalone search router (rather than adding to `routes/threads.js`) keeps this feature off the busiest backend files.

**Frontend touch points**

- `src/config/apiConfig.js` — add `SEARCH` endpoint.
- `src/services/searchService.js` (new) + `src/reducers/searchSlice.js` (new) + register in `src/store/store.js`.
- `src/components/Header/Header.jsx` — debounced search input that navigates to `/search?q=`.
- `src/pages/Search/SearchResults.jsx` (new) + route in `src/App.jsx` (wrapped in `PrivateRoute`).

**Complexity:** Medium (~2–3 days). Mostly net-new files; main risk is relevance tuning and debounce UX.

---

## F2 — Saved / Bookmarked Threads

**Value:** Let users bookmark threads and revisit them in a dedicated "Saved" feed — recurring engagement plus a personal discovery surface.

**Data-model changes**

- New `Bookmark` model: `{ user: ObjectId(ref User), thread: ObjectId(ref Thread) }` with `timestamps` and a **compound unique index** `{ user, thread }` to prevent duplicates.
- Chosen over a `savedThreads` array on `User` because a separate collection matches the one-model-per-resource layering and scales better.

**Endpoints** (new `routes/bookmarks.js` → `bookmarkController` → `bookmarkService`, mounted at `/api/bookmarks`)

| Method | Path                            | Purpose                                        |
| ------ | ------------------------------- | ---------------------------------------------- |
| GET    | `/api/bookmarks`                | List current user's saved threads (populated)  |
| POST   | `/api/bookmarks` `{ threadId }` | Save a thread (idempotent on the unique index) |
| DELETE | `/api/bookmarks/:threadId`      | Remove a saved thread                          |

**Frontend touch points**

- `src/config/apiConfig.js` — add `BOOKMARK_API`.
- `src/services/bookmarkService.js` (new) + `src/reducers/bookmarkSlice.js` (new) + register in `src/store/store.js`.
- `src/components/ThreadList/ThreadList.jsx` (and `ThreadCard`) + `src/pages/User/ThreadPage.jsx` — bookmark toggle button (the save/unsave action).
- `src/pages/User/Profile.jsx` — render the user's saved threads as a new "Saved Threads" section on the existing profile page. Profile is currently presentational (reads `auth.user` only); it gains a `useEffect` + `useDispatch(fetchBookmarks)` + `useSelector(state => state.bookmarks)`. No new page or route, and no `Sidebar`/`App.jsx` change — the saved list is reached via the existing Profile nav.

**Complexity:** Medium (~2–3 days). Clean new backend slice; frontend reuses the existing Profile page instead of adding a route, so the only shared-component edits are the bookmark toggle on `ThreadList`/`ThreadPage`.

---

## F3 — Thread Tags / Topics

**Value:** Tag threads with topics and let users browse by tag, adding a second discovery axis beyond communities.

**Data-model changes**

- `Thread` schema: add `tags: [String]` (lower-cased, trimmed) with an index on `tags`.

**Endpoints** (extends existing `routes/threads.js` / `threadController` / `threadService`)

| Method   | Path                                | Purpose                                                   |
| -------- | ----------------------------------- | --------------------------------------------------------- |
| GET      | `/api/threads?tag=<tag>`            | Filter the thread feed by tag (extend `fetchAllThreads`)  |
| GET      | `/api/threads/tags/popular`         | Aggregation of most-used tags (declare **before** `/:id`) |
| POST/PUT | `/api/threads` & `/api/threads/:id` | Accept `tags` in create/update (extend existing handlers) |

**Frontend touch points**

- `src/config/apiConfig.js` — add tag endpoints.
- `src/components/Forms/CreateThreadForm.jsx` — tags input.
- `src/components/ThreadList/ThreadList.jsx` (and `ThreadCard`) — clickable tag chips.
- `src/pages/User/Home.jsx` + `src/components/Shared/FilterSortBar.jsx` (or `RightSidebar` "Popular Tags") — tag filter state.
- `src/reducers/threadSlice.js` + `src/services/threadService.js` — pass tag param, fetch popular tags.

**Complexity:** Medium (~3 days). Spans create form, feed, and filtering; modifies the existing create/update path (signature change to `createNewThread`).

---

## F4 — Community Subscriptions + "My Communities" feed

**Value:** Let users join communities to get a personalized home feed and surface genuinely popular communities by member count (replacing today's alphabetical "Hot Communities").

**Data-model changes**

- New `Subscription` model: `{ user: ObjectId(ref User), subreddit: ObjectId(ref Subreddit) }` with `timestamps` and a compound unique index `{ user, subreddit }`.
- No schema change to `Subreddit`; `memberCount` and `isSubscribed` are computed at read time.

**Endpoints** (extends `routes/subreddits.js`; the personalized feed extends `routes/threads.js`)

| Method | Path                        | Purpose                                                   |
| ------ | --------------------------- | --------------------------------------------------------- |
| POST   | `/api/subreddits/:id/join`  | Subscribe current user                                    |
| DELETE | `/api/subreddits/:id/leave` | Unsubscribe                                               |
| GET    | `/api/subreddits/mine`      | User's subscribed communities (declare **before** `/:id`) |
| GET    | `/api/threads/feed`         | Threads only from subscribed communities                  |
| GET    | `/api/subreddits`           | Extend listing with `memberCount` + `isSubscribed`        |

**Frontend touch points**

- `src/config/apiConfig.js` — add subscription endpoints.
- `src/reducers/subredditSlice.js` + `src/services/subredditService.js` — join/leave thunks, `mine`.
- `src/components/RightSidebar/RightSidebar.jsx` — Join/Leave buttons + real member counts.
- `src/components/Sidebar/Sidebar.jsx` — "My Communities" section.
- `src/pages/User/Home.jsx` — "My Feed" vs "All" toggle and Join/Leave on the subreddit header.

**Complexity:** Large (~4–5 days). Spans two backend resources plus several frontend surfaces; the personalized feed reaches into the thread layer.

---

## F5 — Related Threads ("More like this")

**Value:** Surface related threads at the bottom of a thread page to keep users exploring instead of bouncing.

**Data-model changes**

- None. Similarity is computed from existing fields: same `subreddit` + keyword overlap on `title`/`content` (and shared `tags` if F3 ships), excluding the current thread, ranked by `voteCount`, limited to ~5.
- Optional enhancement: reuse `generateAIContent` to extract query keywords, keeping the existing AI integration as the differentiator.

**Endpoints** (extends `routes/threads.js` / `threadController` / `threadService`)

| Method | Path                       | Purpose                             |
| ------ | -------------------------- | ----------------------------------- |
| GET    | `/api/threads/:id/related` | Up to 5 related threads (populated) |

**Frontend touch points**

- `src/config/apiConfig.js` — add `RELATED` endpoint.
- `src/services/threadService.js` + `src/reducers/threadSlice.js` (or `selectedThreadSlice.js`) — fetch related.
- `src/components/ThreadList/RelatedThreads.jsx` (new) rendered in `src/pages/User/ThreadPage.jsx`.

**Complexity:** Small–Medium (~1.5–2 days). Single endpoint, one new component. Synergizes with F3 (tags improve relevance) but does not depend on it.

---

## Shared-file overlap (build-coordination flags)

The features are functionally independent, but several touch the same files. Plan sequencing/merges around the hotspots below.

### Backend

| File                                              |    F1     | F2  | F3  |    F4    | F5  |
| ------------------------------------------------- | :-------: | :-: | :-: | :------: | :-: |
| `src/app.js` (mount route / register model)       |     ●     |  ●  |     |    ●     |     |
| `src/routes/threads.js`                           |           |     |  ●  | ● (feed) |  ●  |
| `src/controllers/threadController.js`             |           |     |  ●  | ● (feed) |  ●  |
| `src/services/threadService.js`                   |           |     |  ●  | ● (feed) |  ●  |
| `src/models/Thread.js`                            | ○ (index) |     |  ●  |          |     |
| `src/routes/subreddits.js` + controller + service |           |     |     |    ●     |     |
| `src/models/Subreddit.js`                         | ○ (index) |     |     |          |     |

### Frontend

| File                                                      | F1  | F2  | F3  | F4  | F5  |
| --------------------------------------------------------- | :-: | :-: | :-: | :-: | :-: |
| `src/config/apiConfig.js`                                 |  ●  |  ●  |  ●  |  ●  |  ●  |
| `src/store/store.js`                                      |  ●  |  ●  |     |  ○  |     |
| `src/App.jsx` (routes)                                    |  ●  |     |     |     |     |
| `src/reducers/threadSlice.js`                             |     |     |  ●  |     |  ●  |
| `src/services/threadService.js`                           |     |     |  ●  |     |  ●  |
| `src/components/ThreadList/ThreadList.jsx` (+ ThreadCard) |     |  ●  |  ●  |     |     |
| `src/pages/User/Home.jsx`                                 |     |     |  ●  |  ●  |     |
| `src/pages/User/ThreadPage.jsx`                           |     |  ●  |     |     |  ●  |
| `src/pages/User/Profile.jsx`                              |     |  ●  |     |     |     |
| `src/components/Sidebar/Sidebar.jsx`                      |     |     |     |  ●  |     |
| `src/components/RightSidebar/RightSidebar.jsx`            |     |     |  ●  |  ●  |     |
| `src/components/Header/Header.jsx`                        |  ●  |     |     |     |     |
| `src/components/Forms/CreateThreadForm.jsx`               |     |     |  ●  |     |     |

● = primary edit ○ = optional/minor edit

### Hotspots & recommendation

- **Biggest contention — the thread backend trio** (`routes/threads.js`, `threadController.js`, `threadService.js`): touched by **F3, F4 (feed), and F5**. Build these sequentially or assign to one owner to avoid merge churn; the route-ordering rule (static paths before `/:id`) must hold after each.
- **`apiConfig.js` and `store.js`**: touched by most features but edits are additive (new keys / new reducers) — low conflict risk.
- **`Home.jsx`** (F3 + F4), the **`RightSidebar`** (F3/F4), and **`ThreadList`/`ThreadPage`** (F2/F3, F2/F5): shared UI surfaces — coordinate component props so each feature adds its element without rewriting the others. (F2's saved-list display lives on `Profile.jsx`, which no other feature touches.)
- **Lowest-coupling, safest to parallelize first:** **F1** (mostly its own new search files) and **F2** (its own new bookmark backend + a section on the existing Profile page), since they avoid the thread backend trio.

**Suggested order:** F1 → F2 (independent, low-overlap) → F3 → F5 (both in the thread trio; F5 benefits from F3's tags) → F4 (largest, spans two resources + the feed endpoint).
