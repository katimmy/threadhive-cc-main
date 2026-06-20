# 001 — Thread Search

> Status: Draft
> Epic: `docs/epic-discover-engage.md` → **F1 — Global Search** (scoped to threads only for this slice)

Full-text-style search of thread **titles and content**, triggered from a search
bar in the header and rendered on a dedicated `/search` results page.

Decisions confirmed for this slice:

- **Scope:** threads only (no community/subreddit matching in v1).
- **Match method:** case-insensitive substring match (Mongo `$regex` with `$options: 'i'`), no schema/index change.
- **Results UX:** dedicated `/search?q=…` page (a `PrivateRoute`) that reuses `ThreadList` + `PaginationComponent`.

---

## Problem / motivation

There is **no search of any kind** in ThreadHive today. `GET /api/threads`
returns _all_ threads and the home feed sorts/paginates them entirely
client-side (`Home.jsx`). As content grows, the only way to find a thread is to
scroll the feed or open a community. This is the single biggest discovery gap in
the product.

This feature adds keyword search over thread titles and content so a logged-in
user can type a query in the header and land on a results page of matching
threads.

## User stories

1. **As a logged-in user**, I want to type a keyword in the header search bar and
   press Enter, so that I'm taken to a results page listing threads whose title or
   content contains that keyword.
2. **As a logged-in user**, I want search to be case-insensitive and match partial
   words (e.g. `rea` matches "React"), so that I don't have to type exact terms.
3. **As a logged-in user**, I want each result to show the thread the same way the
   home feed does (title, subreddit badge, content, vote count, "View Comments"),
   so that results feel familiar and I can act on them immediately.
4. **As a logged-in user**, I want a clear "no results" message when nothing
   matches, so that I know the search ran and simply found nothing.
5. **As a logged-in user**, I want the results URL to carry my query (`/search?q=…`),
   so that I can bookmark or share it and reload without re-typing.

## Acceptance criteria

Each criterion is independently testable.

### Backend

1. `GET /api/search?q=react` with a valid token returns `200` and an envelope
   `{ success: true, message, data: { threads: [...] } }`.
2. A thread whose **title** contains the query (any case) appears in `data.threads`.
3. A thread whose **content** contains the query (any case) appears in `data.threads`.
4. A thread matching neither title nor content does **not** appear in `data.threads`.
5. Matching is **case-insensitive**: `REACT`, `react`, and `ReAcT` return the same set.
6. Matching is **substring**: query `oo` matches a thread titled "Foo bar".
7. Each returned thread is **populated** with `author` and `subreddit` (same shape as `GET /api/threads`).
8. Results are sorted **newest first** (`createdAt` descending), matching `fetchAllThreads`.
9. When nothing matches, the endpoint returns `200` with `data.threads === []` (not a 404).
10. Regex metacharacters in the query are treated **literally**: `q=.` does not match every thread; it only matches threads containing a literal period.
11. A missing `q`, an empty `q`, or a whitespace-only `q` returns `400` with message `"Search query is required."`.
12. A `q` shorter than the minimum length (after trim) returns `400` with message `"Search query must be at least 2 characters."`.
13. A `q` longer than the maximum length returns `400` with message `"Search query must be at most 100 characters."`.
14. The number of returned threads never exceeds the server result cap (`100`).
15. A request with **no/invalid token** returns `401` (via `authHandler`), before any search runs.

### Frontend

16. When logged in, a search input is visible in the header; when logged out, it is **not** rendered.
17. Submitting the search input (Enter key or the search button) with a valid query navigates to `/search?q=<encoded query>`.
18. Submitting with a blank/too-short query does **not** navigate (the control is disabled or the submit is a no-op).
19. Visiting `/search?q=react` directly (deep link / reload) fetches and renders results for `react` without needing to retype.
20. The results page shows a **loading** state while the request is in flight, an **error** state on failure, a **results list** on success, and an **empty** state (`No results for "<q>".`) when `data.threads` is empty.
21. Each result renders via the existing `ThreadList` component (title, `r/<subreddit>` badge, content, vote count, View Comments link).
22. Results paginate client-side at 5 per page using the existing `PaginationComponent` (mirrors `Home.jsx`).
23. `/search` is only reachable when authenticated (wrapped in `PrivateRoute`); unauthenticated access redirects to `/login`.

## API contract

### `GET /api/search`

- **Auth:** required. `authHandler` middleware (Bearer JWT in `Authorization`). Sets `req.user.userId`.
- **Query params:**
  - `q` (string, required) — the search term. Trimmed server-side. Length after trim must be `2..100`.
- **Behavior:** case-insensitive substring match of `q` against thread `title` OR `content`; metacharacters escaped; results populated with `author` + `subreddit`, sorted `createdAt` desc, capped at `100`.

**Success — `200`**

```json
{
  "success": true,
  "message": "Search results fetched successfully",
  "data": {
    "threads": [
      {
        "_id": "665f…",
        "title": "Getting started with React",
        "content": "…",
        "author": { "_id": "…", "name": "…" },
        "subreddit": { "_id": "…", "name": "reactjs", "description": "…" },
        "upvotes": 3,
        "downvotes": 0,
        "voteCount": 3,
        "upvotedBy": ["…"],
        "downvotedBy": [],
        "createdAt": "…",
        "updatedAt": "…"
      }
    ]
  }
}
```

When there are no matches, `data.threads` is `[]` and status is still `200`.

**Error responses** (all use the standard error envelope `{ success: false, message }` produced by `errorHandler`):

| Status | Condition                             | Message                                                                                 |
| ------ | ------------------------------------- | --------------------------------------------------------------------------------------- |
| `400`  | `q` missing / empty / whitespace-only | `Search query is required.`                                                             |
| `400`  | trimmed `q` shorter than min (2)      | `Search query must be at least 2 characters.`                                           |
| `400`  | trimmed `q` longer than max (100)     | `Search query must be at most 100 characters.`                                          |
| `401`  | no token / invalid token              | (from `authHandler`) `No token provided, authorization denied.` / `Token is not valid.` |
| `500`  | unexpected error                      | (from `errorHandler`)                                                                   |

**Constants** (defined in the search service):

- `MIN_QUERY_LENGTH = 2`
- `MAX_QUERY_LENGTH = 100`
- `SEARCH_RESULT_LIMIT = 100`

> Why `q` validation lives in the controller and DB logic in the service: matches
> the existing split — controllers validate input and throw `createAppError`
> (see `threadController.createThread`'s required-field check), services own the
> Mongoose query and throw for DB-level failures.

## Data model changes

**None.** The case-insensitive regex approach requires no schema delta and no
index. `Thread` (`src/models/Thread.js`) is unchanged.

> Deferred (out of scope): a `{ title: 'text', content: 'text' }` text index for
> relevance ranking and performance. It would be the migration path if/when the
> dataset outgrows regex scans; it is intentionally **not** added here because it
> changes match semantics (whole-word/stemmed, no partial-word matching) and the
> chosen UX is partial-substring type-ahead.

## Backend changes (files)

New files, mirroring the existing per-resource layering
(`routes → controllers → services`). A standalone search slice keeps this off the
busy thread files.

1. **`src/services/searchService.js`** (new)
   - `export const searchThreads = async (rawQuery) => { … }`
   - Trim `rawQuery`; if empty → throw `createAppError("Search query is required.", 400)`.
   - If `length < MIN_QUERY_LENGTH` → throw `createAppError("Search query must be at least 2 characters.", 400)`.
   - If `length > MAX_QUERY_LENGTH` → throw `createAppError("Search query must be at most 100 characters.", 400)`.
   - Escape regex metacharacters in the trimmed query (e.g. a local `escapeRegex` helper replacing `[.*+?^${}()|[\]\\]`).
   - Build `new RegExp(escaped, "i")` and query:
     ```
     Thread.find({ $or: [ { title: regex }, { content: regex } ] })
       .populate({ path: "author", model: User })
       .populate({ path: "subreddit", model: Subreddit })
       .sort({ createdAt: -1 })
       .limit(SEARCH_RESULT_LIMIT)
     ```
   - Return the threads array. (No catch — let Express 5 forward errors.)

   > Note: validation could equally live in the controller; keep it in the service
   > so the `400` messages are unit-testable at the service layer like the other
   > services. The controller still guards the presence of `q`.

2. **`src/controllers/searchController.js`** (new)
   - `export const search = async (req, res) => { … }`
   - Read `req.query.q`; if undefined/null → throw `createAppError("Search query is required.", 400)`.
   - `const threads = await searchThreads(req.query.q);`
   - Respond `200` with `{ success: true, message: "Search results fetched successfully", data: { threads } }`.

3. **`src/routes/search.js`** (new)
   - `router.get("/", authHandler, search);`
   - `export default router;`

4. **`src/app.js`** (edit)
   - `import searchRoutes from "./routes/search.js";`
   - Mount: `app.use("/api/search", searchRoutes);` alongside the other route mounts.
   - No model import needed (no new model).

## UI changes (frontend)

1. **`src/config/apiConfig.js`** (edit) — add:

   ```js
   export const SEARCH_API = {
     SEARCH: (q) => `/search?q=${encodeURIComponent(q)}`,
   };
   ```

2. **`src/services/searchService.js`** (new) — mirrors `threadService.js`:

   ```js
   export const searchThreads = async (query) => {
     const res = await axiosInstance.get(SEARCH_API.SEARCH(query), {
       headers: getAuthHeaders(),
     });
     return res.data.data.threads; // returns the array
   };
   ```

3. **`src/reducers/searchSlice.js`** (new)
   - State: `{ results: [], query: '', loading: false, error: null }`.
   - Thunk `searchThreadsThunk(query)` → calls `searchThreads(query)`, wrapping errors with `handleApiError` (same pattern as `fetchThreads`).
   - `extraReducers`: `pending` → `loading = true, error = null`; `fulfilled` → `loading = false, results = payload`; `rejected` → `loading = false, error = payload`.
   - Optionally store the active `query` in `fulfilled`/via a reducer for the empty-state message.
   - Register in **`src/store/store.js`**: `search: searchReducer`.

4. **`src/components/Header/Header.jsx`** (edit)
   - Render a search `Form`/`InputGroup` (react-bootstrap) **only when `token` is present**.
   - Controlled local input state; on submit (form `onSubmit` / Enter / search button), if the trimmed value meets the min length, `navigate(\`/search?q=${encodeURIComponent(value)}\`)`.
   - Below min length / blank → do nothing (button disabled or early return).
   - Optional enhancement: debounce (300ms) auto-navigation as the user types. Submit-on-Enter is the canonical, tested behavior; debounce is additive and must not break the explicit submit.

5. **`src/pages/Search/SearchResults.jsx`** (new)
   - Read `q` from `useSearchParams()`.
   - On mount and whenever `q` changes, if `q` is present and valid, `dispatch(searchThreadsThunk(q))`.
   - Read `{ results, loading, error }` from `useSelector(state => state.search)`.
   - Client-side pagination at `itemsPerPage = 5` via `PaginationComponent` and rendering through `ThreadList` (reuse `Home.jsx`'s structure; optionally reuse `FilterSortBar` for newest/most-upvoted client-side sort — optional, not required for v1).
   - States: loading → "Searching…"; error → error message; empty `results` → `No results for "<q>".`; missing/blank `q` → a prompt like "Type a search term to begin."
   - Heading shows the query, e.g. `Search results for "<q>"`.

6. **`src/App.jsx`** (edit) — add route:
   ```jsx
   <Route
     path="/search"
     element={
       <PrivateRoute>
         <SearchResults />
       </PrivateRoute>
     }
   />
   ```

> Vote actions on results reuse the existing `upvoteThreadThunk` / `downvoteThreadThunk`
> wired in `ThreadList`. Those update the `threads` slice; to keep result vote
> counts in sync the page can mirror `Home.jsx`'s reconciliation (look up the
> matching id in `state.threads`) — optional for v1, list as a follow-up.

## Edge cases & error handling

- **Missing / empty / whitespace `q`:** backend `400` `Search query is required.`; header does not navigate; results page shows the "type a search term" prompt instead of calling the API.
- **Too short (`< 2` after trim):** backend `400`; header submit is a no-op/disabled.
- **Too long (`> 100` after trim):** backend `400` `Search query must be at most 100 characters.`.
- **Regex metacharacters** (`.`, `*`, `(`, `[`, `\`, etc.): escaped server-side so they match literally — prevents both "match everything" surprises and ReDoS-style pathological patterns.
- **No matches:** `200` + empty array; UI shows `No results for "<q>".`.
- **Large match set:** capped at `SEARCH_RESULT_LIMIT = 100` server-side; the page paginates the returned set client-side.
- **Unauthenticated:** `authHandler` returns `401` before search runs; `/search` page redirects to `/login` via `PrivateRoute`.
- **Threads with a missing/null populated `subreddit` or `author`:** rendered safely — `ThreadList` already guards with `thread.subreddit?.name || 'unknown'`.
- **Multi-word query** (e.g. `react hooks`): treated as a **single contiguous substring** for v1 (predictable + testable). Per-term AND/OR matching is out of scope.
- **Special characters in URL:** query is `encodeURIComponent`-encoded in both the endpoint builder and header navigation; decoded by Express/React Router on read.

## Out of scope

- Community/subreddit search and a "Communities" results section (epic F1's broader vision; revisit as a follow-up).
- Searching comments, authors, or tags.
- MongoDB `text` index, relevance scoring/ranking, fuzzy matching, typo tolerance, stemming, synonyms.
- Per-term (AND/OR) query parsing, phrase quoting, or boolean operators.
- Server-side pagination / infinite scroll for results (client-side pagination only, mirroring `Home.jsx`).
- Search history, saved searches, autocomplete/suggestions dropdown, and trending searches.
- Filtering results by subreddit/date/vote within the search page beyond the optional reuse of `FilterSortBar`.
- Analytics/telemetry on search usage.

## Test plan

Follow existing conventions: backend uses Vitest + supertest against `app` with
the shared in-memory Mongo (`tests/setup.js`, `fileParallelism: false`, 60s
timeouts); frontend uses Vitest + jsdom + MSW (`tests/setup.js`,
`tests/mocks/handlers.js` + `mockData.js`).

### Backend — unit: `tests/unit/services/searchService.test.js`

- Returns threads matching the query in **title** (case-insensitive).
- Returns threads matching the query in **content** (case-insensitive).
- Returns `[]` when no thread matches.
- **Escapes metacharacters:** seeding threads without a literal `.`, `searchThreads(".")` returns `[]` (does not match all).
- Throws `createAppError(…, 400)` `"Search query is required."` for `""`, `"   "`, `undefined`.
- Throws `createAppError(…, 400)` min-length message for a 1-char query.
- Throws `createAppError(…, 400)` max-length message for a `> 100`-char query.
- Returned threads are populated (`author`, `subreddit` are objects, not ids).
- Respects `SEARCH_RESULT_LIMIT` (seed `> 100` matches, assert length `=== 100`).
- Sorted by `createdAt` descending.

### Backend — unit: `tests/unit/controllers/searchController.test.js`

- Calls the service with `req.query.q` and sends the `200` envelope `{ success, message, data: { threads } }` (service mocked).
- Throws `400` `"Search query is required."` when `req.query.q` is undefined.

### Frontend — unit

- **`tests/unit/reducers/searchSlice.test.js`**
  - `searchThreadsThunk.pending` → `loading true`, `error null`.
  - `searchThreadsThunk.fulfilled` → `loading false`, `results === payload`.
  - `searchThreadsThunk.rejected` → `loading false`, `error === payload`.
- **`tests/unit/components/Header.test.jsx`**
  - Search input renders when a `token` is in store; absent when not.
  - Typing a valid term + submitting navigates to `/search?q=<encoded>` (assert via a mocked `useNavigate` / `MemoryRouter`).
  - Submitting a blank/too-short term does not navigate.
- **`tests/unit/pages/SearchResults.test.jsx`** (MSW-backed)
  - Add a handler for `GET http://localhost:5000/api/search` in `tests/mocks/handlers.js` returning `{ success, message, data: { threads } }` from `mockData.js`.
  - Renders results (a result title appears) for `/search?q=react`.
  - Shows the empty state `No results for "<q>".` when the handler returns an empty `threads` array.
  - Shows the loading state while pending and an error state when the handler responds with an error.
  - Deep-link/reload (`q` present in the URL on mount) triggers a fetch and renders results.

### Mocks

- **`tests/mocks/handlers.js`** — add a `GET /search` handler that echoes a query-appropriate subset (or fixed list) of `mockData` threads in the `{ data: { threads } }` shape; add an override/empty variant for the empty-state test.
