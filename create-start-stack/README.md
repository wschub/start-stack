# create-start-stack

`npm create start-stack` is the short form of [`start-stack`](https://www.npmjs.com/package/start-stack): it scaffolds a
production-ready Node.js + TypeScript backend (Express, Prisma, PostgreSQL), and optionally a React + Vite or Next.js frontend. You
pick an architecture, answer a few questions and get a tested project with authentication, roles and permissions, Docker,
CI and a passing test suite.

```bash
npm create start-stack my-api
# same as
npx start-stack create my-api
```

Anything after the name is passed to `start-stack create`:

```bash
npm create start-stack my-api -- -y --architecture clean --frontend react-vite
```

| Option                                            | Values                                         |
| ------------------------------------------------- | ---------------------------------------------- |
| `--architecture`                                  | `hexagonal` (default), `ddd`, `clean`, `mvc`   |
| `--auth`                                          | `jwt` (default), `firebase`                    |
| `--frontend`                                      | `none` (default), `react-vite`, `next` (only with `--auth firebase`) |
| `--pattern`                                       | `outbox`, `cqrs` (repeatable)                  |
| `--no-docker --no-git --no-install --no-database` | leave that part out                            |
| `-y`, `--yes` / `--dry-run`                       | no questions / only list what would be created |

The `--auth firebase` backend **has been tested only once against a real, disposable Firebase project** (4 December
2026, on `main` after the deployment PR): not a general guarantee. Its frontend was also tested once, by hand
(28 December 2026), except an expired link and the rejection of weak passwords by Firebase. [What was tested and what was
not](https://github.com/wschub/start-stack/blob/main/docs/en/usage-guide.md#authentication-with-firebase).

Requires **Node 24+**; Docker is needed for the database and the integration tests.

## Documentation

- Command reference: [`start-stack` on npm](https://www.npmjs.com/package/start-stack)
- Usage guide: [English](https://github.com/wschub/start-stack/blob/main/docs/en/usage-guide.md) ·
  [Español](https://github.com/wschub/start-stack/blob/main/docs/es/guia-de-uso.md)
- Source and issues: <https://github.com/wschub/start-stack>

## License

MIT
