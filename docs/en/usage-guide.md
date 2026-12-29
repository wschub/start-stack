# start-stack usage guide

The start-stack commands, in the order you use them. Requires **Node 24+** and, for the database and the
integration tests, **Docker** running. Español: [guía de uso](../es/guia-de-uso.md).

## 1. Getting started

Nothing to install:

```bash
npx start-stack create my-api
# or
npm create start-stack my-api
```

(If you prefer a short command: `npm i -g start-stack`, then `start-stack create my-api`.) To run it from a clone
of the repository, see [CONTRIBUTING.md](../../CONTRIBUTING.md).

## 2. Create a project

Run it in the folder **where you want the project created** (a subfolder with its name is created).

```bash
start-stack create <name> [options]
```

Without options it opens the wizard and asks everything (type, architecture, language, authentication, frontend,
package manager, patterns, Docker, git, install and database). Choices that do not exist yet appear as "coming
soon" and cannot be selected.

The _Frontend_ step says which variant will be generated, based on the authentication you have just chosen. With
Firebase:

```text
○ None (API only)
○ Next.js (Firebase)                  API and web app with its own server, both with Firebase
● React + Vite (Firebase)             API and web app, both with Firebase
○ Angular — coming soon
```

With JWT the option is `React + Vite (JWT)`; `Next.js (JWT)` appears as "coming soon". To switch variants, start again and choose the other authentication.

Before writing anything it shows a summary, "Your project", with the architecture, authentication, frontend and
patterns, and asks `Generate this project?`. If you say no, nothing is created. With `-y` the summary is shown too,
without asking. In CI or in a script, with no interactive terminal, always use `-y`: without it the command ends with an
error.

| Option                                        | Effect                                                                           |
| --------------------------------------------- | -------------------------------------------------------------------------------- |
| `--architecture <hexagonal\|ddd\|clean\|mvc>` | Project architecture (default `hexagonal`)                                       |
| `--auth <jwt\|firebase>`                      | Authentication (default `jwt`); `firebase` in all 4 architectures                |
| `--frontend <none\|react-vite\|next>`         | Adds a web app in `frontend/` (default: none); `next` requires `--auth firebase` |
| `--pattern <outbox\|cqrs>`                    | Adds a pattern; repeatable (`cqrs` requires `outbox`)                            |
| `--no-docker`                                 | No Dockerfile or API container                                                   |
| `--no-git`                                    | Does not initialise git                                                          |
| `--no-install`                                | Does not install dependencies                                                    |
| `--no-database`                               | Does not start Postgres or create the super administrator                        |
| `-y`, `--yes`                                 | No questions: shows the summary and uses the defaults for what is not given      |
| `--dry-run`                                   | Lists what it would create and writes nothing                                    |

Examples:

```bash
start-stack create product-shop                              # wizard
start-stack create product-shop -y --architecture ddd        # no questions
start-stack create product-shop --dry-run                    # just see what it would create
start-stack create shop -y --architecture clean --frontend react-vite
start-stack create shop -y --auth firebase --frontend next
```

With Docker, the wizard can start Postgres (first free port from 55432), apply the migrations and create the super
administrator. The password reaches the project through the environment (`ADMIN_EMAIL` and `ADMIN_PASSWORD` with
`-y`), never as an argument.

### What a generated project includes

- Authentication (JWT with a rotating refresh cookie, or Firebase), password recovery, a **forced password change**
  for users an administrator creates, and a public `GET /auth/config` so a frontend knows what the backend supports.
- Dynamic **roles and permissions**, a protected `SUPER_ADMIN`, and **users** and **roles** endpoints with the shared
  [list contract](../list-contract.md) (pagination, sorting, filters).
- **Application settings** (section 7): **public registration is closed by default**.
- Translated errors (es/en), rate limits, Docker, CI, Dependabot, and unit, acceptance and real-PostgreSQL
  integration tests.

### Frontend (React + Vite)

`--frontend react-vite` (or the wizard's "Frontend" step) generates a monorepo: the API in `backend/` and a React +
Vite + TypeScript app in `frontend/` (from the `front-mockup` reference). It has sign-in, registration and password
recovery (when the backend allows them), profile, forced password change, a dashboard, **users**, **roles and
permissions** and **settings** screens, light/dark theme, Spanish/English, and menus and routes guarded by
permission. Without the option the project is flat.

```bash
start-stack create shop --frontend react-vite
cd shop/backend  && npm run dev      # API on :3000
cd shop/frontend && npm run dev      # web on :5173
cd shop/frontend && npm run verify   # lint + format + types + tests + build
```

- Root of the generated repository: `.scaffold.json` (the manifest: `apps[0]` is the backend with
  `path: "backend"`, `apps[1]` the frontend), `docker-compose.yml`, the git hooks (`.husky/`, which enter each
  folder), the CI and Dependabot (`.github/`) and a `README` (es/en) explaining the layout. Each folder is an
  independent npm project with its own `package-lock.json` and `npm run verify`.
- `add module`, `add pattern` and `doctor` run **from the root**: they read the manifest there and work in
  `apps[0].path` (inside `backend/` they tell you to go up one level).
- **Variables:** the frontend reads `VITE_API_URL` (`http://localhost:3000` by default; baked in at build time: no
  secrets in `VITE_*`). The backend allows the origin `http://localhost:5173` (`CORS_ORIGINS`): add your
  frontend's origin there when you deploy (see [Deployment](#9-deployment)).
- **Cookies:** the refresh token uses `SameSite=Strict` and `Path=/auth`. In production the frontend and the API must
  share a site (same registrable domain), and the Vite proxy (`/api`) does not carry that cookie.
- **With Firebase** (`--auth firebase`) this frontend uses no cookies: the SDK keeps the session. Fill in `FIREBASE_*` in
  `backend/.env` and `VITE_FIREBASE_*` in `frontend/.env`, from the same project; `doctor` warns if something is missing
  or they do not match.

Frontend details: [front-mockup/README.en.md](https://github.com/wschub/start-stack/blob/main/front-mockup/README.en.md).

### Frontend (Next.js)

`--frontend next` generates the same monorepo with a **Next.js 16** (App Router) web app in `frontend/`. For now it only exists
with Firebase, in the four architectures.

```bash
start-stack create shop --auth firebase --frontend next
cd shop/backend  && npm run dev      # API on :3000
cd shop/frontend && npm run dev      # web on :3001
cd shop/frontend && npm run verify   # lint, format, types, tests, build and tests of the built app
```

It has the same screens as the React one: sign-in, registration, password recovery, dashboard, profile, users, roles and
settings. What changes is who talks to the API:

|                       | React + Vite                                      | Next.js                                                   |
| --------------------- | ------------------------------------------------- | --------------------------------------------------------- |
| Who calls the API     | The browser                                       | The Next.js server; the browser does not know its address |
| Session with Firebase | ID token, kept by the SDK in the browser          | `__session` cookie, which JavaScript cannot read          |
| Configuration         | `VITE_*`, baked in at build time                  | Read at startup: one build works for any environment      |
| Cost of each request  | The API verifies the token without a network call | The API asks Firebase ([figures](#session-cookie))        |
| Deployment            | Static files                                      | One more Node server                                      |

**Variables in `frontend/.env`.** None of them has the `NEXT_PUBLIC_` prefix:

| Variable         | What it is                                                                                                   |
| ---------------- | ------------------------------------------------------------------------------------------------------------ |
| `API_URL`        | Address of the API, as seen from the Next.js server                                                          |
| `APP_ORIGIN`     | Public address of the web app, with no trailing slash. It must be in the API's `CORS_ORIGINS`                |
| `FIREBASE_WEB_*` | `API_KEY`, `AUTH_DOMAIN` and `PROJECT_ID` of the web app, from the same project as the API                   |
| `CLIENT_IP_HOPS` | How many proxies are in front of the web app. It starts at `0`: [change it when you deploy](#client_ip_hops) |
| `PROXY_SECRET`   | The same as in the API. The CLI generates one and writes it to `backend/.env` and `frontend/.env.local`      |

The CLI sets `SESSION_COOKIE_ENABLED=true` in the API. Only the Firebase values are missing, and `doctor` warns about the empty
ones. If a variable is wrong, the server does not start and says which one, without showing its value.

**Content security policy (CSP).** The browser only runs the web app's own scripts and only connects to it and to Firebase. Before
adding anything from another site:

- A font, an image, an external service or Google sign-in **is blocked** until you add its address in `src/server/csp.ts`.
- `npm run dev` uses a weaker policy: check your changes with `npm run build` and `npm start`.
- Some styles are allowed by their hash. If a test fails after updating a library, it tells you the new one; the
  [web app's README](https://github.com/wschub/start-stack/blob/main/next-mockup/README.en.md#recalculating-the-csp-hashes) explains how
  to change it.
- It does not protect you from a malicious dependency or limit where links lead.

**Docker.** `docker compose --env-file backend/.env --profile app up --build` starts Postgres, the API and the web app. No `.env`
goes into the web image: the configuration is given when the container starts.

Web app details: [next-mockup/README.en.md](https://github.com/wschub/start-stack/blob/main/next-mockup/README.en.md).

### Authentication with Firebase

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
> Everything else in the API is covered only by tests with an in-memory identity provider and a faked SDK.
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
> **The Next.js web app with Firebase**, tested once on 29 December 2026 (UTC), before 0.3.0, against a test Firebase project, on
> `localhost` and with the hexagonal architecture:
>
> - Signing in from Chrome, reading and writing with the cookie, signing out and signing out on all devices.
> - 20 forged or damaged cookies: signature, content or header changed, signed with another key, empty and garbage. The API and the
>   web app rejected all of them.
> - No cookie, token or `PROXY_SECRET` appeared in the logs.
> - With React: signing in and renewing the token from Chrome, sending only the origin.
>
> **Not verified with Next.js against a real Firebase:**
>
> - Registration, email verification and password recovery: only in Chrome with the emulator.
> - The `ddd`, `clean` and `mvc` architectures.
> - An API key restricted to a domain, nor with React.
> - A deployment: neither the latency nor the value of `CLIENT_IP_HOPS`.
>
> To try it with your project: [manual test](firebase-manual-test.md).

With `--auth firebase` (or the wizard's "Authentication" step) identity is handled by Firebase and roles and
permissions stay in the database, which is the authority. It is chosen **at creation**: there is no `add auth`. `-y`
keeps `jwt`.

```bash
start-stack create shop --auth firebase
```

- Endpoints: `POST /auth/register` (ID token plus profile), `GET /auth/me`, `PATCH /auth/me` and `POST /users`
  (permission `users:manage`; it generates and returns a reset link only when the creator is a super administrator,
  and deletes the Firebase account if the local save fails). There is no `login`, `refresh`, `logout` or password
  recovery: the frontend does them with the Firebase SDK.
- `JWT_*` and the refresh cookie disappear. Optional and off: `FIREBASE_CHECK_REVOKED`,
  `FIREBASE_REQUIRE_EMAIL_VERIFIED` and `SESSION_COOKIE_ENABLED` ([session cookie](#session-cookie)).
- The wizard does not create the super administrator (it needs your credentials): set up Firebase (below) and run
  `npm run admin:create`. If the email already exists in Firebase, that account is linked.
- For the frontend: sign-in and registration with the Firebase SDK; password reset with `sendPasswordResetEmail`;
  after a role change, `getIdToken(true)` to refresh the `{ userId, roles }` claims (the API authorises against the
  database and does not need them).
- Available in `hexagonal`, `ddd`, `clean` and `mvc`. `doctor`, `add module` and the patterns work the same.
  Application settings, the registration guard and the default registration role work the same way (the
  registration route requires the Firebase token).

#### Set up Firebase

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

#### The frontend with Firebase

This is for React + Vite. For the other web app, see [Frontend (Next.js)](#frontend-nextjs).

```bash
start-stack create shop --auth firebase --frontend react-vite
```

It works with the four architectures. Besides the API credentials in `backend/.env`, fill in `VITE_FIREBASE_API_KEY`,
`VITE_FIREBASE_AUTH_DOMAIN` and `VITE_FIREBASE_PROJECT_ID` in `frontend/.env` (_Project settings → Your apps_, web app of
the **same project**). They are not secrets, but the service account key is: it never goes in the frontend.

| Screen                    | What it does with Firebase                                                                                                                             |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Sign-in                   | With the SDK. The session lives in the browser, survives a reload and is shared between tabs; the API gets the ID token in `Authorization`             |
| Registration              | If `PUBLIC_REGISTRATION` allows it. Creates the Firebase account and the API user; if it stops halfway, repeating it with the same password resumes it |
| Email verification        | Only with `FIREBASE_REQUIRE_EMAIL_VERIFIED=true`: Firebase sends the email and the web app waits for the link to be opened                             |
| Password recovery         | Firebase sends the email and serves the page to choose the new one. The answer is the same whether or not the account exists                           |
| User created by an admin  | No password. A super administrator sees a link **only once** for the person to choose theirs; it expires, and then "Forgot your password?" works       |
| Change password (profile) | Not available                                                                                                                                          |

In the Firebase console, _Authentication → Settings_, set the password policy to at least 12 characters (the default is 6,
and the web app cannot impose its own on someone calling Firebase directly) and keep email enumeration protection on.

#### Session cookie

`SESSION_COOKIE_ENABLED=true` makes the API accept a Firebase session cookie **as well as** the Bearer token. It is for a
frontend with its own server, such as Next.js: with `--frontend next` it is already `true`. With React + Vite leave it at `false`.

- `POST /auth/session` exchanges the ID token of a sign-in less than 5 minutes old for the `__session` cookie (`HttpOnly`,
  `SameSite=Lax`, `Secure` in production). It lasts `SESSION_COOKIE_TTL_SECONDS`: 5 days by default, from 5 minutes to 14
  days, with no renewal.
- Every write with the cookie requires the `X-CSRF-Protection` header and an origin from `CORS_ORIGINS`.
- Every request with the cookie asks Firebase whether the session is still valid, whatever `FIREBASE_CHECK_REVOKED` says.
- The service account needs the `firebaseauth.users.createSession` permission, included in the
  [_Firebase Authentication Admin_](https://docs.cloud.google.com/iam/docs/roles-permissions/firebaseauth) role.

> ⚠️ **A stolen cookie works until it expires.** `POST /auth/logout` only deletes the one in that browser. To cancel it, end
> the session on every device (`POST /auth/logout-all`) or deactivate the user.
>
> `logout-all` does not cancel the **ID tokens** already issued if `FIREBASE_CHECK_REVOKED=false`: they stay valid as Bearer
> for up to 1 h, though they cannot open another session.

**How long it takes.** Measured from a local network against a real Firebase, with 20 `GET /auth/me` requests of each kind:

| Identified by | Median | Mean   | 95th percentile |
| ------------- | ------ | ------ | --------------- |
| Bearer        | 10 ms  | 16 ms  | 35 ms           |
| Cookie        | 159 ms | 217 ms | 482 ms          |

The ID token is verified inside the API, with Google's public keys in memory. The cookie also needs a call to Firebase on
every request, which is what allows a revoked session to be rejected at once. From a deployed server the figures will
differ: measure them there.

> ⚠️ **Tested once against a real Firebase: this is not a general guarantee.** On 28 December 2026, with a Firebase test
> project and the **hexagonal** architecture, all 22 cases passed:
>
> - Creating the cookie, its attributes, the recent sign-in and the attempt limit.
> - Using it to read and write, with and without permission; the CSRF protection; the Bearer token taking precedence over
>   the cookie; tampered cookies and swapped tokens; and that no GET changes anything.
> - That it stops working when the user is deactivated, their password changes, the account is disabled in Firebase,
>   `logout-all` is used or it expires; and that a copy keeps working after `logout`.
> - With the cookie off, the same answers as 0.2.0 with Bearer.
>
> **Not verified against a real Firebase:**
>
> - The `ddd`, `clean` and `mvc` architectures: they are covered by their own tests, with an in-memory identity provider.
> - A service account without `firebaseauth.users.createSession`. An automated test simulates that answer from Google: the
>   API replies with a generic 500, without a cookie, and the reason stays only in the log.
> - Latency from a deployed server.
>
> To try it with your project: [manual test, section 6](firebase-manual-test.md#6-session-cookie).

The generated project's `README.en.md` has the routes, the errors and the details.

**With Next.js** keep in mind:

- **Latency and quotas:** every request with a cookie is a call to Firebase. A page that needs several pieces of data makes
  several: the home page, up to five, and it takes about 300 ms with the figures above. With heavy traffic, review the
  [Firebase Authentication quotas](https://firebase.google.com/docs/auth/limits).
- **Several projects on `localhost`:** cookies ignore ports and are all called `__session`, so signing in to one project signs
  you out of the other. Use a private window or a different name for each, such as `a.localhost`.
- **Forged signatures:** the Firebase emulator issues unsigned cookies. That a forged signature is rejected can only be
  checked against a real Firebase. The API and the Next.js web app passed that test [once](#authentication-with-firebase).

#### `FIREBASE_CHECK_REVOKED`: what each value covers

Deactivating users from the API (setting them to `INACTIVE`) is immediate with both values: the API looks the user
up in the database on every request. The variable decides what happens with changes made **only in Firebase**
(console, Admin SDK or another service). With `true`, a user deactivated from the API gets `401` instead of `403`
because the Firebase account is disabled and the token is rejected before the database is read:

| Case                          | `false` (default)                                         | `true`                                             |
| ----------------------------- | --------------------------------------------------------- | -------------------------------------------------- |
| User deactivated from the API | Rejected immediately (`403 ACCOUNT_INACTIVE`)             | Rejected immediately (`401 INVALID_TOKEN`)         |
| Account disabled in Firebase  | ID tokens already issued stay valid for up to 1 h         | Rejected on the next request (`401 INVALID_TOKEN`) |
| Sessions revoked in Firebase  | ID tokens already issued stay valid for up to 1 h         | Rejected on the next request (`401 INVALID_TOKEN`) |
| Cost                          | The token is verified without checking the account status | One call to Firebase on every request with a token |

With `false`, the API logs a warning when it starts in production: `FIREBASE_CHECK_REVOKED is false: accounts
disabled or sessions revoked in Firebase stay valid for up to 1 h; deactivating users from the API is immediate`.

> ⚠️ **`FIREBASE_CHECK_REVOKED=true` has not been verified against a real Firebase yet.** What the table says about
> `true` is the SDK behaviour, covered only by tests with doubles.

## 3. Start the project

```bash
cd product-shop
npm run dev                    # server with reload
```

Then open `http://localhost:3000/health/ready`. If the super administrator was not created in the wizard:
`npm run admin:create`.

Other commands of the generated project:

```bash
npm run verify                 # lint + format + types + all tests (integration needs Docker)
npm run test:unit | test:acceptance | test:integration
docker compose up -d           # the database only
```

## 4. Add a module

Run it at the root of the generated project (where `.scaffold.json` is).

```bash
start-stack add module <name> [options]
```

| Option                | Effect                                                                                                      |
| --------------------- | ----------------------------------------------------------------------------------------------------------- |
| `--entity <name>`     | Singular name of the entity (default: the module's)                                                         |
| `--path <name>`       | HTTP path of the module, without a slash (default: the module name). Permissions keep using the module name |
| `--field <name:type>` | A field; repeatable. Types: `string`, `int`, `boolean`, `datetime`. Default `name:string`                   |
| `--migrate`           | Also creates the Prisma migration (needs the database up)                                                   |
| `--dry-run`           | Lists what would change and writes nothing                                                                  |

Example:

```bash
start-stack add module catalog --entity product --path products \
  --field name --field priceCents:int --field active:boolean --migrate
```

What it does, by architecture:

- **hexagonal:** a module in `src/modules/<name>/` with its four layers.
- **ddd:** a new context in `src/contexts/<name>/`, with an aggregate and a `<entity>.created` event.
- **clean:** one piece in each layer (`entities`, `use-cases`, `interface-adapters`, `frameworks`).
- **mvc:** a repository (`data/`), a service (`services/`), a controller, a route and its schema.

It generates create and list, the `<name>:read` and `<name>:manage` permissions, the Prisma model and repository,
error messages (es and en) and tests (unit, acceptance and integration with a real Postgres). It wires the result in
by inserting code above the `// start-stack:<marker>` comments in `src/composition.ts`, the messages catalogue and
`prisma/schema.prisma`: **do not delete or move those comments**. If one is missing, or a file already exists, it
stops without writing anything.

After the command:

1. Without `--migrate`, run the migration it prints: `npx prisma migrate dev --name add_<name>` (database up).
   **Until the migration exists, `npm run verify` fails**: the module's integration test needs its table.
2. Assign the new permissions to a role (the super administrator receives them automatically).
3. `npm run verify`.

## 5. Patterns

A pattern is an architecture piece added to a project in one go: new files, its migration and the wiring it needs.
It is chosen when creating the project (the wizard's "Patterns" step or `--pattern`) or later with:

```bash
start-stack add pattern <name> [--migrate] [--dry-run]
```

`--migrate` applies the migration (`npm run db:migrate`, database up); without it the command prints that step. The
pattern's migration is already written: you do not need `prisma migrate dev`.

### Outbox

**What it solves.** Saving a change and announcing it are two writes: if the process dies between them, the
announcement is lost. With the outbox the message is stored **in the same transaction** as the change, in the
`outbox_messages` table, and a worker delivers it later. It is the basis for queues, notifications and reliable
reactions (for example "payment confirmed → update stock and notify the customer").

**What it guarantees.** _At-least-once_ delivery: a message may arrive twice, so consumers must ignore ones they
already processed (each message carries a stable `id`). A failed delivery is retried with growing waits; after
`OUTBOX_MAX_ATTEMPTS` attempts it is marked in the table (`failedAt`, `lastError`), not deleted. Several API
instances can run the worker at once without delivering the same message twice.

| Architecture | Where it lives                                   | How it is used                                                                                         |
| ------------ | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| hexagonal    | `src/modules/messaging/`                         | The use case calls `outbox.enqueue(...)` inside `unitOfWork.run(...)`                                  |
| clean        | `src/use-cases/messaging/` and `src/frameworks/` | Same as hexagonal                                                                                      |
| mvc          | `src/services/messaging/` and `src/data/`        | The service enqueues with `unitOfWork.run`; no ports: the interfaces are types in `src/lib/messaging/` |
| ddd          | `src/platform/messaging/`                        | An aggregate's domain events are written to the outbox when it is saved, in the same transaction       |

The worker starts in `src/main.ts` and is configured with:

| Variable                  | Default | Purpose                                                 |
| ------------------------- | ------- | ------------------------------------------------------- |
| `OUTBOX_WORKER`           | `true`  | Turn it off on instances that must not deliver messages |
| `OUTBOX_POLL_INTERVAL_MS` | `2000`  | How often it looks for pending messages                 |
| `OUTBOX_BATCH_SIZE`       | `50`    | How many it takes per round                             |
| `OUTBOX_MAX_ATTEMPTS`     | `10`    | Attempts before giving up                               |

**Usage** (in `src/composition.ts`, where the pattern left `unitOfWork` and `messageBroker`):

```ts
// Enqueue together with the change (hexagonal, clean and mvc)
await unitOfWork.run(async ({ outbox, orders }) => {
  await orders.add(order);
  await outbox.enqueue({ topic: "order.paid", payload: { orderId: order.publicId } });
});

// React (handlers must tolerate duplicates: use message.id)
messageBroker.subscribe("order.paid", async (message) => {
  /* ... */
});
```

For `orders` to exist inside the transaction, return it in the second argument of
`new PrismaUnitOfWork(prisma, ({ tx }) => ({ orders: new PrismaOrderRepository(tx) }))`. In DDD that argument already
brings `events` (an `OutboxEventBus`): pass it to the repository and its events go to the outbox. The payload must be
JSON (dates reach consumers as text). The bundled broker delivers in-process; for an external queue (Cloud Tasks,
Kafka, SQS) another `MessageBroker` implementation is enough.

### CQRS (read model)

**What it solves.** Reads of the users list stop competing with writes: a separate read model (`user_summaries`) is
fed from the outbox and queried at `GET /users/summaries`. Light CQRS (write use cases apart from read ones) already
ships in hexagonal, DDD and Clean; this pattern adds the read model.

**What it guarantees.** A user change is written and recorded in the outbox in the same transaction. The projector
applies each message once (`processed_messages`, by `message.id`) and only if it is newer than what is stored.
A delete removes the row. Reads lag behind writes by the worker interval (`OUTBOX_POLL_INTERVAL_MS`).

| Architecture | Projector                                           | What is written to the outbox                             |
| ------------ | --------------------------------------------------- | --------------------------------------------------------- |
| hexagonal    | `src/modules/read-models/`                          | `user.changed` (full state) in the repository             |
| clean        | `src/use-cases/read-models/` and `src/frameworks/`  | `user.changed` (full state) in the repository             |
| ddd          | `src/contexts/identity/application/event-handlers/` | identity events: `user.registered`, `user.status_changed` |

It generates the `add_user_summaries` migration (tables and a backfill of existing users), the `UserSummary` and
`ProcessedMessage` models, the projector, `GET /users/summaries` (permission `users:read`) and its tests.

```bash
start-stack create shop --pattern cqrs          # also brings the outbox
start-stack add pattern cqrs --migrate          # on an existing project
```

In hexagonal it warns that this is usually overkill. It does not apply to MVC.

## 6. Check the project

```bash
start-stack doctor
```

Writes nothing. Run it at the project root; it checks that `add module` can keep working:

- **Errors** (exit code 1): a `// start-stack:*` marker is missing or repeated; the manifest lists a module without a
  folder; an added module has no model in `prisma/schema.prisma` or is not registered and mounted in
  `src/composition.ts`; a pattern in the manifest is missing a piece.
- **Warnings**: a module folder not in the manifest; a module without a migration that creates its table.
- **With a frontend**, it also warns when the web app and the API will not reach each other locally: `VITE_API_URL`
  points to a port that is not the API's, or `CORS_ORIGINS` lacks the web app's origin (`http://localhost:5173`, or the
  port in `vite.config.ts`). It compares the project's `.env` files; it does not look at a deployed API or at what is
  running.

## 7. Application settings

A **setting** is a non-secret business option that a super administrator changes without redeploying. The catalogue
lives in code; the database (`app_settings`) stores only the values someone changed.

| Setting                     | Type    | Default | Initial value from `.env` |
| --------------------------- | ------- | ------- | ------------------------- |
| `public_registration`       | boolean | `false` | `PUBLIC_REGISTRATION`     |
| `default_registration_role` | role    | none    | —                         |

- **Endpoints:** `GET /settings`, `PATCH /settings/:key` (`{ "value": ... }`) and `DELETE /settings/:key` (back to
  `.env` or the default). Permissions `settings:read` and `settings:manage`; the super administrator gets them.
- **Precedence:** database → `.env` → code default; every value reports its **source** (`db`, `env`, `default`).
  In the frontend: the **Settings** screen (`/settings`).
- **Registration closed by default:** `POST /auth/register` answers `404 REGISTRATION_DISABLED`. Open it in Settings
  (the frontend asks for confirmation) or with `PUBLIC_REGISTRATION=true` as the initial value. If your `.env`
  already defined it, it stays the initial value.
- **Default registration role:** the role new accounts receive. It must be a non-system role with read-only
  permissions (`*:read`); it is validated when saved **and again at registration** (if it no longer qualifies, the
  account is created without a role, with a warning in the log and on the setting's row).
- **Cache and failures:** in-memory cache of `SETTINGS_CACHE_TTL_SECONDS` (5 s; other instances see a change within
  one TTL at most). If the database fails and there is no cached value, each setting uses its `failSafe` (closed for
  registration); it never falls back to `.env`.

```bash
curl -X PATCH http://localhost:3000/settings/public_registration \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d '{"value": true}'
```

## 8. Users, roles and forced password change

- **Users** (`/users`): list, create (`users:manage`), edit, activate or deactivate (`users:update`) and assign roles
  (`roles:assign`). The last active super administrator is protected.
- **Roles** (`/roles`, `/permissions`): create, edit and delete roles with any set of permissions (`roles:manage`);
  system roles are immutable. Permission changes apply immediately because authorisation reads the database, not the
  token.
- **Forced change (jwt):** a user an administrator creates is born with `mustChangePassword: true`. While it is on
  only `GET /auth/me`, `POST /auth/password/change`, `POST /auth/refresh` and `POST /auth/logout` work; anything else
  answers `403 PASSWORD_CHANGE_REQUIRED`. The frontend sends the user to a change screen without a menu.
- **`GET /auth/config`** (public): `{ authProvider, publicRegistration, passwordReset, passwordChange }`; with
  Firebase, password reset and change are `false`.
- **Lists:** `page`, `pageSize`, `sort=field:dir`, `q`, `filter[field]`, with a per-resource whitelist. Reference:
  [list contract](../list-contract.md).

## 9. Deployment

**With the domains that platforms give you by default (`vercel.app`, `railway.app`, `onrender.com`, `run.app`) the
front end and the API end up on different sites and the session does not survive there: you need your own domain with
subdomains, or a proxy that serves both from the same origin.**

This applies to `jwt`, which keeps the session in a cookie. It does not apply to Firebase: the React frontend uses none, and the
Next.js one belongs to the web app itself. "Same site" means the same registrable
domain: `app.example.com` and `api.example.com` are; `a.vercel.app` and `b.vercel.app` are not, because those suffixes
are on the [Public Suffix List](https://publicsuffix.org).

> The generated project's `docker-compose.yml` is for development and local testing, **it is not a production
> template**.

### API variables

```bash
NODE_ENV=production                 # the cookie becomes Secure: serve the API over HTTPS
DATABASE_URL=postgresql://…
JWT_ACCESS_SECRET=…                 # openssl rand -base64 48
PASSWORD_RESET_URL=https://app.example.com/reset-password
PASSWORD_RESET_LOG_LINK=false       # the generated .env has true: change it
CORS_ORIGINS=https://app.example.com
TRUST_PROXY=1                       # number of proxies in front
COOKIE_SAME_SITE=strict
```

**When you move to production, set `PASSWORD_RESET_LOG_LINK=false` (or remove it).** The generated `.env` has `true`, and
with `NODE_ENV=production` the API refuses to start: `Invalid or missing environment variables: PASSWORD_RESET_LOG_LINK
(…)`. The same happens when you try the compose file with `API_NODE_ENV=production` and that `.env`.

With Firebase and `SESSION_COOKIE_ENABLED=true`, the service account also needs `firebaseauth.users.createSession`
([details](#session-cookie)).

Firebase has no `JWT_ACCESS_SECRET`, `PASSWORD_RESET_URL`, `PASSWORD_RESET_LOG_LINK` or `COOKIE_SAME_SITE`; add its credentials
([Configuring Firebase](#set-up-firebase)). Before starting: `npm run db:migrate`; then the super administrator:
`npm run admin:create:prod` (in the image: `node dist/cli/create-admin.js`).

### The React front end

- `VITE_API_URL` is baked in **at build time**: each domain needs a new build.
- It is a single-page application: the server must answer `index.html` for any path that is not a file (in Nginx,
  `try_files`); otherwise reloading on `/users` returns 404.

With Firebase, also:

- `VITE_FIREBASE_*` is baked in at build time too.
- There are no cookies: the front end and the API can be on different sites, including the platforms' own domains. Adding
  the front end's origin to `CORS_ORIGINS` is enough. In option A, `proxy_cookie_path` is not needed.
- Add the front end's domain under _Authentication → Settings → Authorized domains_.
- Restrict the API key to your domains (Google Cloud → _APIs & Services → Credentials_), **once you have finished testing without
  the restriction**: that way, if something fails, you know why. Use the whole domain (`app.example.com/*`), not one page: the web
  app only sends its origin in `Referer` (`strict-origin`), never the path. According to
  [Google's help](https://support.google.com/cloud/answer/6158862), restrictions to a specific page do not work with the origin
  alone. That domain restrictions do work follows from that: **we have not checked it with a real restricted key**. It is advisable to include
  the one in `VITE_FIREBASE_AUTH_DOMAIN`, which hosts the Firebase pages that the email links open; we have not
  checked this with a restricted key: try password recovery after restricting it.

### The Next.js front end

It is a Node server: deploy it with its `Dockerfile` or with `npm run build` and `npm start`. The API can be on another domain or in
a private network, because the browser never calls it. Options A and B below are for React.

```bash
# API
NODE_ENV=production                 # the cookie becomes Secure
CORS_ORIGINS=https://app.example.com
SESSION_COOKIE_ENABLED=true
PROXY_SECRET=…                      # openssl rand -base64 32

# Web app
API_URL=https://api.example.com
APP_ORIGIN=https://app.example.com  # exactly what the browser shows
CLIENT_IP_HOPS=1                    # exact number of proxies in front of the web app
PROXY_SECRET=…                      # the same one
FIREBASE_WEB_API_KEY=…              # and FIREBASE_WEB_AUTH_DOMAIN and FIREBASE_WEB_PROJECT_ID
```

- Serve the web app over HTTPS: with `Secure`, the browser does not send the cookie over HTTP.
- Add the web app's domain to Firebase's authorized domains and restrict the API key, as with React.
- Keep the web app close to the API: each page makes one or more requests between them.

> ⚠️ **It has not been tested deployed yet.** It has been tested locally: with a browser and the Firebase emulator, and in
> containers. Measure the latency on your server and check `CLIENT_IP_HOPS`.

#### `CLIENT_IP_HOPS`

It is the exact number of trusted proxies **in front of the web app** (`TRUST_PROXY` counts those in front of the API). It gives each
person their own attempt limits.

| Value               | What happens                                                              |
| ------------------- | ------------------------------------------------------------------------- |
| `0`                 | No IP is sent: everyone shares the limits, and one person can use them up |
| Too few             | A proxy's IP is used: they are shared too                                 |
| **The real number** | Each person has their own                                                 |
| Too many            | Anyone can make up their IP and get around them                           |

Count each piece that adds an address to `X-Forwarded-For`: only an Nginx or the platform's load balancer, `1`; a CDN plus a load
balancer, `2`. Check it once deployed, with a made-up token:

```bash
WEB=https://app.example.com
for i in $(seq 31); do
  curl -s -o /dev/null -w '%{http_code}\n' -X POST "$WEB/api/auth/session" -H "Origin: $WEB" \
    -H 'X-CSRF-Protection: 1' -H 'Authorization: Bearer token.that.fails' -H "X-Forwarded-For: 6.6.6.$i"
done
```

1. You must get `401` 30 times and then `429`. If the `429` never comes, your value is too high: the made-up IP counts.
2. Repeat **one** request from another network, such as your phone's: it must give `401`. If it gives `429`, your value is too low and
   both networks share the limit.

Your network cannot sign in for 15 minutes.

### Option A: same origin, with the API under `/api`

Front end: `VITE_API_URL=/api npm run build`. API: `CORS_ORIGINS=https://app.example.com` (needed even without CORS:
the CSRF check uses it) and `TRUST_PROXY=1` (`2` if there is also a load balancer in front).

```nginx
server {
  listen 443 ssl;
  server_name app.example.com;
  # ssl_certificate and ssl_certificate_key

  root /srv/web;                       # the contents of frontend/dist
  location / { try_files $uri /index.html; }

  location /api/ {
    proxy_pass http://api:3000/;       # the trailing slash strips /api
    proxy_cookie_path /auth /api/auth; # required: without it the session is lost on reload
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  }
}
```

> This Nginx example has been **tested without TLS** (plain HTTP locally, with Chromium). The certificate and HTTPS
> lines have not been tested.

### Option B: subdomains of your own domain

`https://app.example.com` and `https://api.example.com`. Front end: `VITE_API_URL=https://api.example.com`. API:
`CORS_ORIGINS=https://app.example.com`, `COOKIE_SAME_SITE=strict` and `TRUST_PROXY` according to the proxies in front.

### Exception with no guarantees: `COOKIE_SAME_SITE=none`

Across different sites, `COOKIE_SAME_SITE=none` (requires `NODE_ENV=production`) depends on third-party cookies:
browsers that block them, such as Safari, lose the session on reload. It has only been seen working in Chromium. Use A
or B.

### `TRUST_PROXY`

It is the exact number of proxies in front of the API. Too few: every client shares the attempt limits. Too many: a
client can spoof its IP.

### `PROXY_SECRET`

For a frontend **with its own server**, such as Next.js: every request comes from that server, so without this
everyone would share the attempt limits. That server sends the real IP in `X-Client-IP` and the secret in `X-Proxy-Secret`.
The API only uses that IP if the secret matches; otherwise it ignores it **without rejecting the request** and uses the usual
one (`TRUST_PROXY`). With React + Vite leave it empty.

- **Where it goes:** `.env` in the API and `.env.local` in the frontend; git ignores both. With `--frontend next`, the CLI generates
  one and writes it to both.
- **What else it needs:** [`CLIENT_IP_HOPS`](#client_ip_hops) in the web app. With `0` no IP is sent.
- **Value:** 32 random bytes or more, the same on both sides: `openssl rand -base64 32`. It never goes in `VITE_*` or
  `NEXT_PUBLIC_*`, which are public.
- **Rotating it:** generate another one, change it in the API and in the frontend and restart both. Between the two restarts
  the application keeps working; only the attempt limits are shared for that while.
- **If it leaks,** rotate it: whoever has it can make up their IP and get around the attempt limits. It gives access to no
  account.
- `start-stack doctor` warns if it is short, missing or different. It does not show the value.

### Startup warnings

With `NODE_ENV=production` the API starts, but logs a warning if:

- `PASSWORD_RESET_URL` points to `localhost` or `127.0.0.1`, or does not use HTTPS;
- `CORS_ORIGINS` is empty or holds `http://` origins.

The warning will become an error once the email adapter exists.

With Firebase it also warns when `FIREBASE_CHECK_REVOKED` is `false` (the default): accounts disabled or sessions
revoked in Firebase stay valid for up to 1 h; deactivating users from the API is immediate
([what each value covers](#firebase_check_revoked-what-each-value-covers)).

### Password recovery

With Firebase, Firebase sends the emails and this section does not apply. With `jwt` there is no email delivery: implement `PasswordResetNotifier` for it to work in production. Without it, the log only says
there was a request. `PASSWORD_RESET_LOG_LINK=true` writes the link to the log **locally only**: the API refuses to start
if it is `true` with `NODE_ENV=production` or with a `PASSWORD_RESET_URL` other than `localhost` or `127.0.0.1`. The
generated `.env` has it on; do not copy that file to a server.

### Check

1. `GET /health/ready` answers 200.
2. Sign in and reload the page: the session is still there.
3. Sign out and reload: it asks you to sign in.
4. In the browser tools, the cookie is `HttpOnly` and `Secure`, with `Path` `/auth` (`/api/auth` in option A).
   With Firebase the React frontend uses no cookie: check that requests to the API carry `Authorization` and that there are no CORS errors.
   With Next.js the cookie is `__session`, `HttpOnly` and `Secure`, with `Path` `/`, and the browser does not call the API.
5. Reload on `/users`: the application loads, not a 404.
6. With Next.js, the browser console shows no CSP blocks on any screen you have changed.

## 10. Not available yet

`add` for pieces other than `module` (read-by-id, update, delete, extending an existing DDD context), more patterns
(Cloud Tasks, Kafka, saga), other languages and databases, Next.js with JWT, and other frontends.
