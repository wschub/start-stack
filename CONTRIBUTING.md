# Contributing to start-stack

Thanks for your interest. This repository is a monorepo: the CLI, the reference projects it generates
from, and the reference frontend. Spanish speakers: [CONTRIBUTING.es.md](CONTRIBUTING.es.md).

## Requirements

- Node 24 (each folder has an `.nvmrc`).
- Docker running: the integration tests and the end-to-end tests start a real PostgreSQL with Testcontainers.

## How the repository fits together

| Folder                                                       | What it is                                                                                                           |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| `hex-mockup/`, `ddd-mockup/`, `clean-mockup/`, `mvc-mockup/` | Reference backends, one per architecture. **They are the templates the CLI copies.**                                 |
| `front-mockup/`                                              | Reference frontend (React + Vite)                                                                                    |
| `next-mockup/`                                               | Reference frontend (Next.js + Firebase). In development: the CLI does not generate it yet                            |
| `cli/`                                                       | The `start-stack` command. `cli/variants/firebase/<arch>/` holds the Firebase variant as a _layer_ over each backend |
| `create-start-stack/`                                        | `npm create start-stack` wrapper                                                                                     |

All four backends expose the same HTTP contract ([`docs/list-contract.md`](docs/list-contract.md)). A change
to behaviour usually has to be made in **the four architectures** (and in the Firebase layer).

## Working on a folder

Each folder is its own npm project:

```bash
cd hex-mockup            # or ddd-mockup, clean-mockup, mvc-mockup, front-mockup, next-mockup, cli
npm ci
npm run verify           # lint + format + types + tests (+ build for the frontend)
```

Git hooks live in `.githooks/` and run the relevant `verify` before each commit (`npm install` sets
`core.hooksPath`). Please do not bypass them.

## Running the CLI from a clone

```bash
cd cli
npm install
npm run build && npm link      # makes the `start-stack` command available on your machine
```

The linked command runs what is compiled in `cli/dist`: **after changing the code or pulling, run
`npm run build` again**. Without linking, run it from any folder with
`node /path/to/start-stack/cli/src/bin.ts <command>`. To try the published-package layout run `npm pack` inside
`cli/` (its `prepack` copies the templates). The usage guide is in [docs/en/usage-guide.md](docs/en/usage-guide.md).

## Things that are easy to get wrong

- **The Firebase variant is derived, not hand-edited.** If you change a backend file that the Firebase layer
  replaces, `cd cli && npm test` fails with a "layer is out of date" message. Re-derive the layer (see
  `cli/scripts/derive-variant.ts`), generate a Firebase project and run its `verify`.
- **Shared docs are copied.** After editing `docs/list-contract.md` run `cd cli && npm run sync-contract-doc`.
- **The CLI generates from committed files.** Untracked files in a mockup are not part of a generated project.
- **End-to-end tests** (`cd cli && npx vitest run --project e2e --no-file-parallelism`) take a long time and a
  lot of disk. In a pull request they only run when it carries the `e2e` label.
  `tests/e2e/browser.test.ts` opens the web app and the API in the installed Chrome, always on free ports, and runs in
  its own job (`e2e · navegador`), which is not part of `e2e-result`. `browser-next.test.ts` does the same with
  `next-mockup` (`e2e · navegador Next.js`).
- **What both frontends share is copied.** Change the original in `front-mockup/` and run
  `node tools/shared-front.mjs`; the list is in `tools/shared-front.json`.

## Weekly run

`verify`, `cli CI` and `e2e` also run every Monday on `main` (and by hand, from Actions), skipping nothing.
It catches what breaks without anyone touching the code: tests that expire, new dependency advisories, new
versions outside the repository. It adds the integration tests with the clock 1 year ahead and a report of
development dependencies in the run summary (it reports, it does not fail).

The lockfiles of the CLI variants (`cli/variants/*/*/files`, which carry `firebase-admin` and what it brings)
and the one in `next-mockup` are audited by their own `verify` job with `node tools/audit-variants.mjs`
(production, fails on a high advisory; no install needed). Any change under `cli/variants/` or `next-mockup/`
triggers it, and so does the weekly run. A generated project's own CI repeats this audit, so a vulnerable
variant lock turns every new project red on its first push.

If something fails on `main`, one issue per workflow is opened; while it stays open, later failures are added
as comments. Close it once fixed.

**GitHub disables scheduled workflows in a public repository after 60 days without activity**, with no notice:
the run just stops showing up. If the repository has been idle, re-enable them in the Actions tab (or with
`gh workflow enable <file>`).

## Publishing

Both packages (`start-stack`, then `create-start-stack`) are published from CI by `.github/workflows/release.yml`,
using npm **trusted publishing** (OIDC): no npm token, no OTP, and npm attaches provenance. A tag `vX.Y.Z` publishes;
running the workflow by hand only does a dry run.

**One-time setup, for each package** (npmjs.com → the package → Settings → Trusted Publisher → GitHub Actions):

| Field                | Value         |
| -------------------- | ------------- |
| Organization or user | `wschub`      |
| Repository           | `start-stack` |
| Workflow filename    | `release.yml` |
| Environment name     | `npm-publish` |

Then, in GitHub → Settings → Environments, create `npm-publish` with **required reviewers** (you approve every
release) and _deployment branches and tags_ limited to the tag pattern `v*.*.*`. Once a real release has gone
through, you can set each package to _Require two-factor authentication and disallow tokens_.

**Releasing**

1. Open a PR that sets the version in `cli/package.json` (and its lockfile) and `create-start-stack/package.json`
   (which must require `start-stack@^X.Y.Z`), and adds the `CHANGELOG.md` entry. Merge it.
2. Wait until `verify`, `cli CI`, `e2e` and `actionlint` are green **on the merge commit in `main`**.
3. Tag that exact commit and push **only that tag**: `git tag -a vX.Y.Z <sha> -m "start-stack X.Y.Z" && git push origin vX.Y.Z`
   (never `--tags`: it would also push every other local tag).
4. The `checks` job verifies that the tag is exactly `vX.Y.Z`, that its commit is in `main`, that both
   `package.json` versions match, that `create-start-stack` requires `^X.Y.Z`, and that those four workflows are green
   for that commit. If anything fails nothing is published (`node tools/release-check.mjs vX.Y.Z` runs the same
   checks locally).
5. Approve the `npm-publish` environment. The job publishes `start-stack`, **waits until npm serves it**
   (`npm view start-stack@X.Y.Z --prefer-online`, up to 5 minutes) and only then publishes `create-start-stack`.
   If the job fails halfway, re-run it: what is already published is skipped.
6. Check it: `latest` of both packages is `X.Y.Z` and a clean `npx create-start-stack@latest` works.

**Dry run** (Actions → release → _Run workflow_, with an existing `vX.Y.Z` tag): runs the same checks and
`npm publish --dry-run` for both packages. It cannot publish: that job has no environment and no `id-token`. It does
not prove the OIDC link either; the first real release does.

The dry run checks out the code **of the tag**, so it only works with tags created after the release tooling
landed (#60): the tag must contain `tools/release-check.mjs` and `tools/wait-for-npm.mjs`. With an older tag
(`v0.1.2` and before) the `checks` job stops at once with a message saying so. Published tags are never moved or
recreated to get around this. Do not push throwaway tags to test either: only an exact `vX.Y.Z` on a commit of
`main` passes the checks.

**Manual fallback** (if CI or trusted publishing is down), from a clean checkout of the tagged commit in `main`:

```bash
rm -rf cli/templates
(cd cli && npm ci && npm publish --otp=<code>)
npm view start-stack@X.Y.Z version --prefer-online      # wait until it prints X.Y.Z
(cd create-start-stack && npm publish --otp=<code>)
```

**Rollback.** A published number cannot be reused, so the way back is always forward:

- Point `latest` back at the good version: `npm dist-tag add start-stack@<good> latest` (same for `create-start-stack`).
- Deprecate the bad one with the reason: `npm deprecate start-stack@<bad> "<reason>; use <good>"`.
- Fix it in a branch and publish the next patch version.
- If only `start-stack` got published and `create-start-stack` did not, nothing is broken: re-run the job.

## Commits and pull requests

- Commit messages follow `type(scope): description` (`feat`, `fix`, `refactor`, `test`, `docs`, `chore`).
  The history is written in Spanish; English is fine for new contributors.
- Keep a pull request focused, with tests that fail without the change. Fill in the pull request template.
- Security problems: do **not** open a public issue, see [SECURITY.md](SECURITY.md).

## License

By contributing you agree that your contribution is licensed under the repository's [LICENSE](LICENSE).
