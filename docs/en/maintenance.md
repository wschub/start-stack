# Maintenance notes

Temporary workarounds that must be removed when their cause disappears. Each entry says what it fixes, why it
exists and when to drop it.

## `overrides: { "effect": "^3.22.1" }` in the four backend reference projects

- **What it fixes:** `effect` ≤ 3.22.0 has a ReDoS in `Schema.TemplateLiteral`
  ([GHSA-7589-6fvf-x4pw](https://github.com/advisories/GHSA-7589-6fvf-x4pw), severity high). `npm audit --omit=dev --audit-level=high` fails on it, and so would
  the same audit in any generated project.
- **Why an override:** `effect` reaches the project as `@prisma/client` → `prisma` → `@prisma/config` →
  `effect`, and `@prisma/config` pins `effect` to the exact version `3.20.0` (also in its latest release), so
  updating Prisma does not fix it. Prisma only loads its configuration with `effect` (CLI commands such as
  `prisma generate` and `prisma migrate`), not while serving requests.
- **Where:** `hex-mockup`, `ddd-mockup`, `clean-mockup`, `mvc-mockup` (`package.json`). The CLI copies them
  into generated projects, including the firebase layer.
- **When to remove it:** as soon as a Prisma release ships an `@prisma/config` that no longer pins `effect`
  3.20.0 (or pins a version ≥ 3.22.1). Then: delete only the `effect` entry of `overrides` in the four projects, run
  `npm install`, check `npm ls effect` and `npm audit --omit=dev --audit-level=high`, and refresh the firebase
  layer (`npm run derive-variant` in `cli/`).

## `overrides: { "prisma": { "mysql2": "^3.25.0" } }` in the four backend reference projects

- **What it fixes:** `mysql2` ≤ 3.24.6 allows SQL injection when the MySQL server runs with `NO_BACKSLASH_ESCAPES`
  ([GHSA-f763-mv98-7rv9](https://github.com/advisories/GHSA-f763-mv98-7rv9), CVE-2026-139877, severity high).
  `npm audit --omit=dev --audit-level=high` fails on it, and so does the same audit in any generated project.
- **Why an override:** `prisma` 7.10.1, the latest stable 7.x, pins `mysql2` to the exact version `3.24.4`; version 8 is
  a major upgrade. It is not exploitable here: the templates use PostgreSQL and Prisma only loads `mysql2` for a MySQL
  connection. But it is installed with `--omit=dev` too, because `@prisma/client` declares `prisma` as an optional peer.
- **Where:** `hex-mockup`, `ddd-mockup`, `clean-mockup`, `mvc-mockup` (`package.json`) and the four firebase layers. It
  only affects the `mysql2` that `prisma` asks for, not one a project adds on its own.
- **When to remove it:** when moving to a stable Prisma release that asks for `mysql2` ≥ 3.25.0, probably 7.11.0
  (`npm view prisma@<version> dependencies.mysql2`). Then: delete only the `prisma` entry of `overrides` in the four
  projects, run `npm install`, check `npm ls mysql2` and `npm audit --omit=dev --audit-level=high`, and refresh the
  firebase layer (`npm run derive-variant` in `cli/`).
- **What warns you:** a CLI test (`dev-lockfiles.test.ts`) fails if the override is missing, and also once it is not needed.

## "The `fromJSON` method is deprecated" warning in the API with Firebase

- **What it is:** a console warning when the API asks for its first Google token with a service account. It is not an
  error.
- **Where it comes from:** a dependency. `firebase-admin` 14.5.1 calls `fromJSON` from `google-auth-library` 11.3.4; the
  templates only use `cert()`. It does not appear with environment credentials.
- **What to do:** nothing, and do not silence it. When upgrading `firebase-admin`, check whether it is gone and delete this
  note.

## The frontend's firebase layer

- **What it is:** `cli/variants/firebase/front-react-vite`, the difference between the generated frontend and the one
  that uses Firebase. It keeps hashes of `package.json`, `package-lock.json`, the READMEs, `.env.example`,
  `create-auth-provider.ts` and `tests/setup.ts`: if any of them changes in `front-mockup` (Dependabot included), the
  CLI tests fail.
- **Deriving it again:** generate the frontend into a folder with git, apply the Firebase changes (they can be copied
  from `files/`) and run in `cli/` `node scripts/derive-variant.ts --from <folder> --frontend react-vite`.
- **`@grpc/grpc-js` override:** the `firebase` package brings Firestore, which pins `~1.9.0`, with security advisories.
  Neither frontend uses Firestore; `next-mockup` has the same override. Remove it once `@firebase/firestore` asks for `>= 1.14`.

## The `next-mockup` CSP and updates

- **What it is:** some styles from Radix, sonner and Next.js are allowed by their hash (`next-mockup/src/server/csp.ts`). A
  Dependabot update can change them.
- **Who warns:** the tests of the built web app and the e2e with Chrome. They say which hash is missing or no longer needed.
- **What to do:** look first at which style changed, and then
  [recalculate it](../../next-mockup/README.en.md#recalculating-the-csp-hashes). Never add `unsafe-inline`.

## Dependabot ignores `typescript` major versions

- **What it fixes:** `typescript-eslint` (8.74.0, the latest as of 2 December 2026) requires `typescript` `>=4.8.4 <6.1.0`.
  With TypeScript 7, `npm ci` fails with `ERESOLVE`, and so does every pull request that includes it.
- **Where:** the npm entries of the root `.github/dependabot.yml` and of the four backend templates
  `<mockup>/.github/dependabot.yml`, which end up in generated projects (the CLI also copies the rule into the
  frontend entry). Only the `typescript` major update is ignored.
- **When to remove it:** as soon as `typescript-eslint` supports TypeScript 7
  (`npm view typescript-eslint peerDependencies.typescript`). Then: delete that rule from every
  `dependabot.yml`.
