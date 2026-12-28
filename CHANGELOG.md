# Changelog

Both packages (`start-stack` and `create-start-stack`) are published with the same version number.

## 0.2.0 — not published yet

### Added

- **The React + Vite frontend with Firebase:** `create --auth firebase --frontend react-vite`, with the four architectures.
  Sign-in, registration, email verification, password recovery and users created by an administrator, with the Firebase
  SDK. Changing the password from the profile is not available with Firebase. It has not been tested against a real
  Firebase project yet ([manual test](docs/en/firebase-manual-test.md)).
- **doctor** also checks the frontend's `VITE_FIREBASE_*` variables and warns if the two folders use different Firebase
  projects. It never prints the values.

### Fixed

- The generated CI of projects with a frontend now runs the container smoke test from the root of the repository.

## 0.1.3 — 2026-12-09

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
