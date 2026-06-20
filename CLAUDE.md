# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

ThreadHive is a Reddit-style forum app split into two independently-run packages:

- `threadhive-backend/` — Express 5 + Mongoose REST API (ESM, Node)
- `threadhive-frontend/` — React 19 + Redux Toolkit SPA built with Vite

Both use Vitest for tests. The frontend talks to the backend at `http://localhost:5000/api` (hardcoded in `threadhive-frontend/src/api/axiosInstance.js`), so run the backend on `PORT=5000` for the SPA to work.

## Commands

Run these from inside the respective package directory.

### Backend (`threadhive-backend/`)

- `npm run dev` — start with nodemon (reads `PORT` from `.env`)
- `npm start` — start without watch (`node main.js`)
- `npm test` — run all Vitest tests once (`vitest run`)
- `npx vitest run tests/unit/services/threadService.test.js` — run a single test file
- `npx vitest run -t "name"` — run tests matching a name
- `npm run populate` — seed MongoDB from `src/scripts/seed-data.js`
- `npm run format` — Prettier write

### Frontend (`threadhive-frontend/`)

- `npm run dev` — Vite dev server
- `npm run build` / `npm run preview`
- `npm test` — Vitest (watch); `npm run test:ui`, `npm run test:coverage`
- `npx vitest run tests/unit/components/ThreadCard.test.jsx` — single file
- `npm run lint` — ESLint

## Backend architecture

Strict layered flow, one set of files per resource (thread, comment, subreddit, vote, auth):

```text
routes/ → middleware/authHandler → controllers/ → services/ → models/
```

- **routes/** — wire HTTP verbs to controllers; nearly every route is guarded by `authHandler`. Note route ordering matters: in `routes/threads.js`, `/rephrase` is declared before `/:id` so it isn't swallowed by the param route. Routes are mounted in `src/app.js`.
- **controllers/** — validate input, call a service, send the `{ success, message, data }` envelope. They do **not** wrap in try/catch. Controllers live in `src/controllers/`.
- **services/** — all business logic and Mongoose queries; throw via `createAppError(message, statusCode)`. Services live in `src/services/`.
- **models/** — Mongoose schemas. Vote state lives on the documents themselves: `upvotedBy`/`downvotedBy` arrays of user IDs, with denormalized `upvotes`/`downvotes`/`voteCount` recomputed in `services/voteService.js`'s shared `voteHandler`. Models live in `src/models/`.

**Error handling relies on Express 5's async auto-forwarding.** Async errors thrown anywhere in a handler chain are automatically passed to `middleware/errorHandler.js` (registered last in `app.js`), which reads `err.statusCode` and returns the JSON error envelope. This is why controllers/services throw freely instead of catching. Always use `createAppError` so the right status code propagates.

App wiring is in `src/app.js` (helmet, cors, rate limiter, JSON body limit, route mounting). `main.js` → `server.js` + `db.js` handle startup/DB connect; `app.js` is exported separately so tests can use it without a live server.

### AI integration

`src/utils/aiProvider.js` exposes a single `generateAIContent(prompt)` function. Provider selection is **manual comment/uncomment** — OpenAI and Gemini blocks are both in the file; Gemini is active by default. To switch providers, comment one block and uncomment the other (keys in `.env`: `OPENAI_API_KEY`/`OPENAI_MODEL` or `GEMINI_API_KEY`/`GEMINI_MODEL`). Only `services/threadService.js` consumes it, for thread summaries and text rephrasing.

### Backend tests

`tests/setup.js` spins up an in-memory MongoDB (`mongodb-memory-server`) for the whole suite. `vitest.config.js` sets `fileParallelism: false` and 60s timeouts because of the shared DB — keep that in mind when adding tests. Tests are split into `tests/unit/` (per layer) and `tests/integration/` (supertest against `app`).

## Frontend architecture

React 19 SPA, React Router 7, Redux Toolkit, react-bootstrap.

- **Routing** — `src/App.jsx` defines routes; protected pages are wrapped in `components/PrivateRoute`. Auth state is the `token` in the Redux `auth` slice. Layout (Header/Sidebar/Footer + dark-mode `data-theme` attribute) lives in `App.jsx`.
- **State** — `src/store/store.js` combines slices in `src/reducers/`: `auth`, `threads` (recent list), `selectedThread` (current view), `comments`, `theme` (dark mode), `subreddits`. Async work uses `createAsyncThunk`. localStorage side effects (token/user persistence) are kept **out of reducers** — done inside thunks (see `authSlice.js`).
- **API layer** — `src/services/*` call `axiosInstance` using endpoint builders from `src/config/apiConfig.js`. Auth is attached per-request via a `getAuthHeaders()` helper reading `localStorage.getItem('token')` (not via an axios interceptor).

### Frontend tests

`tests/setup.js` starts an MSW server; request mocks live in `tests/mocks/handlers.js` + `mockData.js`, also pointed at `http://localhost:5000/api`. jsdom environment with globals enabled (`vite.config.js`).

## Adding a feature (vertical slice)

A feature is **not** done in one package — it is a vertical slice that runs all the way from the database to the UI, crossing both `threadhive-backend/` and `threadhive-frontend/`. Build it in this order, mirroring the existing resources (thread/comment/subreddit/vote) at each step rather than inventing new patterns:

**Backend (`threadhive-backend/`)**

1. **model** — `src/models/<Resource>.js`: the Mongoose schema (or new fields on an existing one). Register it in `src/app.js` if it's a brand-new model (see the `import "./models/..."` lines).
2. **service** — `src/services/<resource>Service.js`: all Mongoose queries and business logic. Throw with `createAppError(message, statusCode)`; never catch — let Express 5 forward to `errorHandler`.
3. **controller** — `src/controllers/<resource>Controller.js`: validate input, call the service, return the `{ success, message, data }` envelope.
4. **route** — `src/routes/<resource>.js`: map the HTTP verb to the controller, guard with `authHandler`, and mount the router in `src/app.js`. Watch route ordering (static paths before `/:id`).
5. **tests** — add `tests/unit/{services,controllers}/...` for the new logic and a `tests/integration/<resource>.test.js` supertest flow. Remember the shared in-memory DB and `fileParallelism: false`.

**Frontend (`threadhive-frontend/`)**

6. **endpoint + service** — add the path to `src/config/apiConfig.js`, then a function in `src/services/<resource>Service.js` that calls `axiosInstance` with `getAuthHeaders()` and returns `res.data.data`.
7. **Redux slice** — in `src/reducers/<resource>Slice.js`, add a `createAsyncThunk` that calls the service (keep any localStorage side effects in the thunk, not the reducer) plus its `extraReducers` cases; register the slice in `src/store/store.js` if new.
8. **component** — build/extend the component in `src/components/` or `src/pages/`, wiring it with `useSelector`/`useDispatch`. Add a route in `src/App.jsx` (wrapped in `PrivateRoute` if it requires auth), and add `tests/unit/...` plus an MSW handler in `tests/mocks/handlers.js`.

The slice is only complete when both the backend endpoint and the UI that consumes it are implemented and tested.

## Conventions

- ESM everywhere (`"type": "module"` in both packages).
- Backend responses always use the `{ success, message, data }` shape — match it for new endpoints.
- `.env` is required for the backend; copy `threadhive-backend/.env.example`.
