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
  3.20.0 (or pins a version ≥ 3.22.1). Then: delete the `overrides` block in the four projects, run
  `npm install`, check `npm ls effect` and `npm audit --omit=dev --audit-level=high`, and refresh the firebase
  layer (`npm run derive-variant` in `cli/`).

## Dependabot ignores `typescript` major versions

- **What it fixes:** `typescript-eslint` (8.74.0, the latest as of 2 December 2026) requires `typescript` `>=4.8.4 <6.1.0`.
  With TypeScript 7, `npm ci` fails with `ERESOLVE`, and so does every pull request that includes it.
- **Where:** the npm entries of the root `.github/dependabot.yml` and of the four backend templates
  `<mockup>/.github/dependabot.yml`, which end up in generated projects (the CLI also copies the rule into the
  frontend entry). Only the `typescript` major update is ignored.
- **When to remove it:** as soon as `typescript-eslint` supports TypeScript 7
  (`npm view typescript-eslint peerDependencies.typescript`). Then: delete that rule from every
  `dependabot.yml`.
