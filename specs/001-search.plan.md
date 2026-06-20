# 001 — Thread Search · Implementation Plan

Derived from [`001-search.md`](./001-search.md). Bottom-up vertical slice:
backend (model → service → controller → route → tests) then frontend
(slice → service → component → wire-up → component tests). No data-model change is
needed (case-insensitive `$regex`), so the slice starts at the service layer.

Constants (define and export from the backend search service):
`MIN_QUERY_LENGTH = 2`, `MAX_QUERY_LENGTH = 100`, `SEARCH_RESULT_LIMIT = 100`.

**Verification policy:** the committed automated suite stays at the Vitest/MSW
level (backend unit/integration + frontend unit). Instead of authoring a large
committed Playwright e2e suite, **Claude verifies the finished UI by driving the
Playwright CLI** against the running app — a real-browser smoke pass that replaces
human click-through review. See "Playwright CLI verification" below; it is the
final acceptance step, not a set of per-feature spec files.

---

## Backend (`threadhive-backend/`)

### 1. Model — none

No schema delta. `src/models/Thread.js` is unchanged; regex search needs no
index. (Text index is explicitly deferred — see spec "Data model changes".)

### 2. Service — `src/services/searchService.js` (new)

Mirrors `threadService.fetchAllThreads` (same `.populate(author/subreddit)` +
`.sort({ createdAt: -1 })`).

- `escapeRegex(str)` — local helper, replaces `[.*+?^${}()|[\]\\]` with `\\$&`.
- `searchThreads(rawQuery)`:
  - `const query = (rawQuery ?? "").trim();`
  - `if (!query)` → `throw createAppError("Search query is required.", 400)`.
  - `if (query.length < MIN_QUERY_LENGTH)` → `throw createAppError("Search query must be at least 2 characters.", 400)`.
  - `if (query.length > MAX_QUERY_LENGTH)` → `throw createAppError("Search query must be at most 100 characters.", 400)`.
  - `const regex = new RegExp(escapeRegex(query), "i");`
  - `Thread.find({ $or: [{ title: regex }, { content: regex }] }).populate({ path: "author", model: User }).populate({ path: "subreddit", model: Subreddit }).sort({ createdAt: -1 }).limit(SEARCH_RESULT_LIMIT)`.
  - Return the threads array. No try/catch (Express 5 forwards errors).
- Imports: `Thread`, `User`, `Subreddit` models, `createAppError`.
- Export the three constants for reuse/tests.

### 3. Controller — `src/controllers/searchController.js` (new)

Mirrors `threadController` (no try/catch, `{ success, message, data }` envelope).

- `search(req, res)`:
  - `const { q } = req.query;`
  - `if (q === undefined || q === null)` → `throw createAppError("Search query is required.", 400)` (presence guard; length/empty validation lives in the service).
  - `const threads = await searchThreads(q);`
  - `res.status(200).json({ success: true, message: "Search results fetched successfully", data: { threads } });`

### 4. Route — `src/routes/search.js` (new) + `src/app.js` (edit)

- `src/routes/search.js`: `router.get("/", authHandler, search); export default router;`
  (import `authHandler` from `../middleware/authHandler.js`, `search` from the controller).
- `src/app.js`: add `import searchRoutes from "./routes/search.js";` and mount
  `app.use("/api/search", searchRoutes);` alongside the other `app.use("/api/...")`
  lines (before `app.use(errorHandler)`). No model import needed.

### 5. Backend tests

- `tests/unit/services/searchService.test.js` (new) — seed via in-memory Mongo:
  title match (case-insensitive), content match, `[]` on no match, metacharacter
  escaping (`searchThreads(".")` → `[]` when no literal `.` seeded), `400` for
  `""`/`"   "`/`undefined`, `400` min-length (1 char), `400` max-length (>100),
  populated `author`+`subreddit` objects, `SEARCH_RESULT_LIMIT` (seed >100 →
  length `=== 100`), sorted `createdAt` desc.
- `tests/unit/controllers/searchController.test.js` (new) — service mocked: calls
  service with `req.query.q` and returns `200` envelope `{ data: { threads } }`;
  throws `400 "Search query is required."` when `req.query.q` undefined.
- `tests/integration/search.test.js` (new) — supertest against `app`: `200` +
  `{ data: { threads } }` for a valid `q` with a real token; `400` for missing/
  short/long `q`; `401` with no/invalid token (before search runs). Respect the
  shared in-memory DB + `fileParallelism: false`.

---

## Frontend (`threadhive-frontend/`)

### 6. Endpoint + service

- `src/config/apiConfig.js` (edit) — add:
  ```js
  export const SEARCH_API = {
    SEARCH: (q) => `/search?q=${encodeURIComponent(q)}`,
  };
  ```
- `src/services/searchService.js` (new) — mirror `threadService.js`
  (`getAuthHeaders()` helper + `axiosInstance`):
  ```js
  export const searchThreads = async (query) => {
    const res = await axiosInstance.get(SEARCH_API.SEARCH(query), {
      headers: getAuthHeaders(),
    });
    return res.data.data.threads;
  };
  ```

### 7. Redux slice — `src/reducers/searchSlice.js` (new) + `src/store/store.js` (edit)

- State: `{ results: [], query: "", loading: false, error: null }`.
- `searchThreadsThunk(query)` — `createAsyncThunk("search/searchThreads", ...)`,
  calls `searchThreads(query)`, wraps errors with `handleApiError` (same as
  `fetchThreads`). Pass `query` into the result so `fulfilled` can store it.
- `extraReducers`: `pending` → `loading=true, error=null`; `fulfilled` →
  `loading=false, results=payload(.threads), query=...`; `rejected` →
  `loading=false, error=payload`.
- `src/store/store.js`: import `searchReducer` and add `search: searchReducer`.

### 8. Component — Header search input

- `src/components/Header/Header.jsx` (edit):
  - Add controlled local state `const [searchValue, setSearchValue] = useState("")`.
  - Render a react-bootstrap `Form`/`InputGroup` with input + search button,
    **only when `token` is present** (inside the existing `{token ? (...) }` block).
  - `handleSearchSubmit(e)`: `e.preventDefault()`; `const q = searchValue.trim()`;
    if `q.length >= 2` → `navigate(\`/search?q=${encodeURIComponent(q)}\`)`;
else no-op. Button `disabled`when`searchValue.trim().length < 2`.
  - Submits on Enter (form `onSubmit`) and on the search button. Debounce is an
    optional enhancement, not required.

### 9. Page + wire-up — `src/pages/Search/SearchResults.jsx` (new) + `src/App.jsx` (edit)

- `SearchResults.jsx` (mirror `pages/User/Home.jsx` structure):
  - `const [searchParams] = useSearchParams(); const q = searchParams.get("q")`.
  - `const { results, loading, error } = useSelector((s) => s.search)`.
  - `useEffect`: when `q` present and `q.trim().length >= 2`,
    `dispatch(searchThreadsThunk(q))`; reset `currentPage` to 1. Dep on `q`.
  - Client-side pagination `itemsPerPage = 5` (slice `results`) via
    `PaginationComponent`; render rows through `ThreadList`
    (`threadsToDisplay={currentThreads}`).
  - States: missing/blank `q` → "Type a search term to begin."; loading →
    "Searching…"; error → error message; empty `results` → `No results for "<q>".`;
    heading `Search results for "<q>"`.
- `src/App.jsx` (edit): import `SearchResults`; add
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
  among the other routes (before the `*` catch-all).

### 10. Frontend tests + mocks

- `tests/mocks/handlers.js` (edit) — add `GET http://localhost:5000/api/search`
  returning `{ success, message, data: { threads } }` from `mockData.js`; provide
  an empty-array and an error override for the respective tests.
- `tests/unit/reducers/searchSlice.test.js` (new) — thunk `pending`/`fulfilled`/
  `rejected` reduce to the documented state.
- `tests/unit/components/Header.test.jsx` (new or edit) — input renders with a
  `token` in store, absent without; valid term + submit navigates to
  `/search?q=<encoded>` (mock `useNavigate` / `MemoryRouter`); blank/too-short
  does not navigate.
- `tests/unit/pages/SearchResults.test.jsx` (new, MSW-backed) — renders a result
  title for `/search?q=react`; empty state `No results for "<q>".`; loading and
  error states; deep-link (`q` in URL on mount) triggers fetch + renders.

### 11. Playwright CLI verification (Claude-run, not a committed suite)

Once the UI is wired, **Claude** smoke-verifies it in a real browser via the
Playwright CLI instead of committing e2e spec files. Lightweight setup, no
`webServer`/`globalSetup`/storageState machinery:

- One-time: `npm i -D @playwright/test` + `npx playwright install chromium` in
  `threadhive-frontend/` (dev-only; no config file required).
- Bring the app up manually: backend `npm start` (`PORT=5000`, dev/seeded Mongo —
  run `npm run populate` so "Node.js"/"React"/"CSS" threads + the
  `alice@example.com` / `password123` user exist) and frontend `npm run dev`.
- Verify with the CLI driving Chromium — e.g. a throwaway script under the
  scratchpad run with `npx playwright test <file> --headed` (deleted after), or
  `npx playwright codegen http://localhost:5173/login` for an interactive pass.
  The script logs in once (UI or seeds `localStorage.token`), then checks the
  core flows in one short run:
  - Header search visible when logged in; typing `react` + Enter → URL
    `/search?q=react` and the "React" thread renders; 1-char term doesn't navigate.
  - Deep-link `/search?q=node` renders the "Node.js" thread without retyping;
    `REACT`/`rea` both match (case-insensitive substring).
  - Empty state `No results for "zzzznotarealterm".`; pagination when >5 results.
  - Logged-out visit to `/search?q=react` redirects to `/login`.
- Record the result (pass/fail + any screenshot) in the task notes; the
  verification scripts are **not committed**.

---

## Task checklist

### Backend

- [ ] 1. (model) Confirm no change to `src/models/Thread.js`.
- [ ] 2. (service) `src/services/searchService.js` — `escapeRegex`, `searchThreads`, constants.
- [ ] 3. (controller) `src/controllers/searchController.js` — `search`.
- [ ] 4. (route) `src/routes/search.js` + mount in `src/app.js`.
- [ ] 5. (tests) `tests/unit/services/searchService.test.js`.
- [ ] 6. (tests) `tests/unit/controllers/searchController.test.js`.
- [ ] 7. (tests) `tests/integration/search.test.js`.

### Frontend

- [ ] 8. (endpoint) `SEARCH_API` in `src/config/apiConfig.js`.
- [ ] 9. (service) `src/services/searchService.js` — `searchThreads`.
- [ ] 10. (slice) `src/reducers/searchSlice.js` + register in `src/store/store.js`.
- [ ] 11. (component) Search input in `src/components/Header/Header.jsx`.
- [ ] 12. (page) `src/pages/Search/SearchResults.jsx`.
- [ ] 13. (wire-up) `/search` `PrivateRoute` in `src/App.jsx`.
- [ ] 14. (mocks) `GET /search` handler in `tests/mocks/handlers.js`.
- [ ] 15. (tests) `tests/unit/reducers/searchSlice.test.js`.
- [ ] 16. (tests) `tests/unit/components/Header.test.jsx`.
- [ ] 17. (tests) `tests/unit/pages/SearchResults.test.jsx`.

### Verify

- [ ] 18. `npm test` passes in `threadhive-backend/` and `threadhive-frontend/`.
- [ ] 19. (Playwright CLI) Claude smoke-verifies the live UI in a real browser
      (header search, deep-link results, case-insensitive match, empty state,
      logged-out redirect) — replaces manual review; scripts not committed.
