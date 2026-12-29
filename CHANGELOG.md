# Changelog

Both packages (`start-stack` and `create-start-stack`) are published with the same version number.

## 0.3.0 — 2026-12-29

A Next.js web app for Firebase, and several fixes in generated projects. **Updating the CLI does not change projects you already
generated:** see [Upgrade](#upgrade-to-030) for what to copy, starting with "Security" if your project uses JWT.

### Added

- **Next.js web app** (`--auth firebase --frontend next`), with the four architectures: sign-in, registration, password recovery,
  profile, users, roles and settings. The browser only talks to the Next.js server, the session is a cookie that JavaScript
  cannot read, and every page has a strict content security policy. Set `CLIENT_IP_HOPS` before you deploy it
  ([guide](docs/en/usage-guide.md#frontend-nextjs)). With JWT it does not exist yet.
  - **Tested once against a real Firebase**, on `localhost`, with the hexagonal architecture: signing in from Chrome, reading and
    writing with the session cookie, signing out, signing out on all devices, and 20 forged or damaged cookies, all rejected by the
    API and by the web app. No cookie, token or `PROXY_SECRET` appeared in the logs.
  - **Not tested** against a real Firebase: registration, email verification and password recovery from this web app (only in Chrome
    with the emulator), the other three architectures, and an API key restricted to a domain.
  - **Not tested** at all: a real deployment, so neither its latency nor the number of proxies for `CLIENT_IP_HOPS`.
- With Firebase, the API can also accept a **session cookie**, next to the Bearer token, for a frontend with its own server.
  It is off by default (`SESSION_COOKIE_ENABLED`) and nothing changes for the React frontend. New routes when it is on:
  `POST /auth/session`, `/auth/logout` and `/auth/logout-all`. The cookie is `HttpOnly`, lasts 5 days
  (`SESSION_COOKIE_TTL_SECONDS`), is checked with Firebase on every request, and its writes are protected against CSRF.
  Signing out in one browser does not cancel a stolen copy: `/auth/logout-all` does. That check adds a call to Firebase to
  each request (about 150 ms from a local network). Tested once against a real Firebase, with the hexagonal architecture
  only ([what was tested and what was not](docs/en/usage-guide.md#session-cookie)).
- The API can learn each person's real IP through a frontend that has its own server, with a shared secret (`PROXY_SECRET`,
  empty by default). Without the right secret the forwarded IP is ignored. The Next.js frontend uses it, and nothing changes
  for existing setups ([details](docs/en/usage-guide.md#proxy_secret)).
- With a frontend, `doctor` warns when `VITE_API_URL` points to a port that is not the API's, or when `CORS_ORIGINS` does
  not allow the web app's origin. It compares the project's `.env` files and does not fail.

### Changed

- The wizard's "Frontend" step names the authentication you chose: `React + Vite (JWT)` or `React + Vite (Firebase)`.
  Options that do not exist yet, such as `Next.js (JWT) — coming soon`, are shown but the cursor skips them.
- `create` shows a summary (architecture, authentication, frontend and patterns) before writing anything. Without `-y` it
  then asks `Generate this project?`, also when every option was given as a flag; with `-y` it does not ask.

### Fixed

- **React with Firebase and an API key restricted to your domain:** the browser renewed the ID token without saying which site it
  came from, and Google rejects that when the key is restricted. Signing in worked, but the session could stop working about an
  hour later. The web app now sends its origin (`strict-origin`), and never the path, which can carry a password recovery token.
  Next.js does not renew tokens in the browser and was not affected; it uses the same policy as a precaution. Tested in Chrome with
  a real Firebase: the renewal sends only the origin and works. **Not tested with a restricted key:** that Google accepts the origin
  alone there comes from its documentation.

  **Projects already generated do not get this when you update the CLI.** In `frontend/index.html`, change
  `<meta name="referrer" content="no-referrer" />` to `<meta name="referrer" content="strict-origin" />` and build again. With JWT, or
  with an unrestricted key, there is nothing to do.

- In projects generated with **Firebase**, in the four architectures, the API mixed up a token that is not valid with a failure
  on Google's side. Only the first one is a `401` now, for the Bearer token and for the session cookie:

  | Request                                                                         | Before                | Now   |
  | ------------------------------------------------------------------------------- | --------------------- | ----- |
  | A token shaped like a JWT but cut short                                         | `500`                 | `401` |
  | A valid Bearer token, when Google's public keys cannot be downloaded            | `401 MALFORMED_TOKEN` | `500` |
  | The token of an account deleted in Firebase, with `FIREBASE_CHECK_REVOKED=true` | `500`                 | `401` |

  None of them gave access to anyone. This was already so in 0.1.0.

- The **React** frontend, with JWT and with Firebase, no longer shows the sign-in page when the API or the network fails while
  the page loads. It says that the server is not responding and offers to try again. Only a `401` or a `403` from the API, or
  the identity provider ending the session, takes the person to sign-in.

  **Projects already generated do not get these two fixes when you update the CLI.** To apply them, generate a new project with
  the same options and copy:
  - API with Firebase (the three cases in the table): `firebase-identity-provider.ts`. In `src/modules/auth/infrastructure/identity/`
    (hexagonal), `src/contexts/identity/infrastructure/identity/` (ddd), `src/frameworks/identity/` (clean) or
    `src/lib/identity/` (mvc). In a project from 0.2.0 or earlier, which has no session cookie, copy only the functions
    `translateTokenError`, `isAboutTheToken`, `isReadable` and `isJsonObject`, and call `translateTokenError(error, token)` in
    `verifyIdToken`.
  - React: `session-store.ts`, `session-actions.ts` and `components/guards.tsx`, in `src/features/auth/`, and the
    `auth.unavailable` texts in `src/i18n/locales/en.ts` and `es.ts`.
  - Their tests, because the old ones expect the old behavior: `firebase-identity-provider.test.ts` in the API, and
    `auth-contract.test.tsx` and `session-unavailable.test.tsx` in the frontend.

- In generated projects, with JWT and with Firebase and in the four architectures, changes to roles and account status made
  **at the same time** could break a rule or fail:

  | At the same time                                                            | Before                             | Now                                    |
  | --------------------------------------------------------------------------- | ---------------------------------- | -------------------------------------- |
  | Two super administrators remove each other's role, or deactivate each other | No active super administrator left | One always stays; the other is refused |
  | Several role changes for the same person                                    | Some answered `500`                | All `200`, applied one after another   |
  | Assigning a role while someone deletes it                                   | Could answer `500`                 | The role is gone, with no error        |

  The API now checks and writes in one transaction, with row locks. It takes two people acting in the same instant, so there is
  no 0.2.1 for it. If a project has no super administrator left, `npm run admin:create` creates one.

  **Projects already generated do not get this when you update the CLI.** Generate a new project with the same options and copy
  these files. In a project from 0.2.0 that you have not edited, they can be copied whole:

  | Files                           | hexagonal                                                              | ddd                                                                       | clean                                              | mvc                             |
  | ------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------- | -------------------------------------------------- | ------------------------------- |
  | `super-admin-lock.ts` (new)     | `src/shared/database/`                                                 | `src/contexts/identity/infrastructure/database/`                          | `src/frameworks/database/`                         | `src/lib/database/`             |
  | `prisma-role.repository.ts`     | `src/modules/auth/infrastructure/database/`                            | `src/contexts/identity/infrastructure/database/`                          | `src/frameworks/database/`                         | `src/data/`                     |
  | `prisma-user.repository.ts`     | `src/modules/users/infrastructure/database/`                           | `src/contexts/identity/infrastructure/database/`                          | `src/frameworks/database/`                         | `src/data/`                     |
  | `role.repository.ts`            | `src/modules/auth/domain/repositories/`                                | `src/contexts/identity/domain/repositories/`                              | `src/use-cases/auth/ports/`                        | `src/data/repositories/`        |
  | The use case that assigns roles | `src/modules/auth/application/use-cases/assign-user-roles.use-case.ts` | `src/contexts/identity/application/commands/assign-user-roles.command.ts` | `src/use-cases/auth/assign-user-roles.use-case.ts` | `src/services/roles.service.ts` |

  Copy their tests too: `tests/helpers/role-fakes.ts`, `prisma-role-repository.test.ts` and the new `role-concurrency.test.ts`, in
  `tests/integration/`. If you added the outbox or CQRS pattern, generate the new project with it as well, because it changes
  `prisma-user.repository.ts`.

- In generated projects, with JWT and with Firebase and in the four architectures, saving a user or a role wrote **every column as
  it had been read**. If two people changed different things at the same time, the second change undid the first:

  | At the same time                                                  | Before                                               | Now           |
  | ----------------------------------------------------------------- | ---------------------------------------------------- | ------------- |
  | Editing a person's profile and deactivating them                  | The account could become active again                | Both are kept |
  | Editing a person's profile while they change their password (JWT) | The old password could keep working, not the new one | Both are kept |
  | Renaming a role and removing its permissions                      | The removed permissions could come back              | Both are kept |

  Only the columns that change are saved now. When two people change the **same** field, or the same role's permissions, the last
  one still wins. With the CQRS pattern, the event for the read model carries the user as saved, not as read.

  **Projects already generated do not get this when you update the CLI.** Generate a new project with the same options and copy
  these files, together with the ones of the previous point:

  | Files                                                       | hexagonal                                 | ddd                                        | clean                 | mvc                |
  | ----------------------------------------------------------- | ----------------------------------------- | ------------------------------------------ | --------------------- | ------------------ |
  | `changed-props.ts` (new)                                    | `src/shared/`                             | `src/shared/domain/`                       | `src/entities/rules/` | `src/lib/`         |
  | The user (`user.entity.ts`, or `user.ts` in ddd and clean)  | `src/modules/users/domain/entities/`      | `src/contexts/identity/domain/aggregates/` | `src/entities/`       | `src/data/models/` |
  | `role.ts`                                                   | `src/modules/auth/domain/entities/`       | `src/contexts/identity/domain/aggregates/` | `src/entities/`       | `src/data/models/` |
  | `prisma-user.repository.ts` and `prisma-role.repository.ts` | the same folders as in the previous point | the same                                   | the same              | the same           |

  Their tests are `changed-props.test.ts`, in `tests/unit/`, and `lost-updates.test.ts`, in `tests/integration/`.

- Without an interactive terminal (CI, a pipe, a script) a command that needs an answer ends with exit code 1 and tells
  you to add `-y`. It used to wait forever or stop with a Node.js trace.
- In generated projects, the tests that start the API can no longer reach another program that uses the same port. The
  test API gets its own address on `127.0.0.1` when it starts.
- In generated projects, the tests that check that a password recovery code is stored only as a hash, and that it is never
  in the response, no longer fail by chance when a hash or an id happens to contain the same six digits. The response
  check also finds the code inside a longer value, such as a URL in a header.
- In projects generated with JWT, the tests that check that sign-in and session renewal do not return a hash or a refresh
  token no longer fail by chance. They also searched the signature of the access token, which is random and spells `hash`
  about once in 20,000 times. They now search the rest of the response and the readable part of the token.

### Security

- In projects generated with **JWT**, in the four architectures, opening, renewing and closing sessions, and changing or resetting
  the password, now happen one at a time for each person. Signing out and changing or resetting the password close every session
  they should, whatever else happens at that moment. Projects with Firebase are not affected. We recommend copying it to projects
  already generated.

  **Projects already generated do not get this when you update the CLI.** Generate a new project with the same options and copy
  these files, together with the ones of the two points on simultaneous changes under "Fixed". In a project from 0.2.0 that you have
  not edited, they can be copied whole:

  | Files                                                                                                                  | hexagonal                                    | ddd                                               | clean                                 | mvc                      |
  | ---------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- | ------------------------------------------------- | ------------------------------------- | ------------------------ |
  | `prisma-refresh-token.repository.ts`                                                                                   | `src/modules/auth/infrastructure/database/`  | `src/contexts/identity/infrastructure/database/`  | `src/frameworks/database/`            | `src/data/`              |
  | `refresh-token.repository.ts`                                                                                          | `src/modules/auth/domain/repositories/`      | `src/contexts/identity/domain/repositories/`      | `src/use-cases/auth/ports/`           | `src/data/repositories/` |
  | `user.repository.ts`                                                                                                   | `src/modules/users/domain/repositories/`     | `src/contexts/identity/domain/repositories/`      | `src/use-cases/users/ports/`          | `src/data/repositories/` |
  | `issue-session`, `refresh-session` and `change-password` (`auth.service.ts` in mvc; also `authenticate-user` in clean) | `src/modules/auth/application/use-cases/`    | `src/contexts/identity/application/commands/`     | `src/use-cases/auth/`                 | `src/services/`          |
  | `auth.controller.ts`                                                                                                   | `src/modules/auth/presentation/controllers/` | `src/contexts/identity/presentation/controllers/` | `src/interface-adapters/controllers/` | `src/controllers/`       |

  If you edited any of them, or call `IssueSession` or the token repository from your own code, compare before copying: opening a
  session now needs the user and not only the identifier, and `rotate` replaces `markUsed`.

  Copy their tests too: `tests/helpers/fakes.ts`, `tests/helpers/session-fakes.ts`, the new `session-concurrency.test.ts` in
  `tests/integration/`, and the ones that already existed for these files: `prisma-refresh-token-repository`,
  `prisma-refresh-token-purge`, `purge-expired-tokens`, `session`, `change-password` and `password-reset`. In mvc the last four are
  `auth.service`, `change-password.service` and `password.service`. In ddd, also `event-handlers` and `layers`; in clean, also
  `authenticate-user` and `auth.controller`.

### Upgrade to 0.3.0

Nothing is required to keep using projects already generated, and the CLI does not modify them. To get the fixes, generate a new
project with the same options and copy the files listed in each point, in this order:

1. **With JWT:** the point under "Security", together with the two on simultaneous changes under "Fixed". We recommend it.
2. **With Firebase:** the two points on simultaneous changes and `firebase-identity-provider.ts`, all under "Fixed".
3. **With React and Firebase:** the `referrer` line in `frontend/index.html`, before you restrict the API key.
4. **With React:** the three session files, so that a failure of the API does not look like a sign-out.

There is no command to add Next.js to an existing project: it is chosen when creating it.

## 0.2.0 — 2026-12-28

The React + Vite frontend now works with Firebase. API-only projects are generated as in 0.1.3; with Firebase, only their
README and one test change. The frontend with JWT gets some internal code for this and behaves the same.

### Added

- **The React + Vite frontend with Firebase:** `create --auth firebase --frontend react-vite`, with the four architectures.
  Tested by hand once against a real Firebase test project: the administrator signing in, registration and email
  verification, password recovery (also for an account that never had a password) and a user created by an administrator.
  **Not tested** against a real one: an expired password link, Firebase rejecting a weak password, and a restricted API key
  ([full list](docs/en/usage-guide.md#authentication-with-firebase), [manual test](docs/en/firebase-manual-test.md)).
  - Sign-in, session shared between tabs and sign-out with the Firebase SDK. If the `VITE_FIREBASE_*` variables are missing,
    a screen names them.
  - Registration, which can be resumed if it stops halfway, and email verification when the API requires it.
  - Password recovery with Firebase's email and page. The answer is the same whether or not the account exists.
  - Users created by an administrator have no initial password: a super administrator gets a link, shown only once, for
    the person to choose theirs.
  - Changing the password from the profile is not available with Firebase.
- **doctor** also checks the frontend's `VITE_FIREBASE_*` variables and warns if the two folders use different Firebase
  projects. It never prints the values.
- **Docs:** the frontend with Firebase in the usage guides, and a step-by-step manual test, in English and Spanish.

### Changed

- The generated frontend sends credentials (cookies) to the API only if the authentication provider uses them. With JWT it
  still does; with Firebase it does not, because the API does not allow them through CORS and the browser would block
  every request.
- **Firebase:** a test in the generated backend checks that the password link never reaches the request log.

### Fixed

- The generated CI of projects with a frontend, with JWT too, now runs the container smoke test from the root of the
  repository.

### Upgrade

Nothing to do in existing projects. To get the CI fix, add `working-directory: .` to the container smoke test step in
`.github/workflows/`.

## 0.1.3 — 2026-12-28

First release published from CI with npm trusted publishing (GitHub Actions, OIDC, provenance), instead of by hand.
It also fixes a dependency alert in the backend of every generated project. The commands and the generated source code are
the same as in 0.1.2: only `package.json` and `package-lock.json` change.

### Fixed

- `mysql2` 3.24.4 → 3.27.0 in the four architectures, with JWT and with Firebase
  ([GHSA-f763-mv98-7rv9](https://github.com/advisories/GHSA-f763-mv98-7rv9), high). It comes in through `prisma`, which
  pins the vulnerable version, so new projects carry an override: `"prisma": { "mysql2": "^3.25.0" }`. Nothing was
  exploitable, because the templates use PostgreSQL and Prisma only loads `mysql2` for a MySQL connection. But
  `npm audit --omit=dev --audit-level=high` fails in projects generated with 0.1.2, so their own CI is red.
- **Firebase:** `semver` 7.8.5 → 7.8.6 in the lockfiles
  ([GHSA-rfgr-cjwv-66j6](https://github.com/advisories/GHSA-rfgr-cjwv-66j6), moderate).

### Changed

- Published by `.github/workflows/release.yml` from a `v0.1.3` tag: checks first (tag on `main`, matching versions,
  `verify` / `cli CI` / `e2e` / `actionlint` green for that commit), then a manual approval, then `start-stack`, a wait
  until npm serves it, and `create-start-stack`. Each version page on npm now shows its provenance.
- **create-start-stack** now requires `start-stack@^0.1.3`.

### Upgrade

Projects generated with 0.1.2 or earlier can apply the same override by hand. Add the `prisma` entry to the existing
`overrides` in the backend's `package.json` (`backend/package.json` in projects with a frontend):

```json
"overrides": {
  "prisma": { "mysql2": "^3.25.0" }
}
```

Then, in that folder, run `npm install` and check it with `npm audit --omit=dev --audit-level=high`. Remove the entry once
you move to a stable Prisma release that asks for `mysql2` 3.25.0 or later.

## 0.1.2 — 2026-12-09

Dependency fix for the Firebase variant. No other changes: the generated structure and the commands are the same as 0.1.1.

### Fixed

- **Firebase:** `websocket-driver` 0.8.2 → 0.8.3 in the lockfiles of the four architectures
  ([GHSA-pgmr-8h6h-x8vv](https://github.com/advisories/GHSA-pgmr-8h6h-x8vv),
  [GHSA-mxfr-rg9v-vp3c](https://github.com/advisories/GHSA-mxfr-rg9v-vp3c); both high, server side). It comes in through
  `firebase-admin`; the generated code only loads `firebase-admin/app` and `firebase-admin/auth`, which never load it, so
  nothing was exploitable. But `npm audit --omit=dev --audit-level=high` failed in every new Firebase project, so its
  own CI was red on the first push.

### Changed

- The repository now audits the lockfiles of the CLI variants on every change to them and in the weekly run.
- **create-start-stack** now requires `start-stack@^0.1.2`.

### Upgrade

Existing Firebase projects: `npm update websocket-driver`. JWT projects are not affected.

## 0.1.1 — 2026-12-09

Fixes for projects generated with 0.1.0. No breaking changes: the generated structure and the commands are the same.

### Fixed

- **Firebase:** asking for `ACTIVE` on an account that is already active now re-enables it in Firebase. Before, an account
  disabled in Firebase stayed disabled while the API showed it as active. Applies to the four architectures.
- **Projects with a frontend:** `docker compose down` no longer asks for `--env-file`.
- **Docker Compose:** when the `.env` is missing, the API now says how to pass it, and the guides show `up` with
  `--env-file`.

### Changed

- **Frontend (react-vite):** the identity provider now covers the whole account (sign-in, session, password change and
  recovery) and screens ask for capabilities instead of checking the provider. This prepares a Firebase frontend; the
  JWT behaviour is unchanged.
- **Frontend:** react-router 7 → 8.
- **Tests of generated projects:** the test clock now also reaches `RefreshSession`, and tests that depended on the
  date pass with the clock moved forward (+1 and +3 years).
- **create-start-stack** now requires `start-stack@^0.1.1`.

### Upgrade

Nothing to run on existing projects. New projects get the fixes with `npm create start-stack@latest`.
