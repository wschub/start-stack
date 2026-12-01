# front-mockup

> 🇪🇸 [Versión en español](README.md)

Web application in **React + Vite + TypeScript**, the reference frontend of start-stack: sign-in against the API,
permission-protected routes, a dashboard with real numbers, a profile page, light/dark theme and Spanish/English.
`start-stack create <name> --frontend react-vite` generates it in the `frontend/` folder of a repository that also
holds the backend in `backend/`.

## Stack

| Piece          | Choice                                                                 |
| -------------- | ---------------------------------------------------------------------- |
| Runtime        | Node.js 24 (LTS), ESM                                                  |
| UI             | React 19, Tailwind CSS 4, shadcn/ui (Radix), lucide                    |
| Routing        | react-router 7 in library mode, per-route loading (`lazy`)             |
| Data and state | TanStack Query (server), Zustand (session), hand-written typed `fetch` |
| Forms          | react-hook-form + zod                                                  |
| i18n           | i18next: Spanish and English                                           |
| Tests          | Vitest, Testing Library, MSW (API simulated from the contract)         |
| Quality        | ESLint, Prettier, husky                                                |

## Getting started

```bash
npm ci
cp .env.example .env     # already done in a generated project
npm run dev              # http://localhost:5173 (the API must be at VITE_API_URL)
```

To sign in you need a user: the super administrator created by `npm run admin:create` in the backend.

## Scripts

| Script              | What it does                                                            |
| ------------------- | ----------------------------------------------------------------------- |
| `npm run dev`       | Development server on port 5173                                         |
| `npm run build`     | Type-checks and builds to `dist/`                                       |
| `npm test`          | Tests (Vitest, with the API simulated by MSW)                           |
| `npm run verify`    | Lint, format, types, tests and build                                    |
| `npm run ui:update` | Copies the shadcn/ui components again at the version pinned in the lock |
| `npm run ui:check`  | Checks, offline, that no copied component was edited by hand            |

## Environment variables

| Variable       | Default                 | What it is for                          |
| -------------- | ----------------------- | --------------------------------------- |
| `VITE_API_URL` | `http://localhost:3000` | Base URL of the API (no trailing slash) |

They are read at build time (Vite inlines them): changing `VITE_API_URL` requires running `npm run build` again. Do not
put secrets in `VITE_*` variables: they end up in the JavaScript the browser downloads. The backend allows the origin
`http://localhost:5173` by default (`CORS_ORIGINS`); when deploying, add the frontend's origin there.

## Cookies and proxy

The API's refresh token travels in an `HttpOnly` cookie with `SameSite=Strict` and `Path=/auth`; the access token lives
in memory only. Therefore:

- **In production the frontend and the API must share a site** (same registrable domain, e.g. `app.example.com` and
  `api.example.com`); with different sites the browser would not send the cookie. `localhost:5173` and
  `localhost:3000` are the same site, which is why it works in development.
- **The Vite proxy** (`VITE_API_URL=/api`, forwarding to `localhost:3000` and stripping `/api`) **does not work for the
  session routes**: the cookie is only sent to paths starting with `/auth`, and through the proxy they would be `/api/auth`.
- Requests to `/auth/refresh` and `/auth/logout` carry `credentials: "include"` and the `X-CSRF-Protection` header,
  which the backend requires.

## Structure

```text
src/
  app/             shared services (API, authentication, session) and their React context
  components/
    ui/            copied shadcn/ui: do NOT edit (guarded by shadcn.lock.json)
    layout/        sidebar, header, user menu, theme and language switchers
  features/        one folder per feature: auth, dashboard, profile, users, roles
  i18n/            es.ts and en.ts (same keys; a test checks it)
  lib/api/         typed client, normalised errors and the list serializer
  routes/          router.tsx (routes and guards) and nav.ts (menu entries)
tests/             tests; tests/msw/backend.ts is the simulated API
```

## Session and permissions

- `AuthProvider` (`features/auth/auth-provider.ts`) is the interface; today the JWT adapter implements it
  (`adapters/jwt-auth-provider.ts`). When the app opens, the session is renewed silently using the cookie; if several
  requests get a 401 at once they share **a single** renewal (the refresh token rotates on every use).
- The session (user, roles and permissions from `GET /auth/me`) lives in a Zustand store. `useCan()("users:read")`
  hides parts of the UI, and the `RequireAuth`, `RequirePermission` and `RequireRole` guards protect routes. A
  permission is declared in two places that must match: the route (`routes/router.tsx`) and its menu entry
  (`routes/nav.ts`). **Hiding is a convenience; the API is what authorises.**
- Lists are requested with `api.list(path, params)`; the serializer follows `docs/list-contract.md`. The dashboard
  numbers come from `meta.total` of a one-item page, with no new endpoints.

## shadcn/ui

The components are copied into `src/components/ui` with a pinned version of the shadcn CLI (`shadcn.lock.json`, holding
the licence and the SHA-256 of every file). To update: `npm run ui:update` (or `npm run ui:update -- --version X.Y.Z`),
review `git diff` and run `npm run verify`. To add a component, add its name to `components` in the lock and run
`ui:update` again. A test fails if a copied file changes, is extra or is missing, or if a dependency has a disallowed
licence. The shadcn registry imports `cn` from the `cn` package; `ui:update` redirects it to `@/lib/utils` (which
re-exports it) so you can customise it in one place.
