# front-mockup

> 🇪🇸 [Versión en español](README.md)

Web application in **React + Vite + TypeScript**, the reference frontend of start-stack. Today it is a minimal
skeleton that passes its `verify`; the real application (routes, authentication, user and role screens) comes in
the next phases. `start-stack create <name> --frontend react-vite` generates it in the `frontend/` folder of a
repository that also holds the backend in `backend/`.

## Stack

| Piece   | Choice                                |
| ------- | ------------------------------------- |
| Runtime | Node.js 24 (LTS), ESM                 |
| UI      | React 19                              |
| Build   | Vite 8, TypeScript 6 in `strict` mode |
| Tests   | Vitest, Testing Library and jsdom     |
| Quality | ESLint, Prettier, husky               |

## Getting started

```bash
npm ci
cp .env.example .env     # already done in a generated project
npm run dev              # http://localhost:5173
```

## Scripts

| Script           | What it does                         |
| ---------------- | ------------------------------------ |
| `npm run dev`    | Development server on port 5173      |
| `npm run build`  | Type-checks and builds to `dist/`    |
| `npm test`       | Tests (Vitest)                       |
| `npm run verify` | Lint, format, types, tests and build |

## Environment variables

| Variable       | Default                 | What it is for                          |
| -------------- | ----------------------- | --------------------------------------- |
| `VITE_API_URL` | `http://localhost:3000` | Base URL of the API (no trailing slash) |

By default the backend allows the origin `http://localhost:5173` (`CORS_ORIGINS`).

## Cookies and proxy

The API's refresh token travels in an `HttpOnly` cookie with `SameSite=Strict` and `Path=/auth`:

- **In production the frontend and the API must share a site** (same registrable domain, e.g. `app.example.com`
  and `api.example.com`); with different sites the browser would not send the cookie. `localhost:5173` and
  `localhost:3000` are the same site, which is why it works in development.
- **The Vite proxy** (`VITE_API_URL=/api`, which forwards to `localhost:3000` stripping `/api`) **does not work for
  the session routes**: the cookie is only sent to paths that start with `/auth`, and through the proxy they would be
  `/api/auth`.
