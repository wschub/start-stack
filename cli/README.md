# start-stack

Scaffold a production-ready Node.js + TypeScript backend (and, optionally, a React or Next.js frontend): pick an
architecture, answer a few questions and get a tested project with the database running and your super
administrator created.

```bash
npx start-stack create my-api
# or
npm create start-stack my-api
```

Requires **Node 24+**; Docker is needed for the database and for the integration tests. No global install is
needed (if you prefer: `npm i -g start-stack`, then `start-stack create my-api`).

## Quick start

```bash
npx start-stack create my-api              # interactive wizard
cd my-api
npm run dev                                # http://localhost:3000/health/ready
```

With a frontend, in one go and without questions:

```bash
npx start-stack create shop -y --architecture clean --frontend react-vite
cd shop/backend && npm run dev             # API on :3000
cd shop/frontend && npm run dev            # web app on :5173
```

With Next.js, use `--auth firebase --frontend next`; the web app is on :3001.

Sign in with the super administrator the wizard created (with `-y` set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in the
environment, or run `npm run admin:create` in the backend). Full walkthrough:
[usage guide](https://github.com/wschub/start-stack/blob/main/docs/en/usage-guide.md) ([en español](https://github.com/wschub/start-stack/blob/main/docs/es/guia-de-uso.md)).

## What a generated project includes

A Node.js + TypeScript API (Express, Prisma, PostgreSQL) with:

- **Authentication**: e-mail and password with a short-lived access token and a rotating refresh token in an
  `HttpOnly` cookie, password recovery, forced password change for users created by an administrator, and a
  public `GET /auth/config` so a frontend knows what the backend supports. Or Firebase ([below](#authentication);
  **the backend and the frontend were each tested only once against a real Firebase project**, see [Set up Firebase](#set-up-firebase)).
- **Roles and permissions** stored in the database and editable at runtime, a protected `SUPER_ADMIN` role, and
  users and roles administration endpoints with a shared list contract (pagination, sorting, filters).
- **[Application settings](#application-settings)** that a super administrator changes without redeploying
  (public registration is **closed by default**).
- Health checks, translated errors (es/en), rate limits, security headers, Docker, CI and Dependabot.
- A test suite (unit, acceptance and integration against a real PostgreSQL) that passes out of the box, and a
  guide inside the project to add your first entity.

| Architecture | Organisation                                                                             |
| ------------ | ---------------------------------------------------------------------------------------- |
| `hexagonal`  | ports and adapters, organised by modules                                                 |
| `ddd`        | bounded contexts, aggregates, value objects, domain events                               |
| `clean`      | entities, use cases, interface adapters, frameworks (dependency rule enforced by a test) |
| `mvc`        | routes, controllers, services, data access (simple layers, no ports)                     |

All four expose the **same HTTP contract**, so you can compare them side by side.

## Commands

| Command                                 | What it does                                                       |
| --------------------------------------- | ------------------------------------------------------------------ |
| `start-stack create <name> [options]`   | Generates a project (wizard or flags)                              |
| `start-stack add module <name> [opts]`  | Adds a complete, tested slice (entity, routes, permissions, tests) |
| `start-stack add pattern <name> [opts]` | Adds an architecture pattern (`outbox`, `cqrs`)                    |
| `start-stack doctor`                    | Read-only check that the manifest and the code agree               |

### `create`

```text
start-stack create <name> [options]

  --architecture <hexagonal|ddd|clean|mvc>   (default: hexagonal)
  --auth <jwt|firebase>                      (default: jwt)
  --frontend <none|react-vite|next>          (default: none), for the --auth you choose; next requires firebase
  --pattern <outbox|cqrs>                    repeatable; cqrs requires outbox, not available with mvc
  --type, --language, --package-manager      other choices; only the default is supported for now
  --no-docker       leave out the Dockerfile and the API container
  --no-git          do not initialise a git repository
  --no-install      do not install dependencies
  --no-database     do not start Postgres or create the super administrator
  -y, --yes         no questions: show the summary and use the defaults for what is not given
  --dry-run         list what would be created and write nothing
```

Without options it asks for everything. Choices that do not exist yet (microservices, other languages,
other frontends…) are shown as "coming soon" and cannot be selected. The "Frontend" step names the authentication you
already chose, for example `React + Vite (Firebase)`. Before writing anything it shows a summary (architecture,
authentication, frontend and patterns) and asks `Generate this project?`; `-y` shows the summary without asking.

After generating, the CLI can: initialise git (first commit before installing, so no hooks run), install the
dependencies, start Postgres with Docker (first free port from 55432), apply the migrations and create the
super administrator. The password is passed through the environment (`ADMIN_EMAIL` and `ADMIN_PASSWORD` with
`-y`), never as an argument.

```bash
npx start-stack create my-api --dry-run                       # see what it would create
npx start-stack create my-api -y --architecture ddd           # no questions
npx start-stack create my-api --pattern outbox --no-docker
```

## Frontend

`--frontend react-vite` (or the "Frontend" step) generates a monorepo: the API in `backend/` and a React 19 +
Vite + TypeScript app in `frontend/` (Tailwind 4, shadcn/ui, TanStack Query and Table, react-router, i18next
es/en, tests with Vitest and MSW). It includes sign-in, registration and password recovery (when the backend
allows them), profile, forced password change, a dashboard, **users**, **roles and permissions** and
**settings** screens, light/dark theme, and menus and routes guarded by permission. Without the option the
project stays flat.

```bash
cd frontend
cp .env.example .env      # already done in a generated project
npm run dev               # http://localhost:5173 (the API must be reachable at VITE_API_URL)
npm run verify            # lint, format, types, tests and build
```

- Root of the generated repository: `.scaffold.json` (the manifest: `apps[0]` is the backend with
  `path: "backend"`, `apps[1]` the frontend), `docker-compose.yml`, the git hooks (`.husky/`, which enter each
  folder), the CI and Dependabot (`.github/`) and a `README` (Spanish and English) that explains the layout.
  Each folder is an independent npm project with its own `package-lock.json` and `npm run verify`.
- `start-stack add module`, `add pattern` and `doctor` are run **from the root**: they read the manifest there
  and work inside `apps[0].path` (inside `backend/` they tell you to go up one level).
- **Variables:** the frontend reads `VITE_API_URL` (default `http://localhost:3000`, baked in at build time:
  never put secrets in `VITE_*`). The backend allows the origin `http://localhost:5173` through `CORS_ORIGINS`:
  add your frontend origin there when you deploy.
- **Cookies:** the refresh token uses `SameSite=Strict` and `Path=/auth`. In production the frontend and the API
  must share a site (same registrable domain), and the Vite proxy (`/api`) does not carry that cookie.
- **With Firebase** (`--auth firebase`) this frontend uses no cookies: the SDK keeps the session. Fill in `FIREBASE_*` in
  `backend/.env` and `VITE_FIREBASE_*` in `frontend/.env`, from the same project; `doctor` warns if something is
  missing or they do not match.

Frontend details: [front-mockup README](https://github.com/wschub/start-stack/blob/main/front-mockup/README.en.md).

`--frontend next` generates the same monorepo with a **Next.js 16** app on `http://localhost:3001`. For now it requires
`--auth firebase`. It has the same screens, but the browser only talks to the Next.js server, which calls the API:

- **Session:** an `HttpOnly` cookie. The API asks Firebase about it on every request, which costs time
  ([figures](https://github.com/wschub/start-stack/blob/main/docs/en/usage-guide.md#session-cookie)).
- **Variables** (`frontend/.env`, read at startup): `API_URL`, `APP_ORIGIN`, `FIREBASE_WEB_*`, `CLIENT_IP_HOPS` and
  `PROXY_SECRET`, which the CLI generates in `backend/.env` and `frontend/.env.local`.
- **Before deploying,** set `CLIENT_IP_HOPS` to the exact number of proxies in front of the web app. With `0`, everyone shares the
  same attempt limits.
- **Tested only once** against a real Firebase, on `localhost` and with the hexagonal architecture: signing in and out, the session
  cookie and forged cookies. Registration and password recovery, only with the Firebase emulator. **Not tested:** a deployment, nor
  an API key restricted to a domain.

More: [usage guide](https://github.com/wschub/start-stack/blob/main/docs/en/usage-guide.md#frontend-nextjs) and
[next-mockup README](https://github.com/wschub/start-stack/blob/main/next-mockup/README.en.md).

## Application settings

A **setting** is a non-secret business option that a super administrator changes at runtime, without
redeploying. The catalogue lives in code; the database (`app_settings`) stores only the values someone changed.

| Setting                     | Type    | Default | Initial value from `.env` |
| --------------------------- | ------- | ------- | ------------------------- |
| `public_registration`       | boolean | `false` | `PUBLIC_REGISTRATION`     |
| `default_registration_role` | role    | none    | —                         |

- **Endpoints:** `GET /settings`, `PATCH /settings/:key` (`{ "value": ... }`) and `DELETE /settings/:key` (back to
  `.env` or the default). Permissions `settings:read` and `settings:manage`; the super administrator gets them.
- **Precedence:** database → `.env` → code default, and every value reports its **source**.
- **Registration is closed by default**: `POST /auth/register` answers `404 REGISTRATION_DISABLED`. Open it in
  the settings screen (the frontend asks for confirmation) or with `PUBLIC_REGISTRATION=true` as the initial value.
- **Default registration role:** a role that new accounts receive. It must be a non-system role with read-only
  permissions (`*:read`); it is validated when saved **and again at registration** (if it no longer qualifies, the
  account is created without a role and a warning is logged).
- **Safety:** a short in-memory cache (`SETTINGS_CACHE_TTL_SECONDS`, 5 s; other instances see a change within one
  TTL). If the database fails and there is no cached value, each setting uses its own `failSafe` (closed for
  registration); it never falls back to `.env`.

## Users, roles and permissions

- **Users** (`/users`): list with the shared contract, create (permission `users:manage`), edit, activate or
  deactivate (`users:update`), assign roles (`roles:assign`). The last active super administrator is protected.
- **Roles** (`/roles`, `/permissions`): create, edit and delete roles with any set of permissions (`roles:manage`);
  system roles are immutable. Permission changes apply immediately because authorisation reads the database,
  not the token.
- **Lists** (`GET /users`, `/roles`, your own modules): `page`, `pageSize`, `sort=field:dir`, `q`, `filter[field]`,
  with a per-resource whitelist and a uniform `{ data, meta }` answer. Reference:
  [list contract](https://github.com/wschub/start-stack/blob/main/docs/list-contract.md).

## Forced password change and `/auth/config`

- With `jwt`, a user created by an administrator (`POST /users`) is born with `mustChangePassword: true`. While
  it is on, only `GET /auth/me`, `POST /auth/password/change`, `POST /auth/refresh` and `POST /auth/logout` work;
  anything else answers `403 PASSWORD_CHANGE_REQUIRED`. Changing the password closes every other session and
  invalidates earlier access tokens.
- `GET /auth/config` (public) returns `{ authProvider, publicRegistration, passwordReset, passwordChange }` so a
  frontend shows only what the backend supports; with Firebase, password reset and change are `false`.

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
  disables the Firebase account. `FIREBASE_CHECK_REVOKED` and `FIREBASE_REQUIRE_EMAIL_VERIFIED` are off by
  default; with the former off, accounts disabled or sessions revoked only in Firebase stay valid for up to 1 h,
  and the API warns about it when it starts in production. Tests use an in-memory identity provider that issues
  tokens: no emulator needed. `SESSION_COOKIE_ENABLED=true` (off by default) also accepts a Firebase session cookie,
  for a front end with its own server
  ([details](https://github.com/wschub/start-stack/blob/main/docs/en/usage-guide.md#session-cookie)). `npm run admin:create`
  creates (or links, by email) the Firebase account and the local super administrator; `create` leaves that step
  for you, because it needs your credentials.

### Set up Firebase

> ⚠️ **Tested once against a real Firebase: this is not a general guarantee.** On 4 December 2026, on `main` after
> the deployment PR and with a disposable Firebase project, 38 checks passed for the Firebase variant:
>
> - `admin:create` and the super administrator signing in with a real ID token.
> - `GET /auth/me` with a valid token, with no token, with something that is not a token and with a tampered
>   signature.
> - Public registration (opening and closing it), creating the account in Firebase and `PATCH /auth/me`.
> - `POST /users` with a password link, setting the password through the link and signing in.
> - Roles and permissions, and the `userId` and `roles` claims in the token.
> - Deactivating a user from the API (rejected immediately, account disabled in Firebase) and reactivating it.
>
> **Not verified against a real Firebase:**
>
> - `FIREBASE_CHECK_REVOKED=true`: it has never been run.
> - With `false`, an account disabled only from the Firebase console: the revocation part was skipped.
> - The protection of the last super administrator (covered by the backend tests).
> - Environment credentials (`FIREBASE_USE_DEFAULT_CREDENTIALS=true`), neither locally nor on Cloud Run.
>
> Everything else in the API is covered only by tests with doubles. What `FIREBASE_CHECK_REVOKED` covers:
> [usage guide](https://github.com/wschub/start-stack/blob/main/docs/en/usage-guide.md#authentication-with-firebase).
>
> **The frontend with Firebase**, tested by hand once on 28 December 2026 (UTC), before 0.2.0, against a test Firebase
> project:
>
> - The administrator signing in.
> - Registration and email verification: the email arrives and its link works.
> - Password recovery, also for an account that never had a password.
> - A user created by an administrator: the link, choosing the password and signing in.
>
> **Not verified in the frontend against a real Firebase:**
>
> - An expired password link.
> - Firebase rejecting a weak password: that project's policy only required 12 characters, which the web app already checks.
> - Password recovery with a restricted API key.
> - The session shared between tabs, the identical answer for an unknown email and resuming a half-finished registration:
>   checked only in a browser against the Firebase Auth emulator.
>
> To try it with your project: [manual test](https://github.com/wschub/start-stack/blob/main/docs/en/firebase-manual-test.md).

1. Create the project in the [Firebase console](https://console.firebase.google.com) (_Add project_).
2. Enable Authentication (_Build → Authentication → Get started_) and turn on your providers under _Sign-in method_
   (at least _Email/Password_).
3. Give the API credentials. **Without one of these two ways it does not start**, in development or production:
   - **Service account (default).** _Project settings → Service accounts → Generate new private key_, then copy from
     the JSON into your `.env`: `FIREBASE_PROJECT_ID` (`project_id`), `FIREBASE_CLIENT_EMAIL` (`client_email`) and
     `FIREBASE_PRIVATE_KEY` (`private_key`, on one line, quoted, with line breaks written as `\n`). The key is
     checked at startup.
   - **Environment credentials (recommended for production on Google Cloud).**
     `FIREBASE_USE_DEFAULT_CREDENTIALS=true`. On Cloud Run, give the service a service account with the _Firebase
     Authentication Admin_ role; locally, `gcloud auth application-default login` and set `FIREBASE_PROJECT_ID`.
     There is no long-lived key to store.
4. `npm run db:migrate && npm run admin:create && npm run dev`.

> ⚠️ **The private key never goes into git.** The generated project ignores `.env` and JSON files named
> `*firebase-adminsdk*.json`, `service-account*.json` or `*serviceAccount*.json` (in `.gitignore` and
> `.dockerignore`). **A file with any other name is not covered:** keep it outside the project.

`start-stack doctor` warns while the variables are still empty in `.env`.

With `--frontend next`, also fill in `FIREBASE_WEB_API_KEY`, `FIREBASE_WEB_AUTH_DOMAIN` and `FIREBASE_WEB_PROJECT_ID` in
`frontend/.env`. With `--frontend react-vite`, fill in `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN` and
`VITE_FIREBASE_PROJECT_ID` in `frontend/.env` (_Project settings → Your apps_, web app of the same project). What each screen
does and the console settings to review:
[usage guide](https://github.com/wschub/start-stack/blob/main/docs/en/usage-guide.md#the-frontend-with-firebase).

The manifest records it as `auth.strategy: "firebase"` (with `rbac` and `customClaims`). `add module`, the
patterns (`outbox`, `cqrs`) and `doctor` work on both variants.

Application settings, the registration guard and the default registration role work the same way with `firebase`
(the registration route requires the Firebase token). Internally the variant is a **layer** over the architecture's template (`variants/firebase/<architecture>/`):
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
Clean and MVC (where the outbox lives in `services/` and `data/`). See the [usage guide](https://github.com/wschub/start-stack/blob/main/docs/en/usage-guide.md#5-patterns) for how to enqueue and subscribe.

`cqrs` adds a separate read model: a `user_summaries` table fed by the outbox, and `GET /users/summaries`.
Writes stay in the transaction of the change; the read model is updated a moment later (eventual
consistency). In DDD it listens to the identity events (`user.registered`, `user.status_changed`), which now
carry the full state. Each pattern declares where it is supported and what it needs: `add pattern` and
`create --pattern` refuse an unsupported combination before writing any file, and `doctor` repeats the checks.

## Checking a project

`start-stack doctor` writes nothing. It reports (exit code 1 on errors) missing or repeated markers, modules
listed in `.scaffold.json` without a folder, added modules that are not in the Prisma schema or not wired in
`src/composition.ts`, and, as warnings, folders missing from the manifest and tables without a migration. It also checks that every
pattern listed in the manifest is still wired. With a frontend it warns when `VITE_API_URL` (`frontend/.env`) does not match the
API's port, or when `CORS_ORIGINS` (`backend/.env`) does not allow the web app's origin.

## Where the templates come from

Each architecture is a reference project in the repository (`hex-mockup`, `ddd-mockup`, `clean-mockup`,
`mvc-mockup`, and `front-mockup` for the frontend) with its own test suite. The CLI copies the files that git
tracks in that project and changes only what has to change: the name, the database name, user and port, the git
hooks and the manifest. A test checks that generating with a mockup's own values gives back exactly that mockup,
except for those known differences.

## Development

Working on the CLI or the templates is covered in [CONTRIBUTING](https://github.com/wschub/start-stack/blob/main/CONTRIBUTING.md). In short:

```bash
cd cli
npm install
npm run verify        # lint, format, types and unit tests
npm run test:e2e      # generates projects and runs their own `verify` (needs Docker; slow)
```

## Limits

`add` supports `module` (create and list; no read-by-id, update or delete, and in DDD no way to extend an
existing context) and `pattern`. More patterns, other languages and databases, and other frontends are not
available yet.

## License

[MIT](https://github.com/wschub/start-stack/blob/main/LICENSE). Issues and ideas: https://github.com/wschub/start-stack/issues.
