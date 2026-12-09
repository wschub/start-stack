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
| `cli/`                                                       | The `start-stack` command. `cli/variants/firebase/<arch>/` holds the Firebase variant as a _layer_ over each backend |
| `create-start-stack/`                                        | `npm create start-stack` wrapper                                                                                     |

All four backends expose the same HTTP contract ([`docs/list-contract.md`](docs/list-contract.md)). A change
to behaviour usually has to be made in **the four architectures** (and in the Firebase layer).

## Working on a folder

Each folder is its own npm project:

```bash
cd hex-mockup            # or ddd-mockup, clean-mockup, mvc-mockup, front-mockup, cli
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

## Weekly run

`verify`, `cli CI` and `e2e` also run every Monday on `main` (and by hand, from Actions), skipping nothing.
It catches what breaks without anyone touching the code: tests that expire, new dependency advisories, new
versions outside the repository. It adds the integration tests with the clock 1 year ahead and a report of
development dependencies in the run summary (it reports, it does not fail).

The lockfiles of the CLI variants (`cli/variants/*/*/files`, which carry `firebase-admin` and what it brings) are
audited by their own `verify` job with `node tools/audit-variants.mjs` (production, fails on a high advisory;
no install needed). Any change under `cli/variants/` triggers it, and so does the weekly run. A generated
project's own CI repeats this audit, so a vulnerable variant lock turns every new project red on its first push.

If something fails on `main`, one issue per workflow is opened; while it stays open, later failures are added
as comments. Close it once fixed.

**GitHub disables scheduled workflows in a public repository after 60 days without activity**, with no notice:
the run just stops showing up. If the repository has been idle, re-enable them in the Actions tab (or with
`gh workflow enable <file>`).

## Commits and pull requests

- Commit messages follow `type(scope): description` (`feat`, `fix`, `refactor`, `test`, `docs`, `chore`).
  The history is written in Spanish; English is fine for new contributors.
- Keep a pull request focused, with tests that fail without the change. Fill in the pull request template.
- Security problems: do **not** open a public issue, see [SECURITY.md](SECURITY.md).

## License

By contributing you agree that your contribution is licensed under the repository's [LICENSE](LICENSE).
