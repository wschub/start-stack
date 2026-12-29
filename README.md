# start-stack

[Español](README.es.md)

Scaffold a production-ready Node.js + TypeScript backend: pick an architecture, answer a few questions and
get a tested project (Express, Prisma, PostgreSQL) with authentication, roles and permissions, Docker, CI and
a passing test suite.

```bash
npx start-stack create my-api
# or
npm create start-stack my-api
```

> **Status:** v0.2. Usage guide: [docs/en/usage-guide.md](docs/en/usage-guide.md). The command reference is in
> [`cli/README.md`](cli/README.md).

> ⚠️ **Firebase (`--auth firebase`): tested once against a real, disposable project (4 December 2026, on `main`
> after the deployment PR).** This is not a general guarantee; `FIREBASE_CHECK_REVOKED=true` and environment
> credentials have not been verified. The frontend with Firebase was tested by hand once against a
> real project (28 December 2026): registration, sign-in, password recovery and users created by an administrator. An expired
> link and the rejection of weak passwords by Firebase were not. [What was tested and what was
> not](docs/en/usage-guide.md#authentication-with-firebase).

## Architectures

| Architecture | Organisation                                                                   |
| ------------ | ------------------------------------------------------------------------------ |
| `hexagonal`  | ports and adapters, organised by modules                                       |
| `ddd`        | bounded contexts, aggregates, value objects, domain events                     |
| `clean`      | entities, use cases, interface adapters, frameworks (dependency rule enforced) |
| `mvc`        | routes, controllers, services, data access (simple layers)                     |

Every architecture exposes the same HTTP contract, so you can compare them side by side.

## What a generated project includes

- Authentication with **JWT** (access token + rotating refresh cookie, password recovery, forced password
  change) or **Firebase**, roles and permissions, and a super administrator.
- **Application settings** editable by the super administrator (public registration is **closed by default**).
- Optional **React + Vite frontend** (`--frontend react-vite`): login, registration, profile, users, roles and
  settings screens.
- Or a **Next.js frontend** (`--frontend next`, only with `--auth firebase` for now): the same screens, with its own server
  and the session in a cookie.
- Docker, a CI workflow, Prisma migrations and a passing test suite (unit, acceptance, integration).

## Commands

- `start-stack create <name>`: generate a project (interactive wizard or flags: `--architecture`, `--auth jwt|firebase`,
  `--frontend react-vite|next`).
- `start-stack add module <name>`: add a complete, tested slice (entity, use cases, routes, permissions,
  Prisma model, tests) in the layout of your architecture.
- `start-stack add pattern outbox`: add the transactional outbox pattern.
- `start-stack doctor`: read-only check that the manifest and the code agree.

The full reference is in [`cli/README.md`](cli/README.md).

## Repository layout

| Folder                | What it is                                                    |
| --------------------- | ------------------------------------------------------------- |
| `cli/`                | the `start-stack` command                                     |
| `create-start-stack/` | thin wrapper so `npm create start-stack` works                |
| `hex-mockup/`         | reference project, hexagonal: the template the CLI copies     |
| `ddd-mockup/`         | reference project, DDD                                        |
| `clean-mockup/`       | reference project, Clean Architecture                         |
| `mvc-mockup/`         | reference project, simple layers (MVC)                        |
| `front-mockup/`       | reference frontend, React + Vite (`--frontend react-vite`)    |
| `next-mockup/`        | reference frontend, Next.js with Firebase (`--frontend next`) |

The reference projects are complete, tested applications. The CLI generates from them, and a "golden"
test checks that what it generates matches them.

## Contributing

Each folder is its own npm project; run `npm run verify` inside it (Docker is needed for the integration
tests). Commits are in Spanish with the style `feat(scope): ...`. Git hooks live in `.githooks/`.
See [CONTRIBUTING.md](CONTRIBUTING.md) and, for security problems, [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
