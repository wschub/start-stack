# Changelog

Both packages (`start-stack` and `create-start-stack`) are published with the same version number.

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
