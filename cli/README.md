# start-stack

Scaffold a production-ready backend: pick an architecture, answer a few questions and get a tested
project, with the database running and your super administrator created.

```bash
npx start-stack create my-api
# or
npm create start-stack my-api
```

No global install is needed. If you prefer a short command: `npm i -g start-stack`, then
`start-stack create my-api`.

## What you get

A Node.js + TypeScript API (Express, Prisma, PostgreSQL) with health checks, e-mail and password sign-in,
rotating refresh tokens, password recovery, dynamic roles and permissions, translated errors (es/en), rate
limits, Docker, CI, Dependabot and a test suite (unit, acceptance and integration) that passes out of the
box. Each project includes a step-by-step guide to add your first entity. Authentication can instead be
delegated to Firebase (see [Authentication](#authentication)).

| Architecture | Organisation                                                                             |
| ------------ | ---------------------------------------------------------------------------------------- |
| `hexagonal`  | ports and adapters, organised by modules                                                 |
| `ddd`        | bounded contexts, aggregates, value objects, domain events                               |
| `clean`      | entities, use cases, interface adapters, frameworks (dependency rule enforced by a test) |
| `mvc`        | routes, controllers, services, data access (simple layers, no ports)                     |

## Usage

```text
start-stack create <name> [options]

  --architecture <hexagonal|ddd|clean|mvc>   (default: hexagonal)
  --auth <jwt|firebase>                      (default: jwt)
  --frontend <none|react-vite>               (default: none)
  --no-docker       leave out the Dockerfile and the API container
  --no-git          do not initialise a git repository
  --no-install      do not install dependencies
  --no-database     do not start Postgres or create the super administrator
  -y, --yes         no questions: use the defaults for what is not given
  --dry-run         list what would be created and write nothing
```

Without options it asks for everything. Choices that do not exist yet (microservices, other languages,
patterns, other frontends…) are shown as "coming soon" and cannot be selected.

After generating, the CLI can: initialise git (first commit before installing, so no hooks run), install
the dependencies, start Postgres with Docker, apply the migrations and create the super administrator
(the password is passed to the project through the environment, never as an argument).

## Frontend

`--frontend react-vite` (or the "Frontend" step) generates a monorepo: the API in `backend/` and a React + Vite

- TypeScript app in `frontend/` (from the `front-mockup` reference). Without it the project stays flat, as before.

* Root of the generated repository: `.scaffold.json` (the manifest: `apps[0]` is the backend with `path: "backend"`,
  `apps[1]` the frontend), `docker-compose.yml`, the git hooks (`.husky/`, which enter each folder), the CI and
  Dependabot (`.github/`, with `working-directory` and `/backend` and `/frontend`) and a `README` that explains
  the layout. Each folder is an independent npm project with its own `package-lock.json` and `npm run verify`.
* `start-stack add module`, `add pattern` and `doctor` are run **from the root**: they read the manifest there
  and work inside the folder in `apps[0].path` (inside `backend/` they tell you to go up one level).
* Defaults: the backend allows the origin `http://localhost:5173` (`CORS_ORIGINS`), the frontend calls
  `VITE_API_URL` (`http://localhost:3000`) and Vite can proxy `/api` to `localhost:3000`.
* **Cookies:** the refresh token uses `SameSite=Strict` and `Path=/auth`. In production the frontend and the API
  must share a site (same registrable domain), and the Vite proxy (`/api`) does not carry that cookie.
* **Temporary limitation:** `--auth firebase` with `--frontend react-vite` fails with a clear message; the
  Firebase login of the frontend is not implemented yet.

## Authentication

The "Authentication" step (or `--auth`) picks how users are identified. It is chosen **when the project is
created**: it changes the template, so there is no `add auth`. `-y` keeps `jwt`.

- **`jwt`** (default): e-mail and password, rotating refresh tokens in an `HttpOnly` cookie, password
  recovery, dynamic roles and permissions.
- **`firebase`**: Firebase Authentication is the identity; **roles and permissions stay in the database**
  and are the only authority (nothing is authorised from the token). The API verifies Firebase ID tokens, has
  `POST /auth/register` (token + profile), `GET /auth/me`, `PATCH /auth/me` and `POST /users` (permission `users:manage`:
  creates the Firebase account and the local user; it generates and returns a password-reset link only when
  the caller is a super administrator, and deletes the Firebase account if saving locally fails); it
  has **no** login, refresh, logout or password recovery (the front end does those with the Firebase SDK).
  Role names travel as custom claims `{ userId, roles }` as a hint for the front end. Deactivating a user
  disables the Firebase account. Variables: `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`,
  `FIREBASE_PRIVATE_KEY` (required in production; `.env.example` ships them empty — you fill in `.env`),
  `FIREBASE_CHECK_REVOKED` and `FIREBASE_REQUIRE_EMAIL_VERIFIED` (both off by default). Tests use an
  in-memory identity provider that issues tokens: no emulator needed. `npm run admin:create` creates (or
  links, by email) the Firebase account and the local super administrator; `create` leaves that step for you,
  because it needs your credentials.

The manifest records it as `auth.strategy: "firebase"` (with `rbac` and `customClaims`). `add module`, the
patterns (`outbox`, `cqrs`) and `doctor` work on both variants.

Internally the variant is a **layer** over the architecture's template (`variants/firebase/<architecture>/`):
replaced, added and deleted files, derived from a generated test project by difference with the `jwt` one:

```bash
npm run derive-variant -- --from /path/to/generated-project --architecture hexagonal
```

Each replaced file stores the hash of the template it came from, and a unit test fails (naming the files)
when a reference project changes without deriving its layer again.

## Choosing an architecture

The wizard shows each description under its option in the "Architecture" question, next to the short hint (not with
`--architecture` or `--yes`).

|               | Hexagonal                                                                                                                                | Clean Architecture                                                                                                               | DDD (modular)                                                                                                                         | Simple layers (MVC)                                                                                |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Idea          | Business logic in the centre; everything external (database, payments, messaging) plugs in as interchangeable pieces                     | Strict concentric layers; every action of the system is an explicit use case ("create order", "approve credit")                  | Code organised by business area, not by technical type, using the business's own vocabulary                                           | Routes call controllers, controllers call services, services talk to the database                  |
| Pros          | Lightweight, easy to test, change provider without touching the business                                                                 | Clear rules on where each thing goes, very maintainable long term, framework independent                                         | Handles complex rules without chaos, each module evolves on its own, clear boundaries                                                 | Fastest to start, fewest files, easy for any developer to follow                                   |
| Cost          | More interfaces than a simple layered project                                                                                            | More files and boilerplate; heavy for small projects                                                                             | Steep learning curve; understand the business before coding                                                                           | Business rules and data access mix in the services; harder to test and change as the project grows |
| Ideal for     | Services with many integrations: a payments service with several gateways, webhooks and idempotency; an API fed by REST, queues and cron | Medium or large applications that will live for years: transactional dashboard, internal ERP or CRM, back office with many flows | Businesses with many rules and distinct areas: full e-commerce (catalogue, orders, payments, shipping), fintech, insurance, logistics | CRUD apps, MVPs, internal tools, admin panels, e.g. a product catalogue or a small booking site    |
| Monolith      | Yes                                                                                                                                      | The best fit                                                                                                                     | Yes, as a modular monolith                                                                                                            | The best fit                                                                                       |
| Microservices | The best fit, because it is lightweight                                                                                                  | Only for the big services; overkill for small ones                                                                               | Yes, each bounded context is a natural candidate                                                                                      | Only for small, simple services                                                                    |

## Adding a module

From the root of a generated project:

```text
start-stack add module <name> [options]

  --entity <name>        singular name of the entity (default: the module name)
  --path <name>          HTTP path of the module (default: the module name); permissions keep the module name
  --field <name:type>    a field, repeatable; types: string, int, boolean, datetime
                         (default: name:string)
  --migrate              also create the Prisma migration (needs the database up)
  --dry-run              list what would change and write nothing
```

It generates a complete, tested slice (entity or aggregate, create and list, permissions
`<name>:read` and `<name>:manage`, schema, controller, routes, Prisma model and repository, error
messages, and unit and acceptance tests) in the layout of the project's architecture: a module in
`hexagonal`, a new bounded context in `ddd`, one piece per layer in `clean`, and a route, controller, service, repository and schema in `mvc`.

It wires the result in by inserting code above the `// start-stack:<name>` comments in
`src/composition.ts`, the messages catalogue and `prisma/schema.prisma`. If a marker is missing, or any
file would be overwritten, it stops before writing anything. It then formats the new code and the Prisma
schema and regenerates the client; without `--migrate` it prints the migration command instead of
running it. The module name is added to `modules` (`contexts` in DDD) in `.scaffold.json`.

## Patterns

Patterns are **optional**: a project generated without `--pattern` (or without picking any in the wizard) has none, and
`.scaffold.json` lists `"patterns": []`. Today there are two: `outbox` and `cqrs` (which requires `outbox`, supported in hexagonal, DDD and Clean).

`start-stack create --pattern outbox` (or the "Patterns" step of the wizard) and `start-stack add pattern outbox
[--migrate] [--dry-run]` apply a pattern: new files, its migration (already written, so no `prisma migrate dev`),
and insertions above the `// start-stack:*` markers, including `src/main.ts`, `src/config/env.ts` and
`.env.example`. The same code serves both paths. `outbox` stores messages in the same transaction as the change
and a worker delivers them later (at-least-once, with backoff; exhausted messages stay in the table). It is a
`messaging` module in hexagonal, `platform/messaging` in DDD and `use-cases/messaging` plus `frameworks/` in
Clean and MVC (where the outbox lives in `services/` and `data/`). See `INSTRUCCIONES.md` for how to enqueue and subscribe.

`cqrs` adds a separate read model: a `user_summaries` table fed by the outbox, and `GET /users/summaries`.
Writes stay in the transaction of the change; the read model is updated a moment later (eventual
consistency). In DDD it listens to the identity events (`user.registered`, `user.status_changed`), which now
carry the full state. Each pattern declares where it is supported and what it needs: `add pattern` and
`create --pattern` refuse an unsupported combination before writing any file, and `doctor` repeats the checks.

## Checking a project

`start-stack doctor` writes nothing. It reports (exit code 1 on errors) missing or repeated markers, modules
listed in `.scaffold.json` without a folder, added modules that are not in the Prisma schema or not wired in
`src/composition.ts`, and, as warnings, folders missing from the manifest and tables without a migration. It also checks that every
pattern listed in the manifest is still wired.

## Where the templates come from

Each architecture is a reference project in this repository (`hex-mockup`, `ddd-mockup`, `clean-mockup`, `mvc-mockup`)
with its own test suite. The CLI copies the files that git tracks in that project and changes only what has
to change: the name, the database name, user and port (the first free port from 55432), the git hooks and
the manifest. A test checks that generating with a mockup's own values gives back exactly that mockup,
except for those known differences.

## Development

```bash
npm install
npm run verify        # lint, format, types and unit tests
npm run test:e2e      # generates the three architectures and runs their own `verify` (needs Docker)
npm run sync-templates && npm run build   # what `npm pack` does (prepack)
```

In the repository the templates are read straight from the mockups; the published package carries a copy
in `templates/`.

## Not yet

The `firebase` authentication variant exists for all four architectures.

`add` only supports `module` (create and list; no read-by-id, update or delete, and in DDD no `--context` to extend an existing context). Publishing to npm is pending.
