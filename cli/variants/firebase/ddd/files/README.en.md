# ddd-mockup

> 🇪🇸 [Versión en español](README.md)

> ⚠️ **Tested once against a real Firebase: this is not a general guarantee.** On 4 December 2026, on `main` after
> the deployment PR and with a disposable Firebase project, 38 checks passed for the Firebase integration of the
> start-stack template:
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
> Before using it in production, go through `npm run admin:create`, sign-in and registration with your own
> project. The start-stack frontend with Firebase was tested by hand once against a real project (28 December 2026);
> [what was tested and what was not](https://github.com/wschub/start-stack/blob/main/docs/en/usage-guide.md#authentication-with-firebase).

Backend API in Node.js + TypeScript with **Domain-Driven Design** (DDD): bounded contexts, aggregates,
value objects, domain events and commands kept apart from queries, built with TDD. It ships what almost every project needs before its first feature: service health, identity with
**Firebase Authentication**, dynamic roles and permissions in the database, translated errors, rate limits,
Docker and CI.

The DDD building blocks and the rules enforced by a test are described in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (in Spanish). To create your first context and its table,
follow [docs/ADDING-A-CONTEXT.md](docs/ADDING-A-CONTEXT.md) (in Spanish): the whole path with code, from the
business rules to the HTTP route.

```text
src/
  contexts/identity/   the business: accounts, Firebase identity, roles and permissions
    domain/            aggregates, value objects, events, repository interfaces and services
    application/       commands, queries, event handlers, ports and DTOs
    infrastructure/    adapters: Prisma, Firebase Admin
    presentation/      HTTP: routes, controllers and input schemas
  platform/health/     technical capabilities with no business model
  shared/              shared kernel: AggregateRoot, EventBus, errors, HTTP, i18n, permissions
  composition.ts       the only place where everything is wired together
```

## Stack

| Piece    | Choice                                                 |
| -------- | ------------------------------------------------------ |
| Runtime  | Node.js 24 (LTS), ESM                                  |
| Language | TypeScript 6 in `strict` mode                          |
| HTTP     | Express 5, Zod for input validation                    |
| Database | PostgreSQL 17 with Prisma 7                            |
| Identity | Firebase Admin: verifies the ID tokens Firebase issues |
| Security | `helmet`, `cors`, `express-rate-limit`                 |
| Logging  | `pino` with request id and redacted sensitive data     |
| Testing  | Vitest, Supertest and Testcontainers                   |
| Quality  | ESLint, Prettier, husky                                |

## Requirements

- Node.js 24 or later (`nvm use` reads `.nvmrc`).
- Docker, for the local database and the integration tests.
- A Firebase project with Authentication enabled and a service account (see [Set up Firebase](#set-up-firebase)).

## Getting started

```bash
npm install
cp .env.example .env          # and fill in the FIREBASE_* (see Set up Firebase)
docker compose up -d          # Postgres on 127.0.0.1:55433
npm run db:generate           # Prisma client
npm run db:migrate            # creates the tables and the SUPER_ADMIN role
npm run admin:create          # creates the first super administrator
npm run dev                   # API on http://localhost:3000
```

Check that it responds:

```bash
curl http://localhost:3000/health/ready
```

## Scripts

| Script                                                   | What it does                                                    |
| -------------------------------------------------------- | --------------------------------------------------------------- |
| `npm run dev`                                            | Server with automatic reload                                    |
| `npm run build` / `npm start`                            | Compiles to `dist/` and runs the compiled server                |
| `npm run verify`                                         | Lint, format, types and **all** tests (needs Docker)            |
| `npm test`                                               | All tests                                                       |
| `npm run test:unit` / `test:acceptance`                  | Fast tests, no external dependencies                            |
| `npm run test:integration`                               | Tests against a real Postgres (needs Docker)                    |
| `npm run lint` / `format` / `format:check` / `typecheck` | Code quality                                                    |
| `npm run db:generate`                                    | Generates the Prisma client                                     |
| `npm run db:migrate`                                     | Applies pending migrations                                      |
| `npm run admin:create`                                   | Creates a super administrator (production: `admin:create:prod`) |

## Environment variables

They are validated at startup (`src/config/env.ts`); if one is missing or invalid, the server refuses to
start and names it. `.env.example` documents all of them and a test checks that it never drifts.

| Variable                           | Values                                                                                            | Default                                       |
| ---------------------------------- | ------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `NODE_ENV`                         | `development`, `test`, `production`                                                               | `development`                                 |
| `PORT`                             | 1–65535                                                                                           | `3000`                                        |
| `DATABASE_URL`                     | PostgreSQL URL                                                                                    | **required**                                  |
| `LOG_LEVEL`                        | `fatal`, `error`, `warn`, `info`, `debug`, `trace`, `silent`                                      | `info`                                        |
| `FIREBASE_PROJECT_ID`              | Firebase project ID                                                                               | **required** (unless environment credentials) |
| `FIREBASE_CLIENT_EMAIL`            | Service account email                                                                             | **required** (unless environment credentials) |
| `FIREBASE_PRIVATE_KEY`             | Service account private key (`\n` written as text)                                                | **required** (unless environment credentials) |
| `FIREBASE_USE_DEFAULT_CREDENTIALS` | `true`, `false`: use the environment credentials (gcloud, Cloud Run) instead of the three above   | `false`                                       |
| `FIREBASE_CHECK_REVOKED`           | `true`, `false`: reject what Firebase revoked ([details](#firebase_check_revoked))                | `false`                                       |
| `FIREBASE_REQUIRE_EMAIL_VERIFIED`  | `true`, `false`: require a verified email to register                                             | `false`                                       |
| `SESSION_COOKIE_ENABLED`           | `true`, `false`: also accept a session cookie ([details](#session-cookie-session_cookie_enabled)) | `false`                                       |
| `SESSION_COOKIE_TTL_SECONDS`       | 300–1209600 (14 days): how long that cookie lasts                                                 | `432000` (5 days)                             |
| `PUBLIC_REGISTRATION`              | `true`, `false` (**initial** value of the setting)                                                | unset = closed                                |
| `SETTINGS_CACHE_TTL_SECONDS`       | 0–300                                                                                             | `5`                                           |
| `CORS_ORIGINS`                     | Exact origins separated by commas, no trailing `/` and no `*`                                     | empty (CORS disabled)                         |
| `TRUST_PROXY`                      | 0–10: trusted proxies in front of the API                                                         | `0`                                           |
| `PROXY_SECRET`                     | Secret shared with the front end's server, so it can send the client's real IP (32 bytes or more) | empty = not used                              |

## Endpoints

### Health

| Method and path     | Description                                                 |
| ------------------- | ----------------------------------------------------------- |
| `GET /health`       | Liveness: the process is alive. Does not check dependencies |
| `GET /health/ready` | Readiness: 200 or 503 depending on the database             |

### Authentication

| Method and path       | Description                                                                                                                                                |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /auth/register` | Creates the local user of an existing Firebase account. Answers `404 REGISTRATION_DISABLED` when the `public_registration` setting is closed (the default) |
| `GET /auth/me`        | Profile of the authenticated user, with roles and permissions                                                                                              |
| `PATCH /auth/me`      | Edits their own profile (first and last name, country, phone, language). The email cannot be changed; Firebase Auth is not touched                         |
| `GET /auth/config`    | Public. What this backend supports: `{ authProvider, publicRegistration, passwordReset, passwordChange }`                                                  |

Protected routes expect `Authorization: Bearer <Firebase ID token>`. Sign-in, token renewal and password
recovery are done by the front end with the Firebase SDK: this API has no `login`, `refresh` or password
recovery. `POST /auth/session`, `/auth/logout` and `/auth/logout-all` only exist with the
[session cookie](#session-cookie-session_cookie_enabled) enabled.

**Forced password change.** Not available with Firebase: the password is managed by Firebase Auth (`GET /auth/config` returns `passwordReset` and `passwordChange` as `false`).

**Public registration.** It is **closed by default**: it is the `public_registration` setting (see [Application settings](#application-settings)). When open, anyone with a Firebase account can create their local user, which is born with **no roles and no permissions** (it can sign in and see its profile, nothing else) unless a read-only default role (`default_registration_role`) is configured. `GET /auth/config` reflects it and the frontend hides registration.

### Roles and permissions

| Method and path        | Permission     | Description                                            |
| ---------------------- | -------------- | ------------------------------------------------------ |
| `GET /permissions`     | `roles:read`   | Permission catalogue grouped by module                 |
| `GET /roles`           | `roles:read`   | List of roles (see [Lists](#lists))                    |
| `POST /roles`          | `roles:manage` | Creates a role: `{ name, description?, permissions? }` |
| `GET /roles/:id`       | `roles:read`   | Role details                                           |
| `PATCH /roles/:id`     | `roles:manage` | Edits name, description or permissions                 |
| `DELETE /roles/:id`    | `roles:manage` | Deletes the role and removes it from its users         |
| `GET /users/:id/roles` | `roles:read`   | Roles and permissions of a user                        |
| `PUT /users/:id/roles` | `roles:assign` | Replaces a user's roles: `{ roleIds: [] }`             |

Each role carries `userCount` (users that have it, active or not): deleting it removes it from all of them.

### Settings

| Method and path         | Permission        | Description                                                                 |
| ----------------------- | ----------------- | --------------------------------------------------------------------------- |
| `GET /settings`         | `settings:read`   | All settings: value, source (`db`, `env`, `default`), texts in the language |
| `PATCH /settings/:key`  | `settings:manage` | Changes the value: `{ value }`                                              |
| `DELETE /settings/:key` | `settings:manage` | Removes the stored value: back to `.env` or the default                     |

### Users

| Method and path           | Permission     | Description                                                                                                          |
| ------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------- |
| `GET /users`              | `users:read`   | List of users with their roles (see [Lists](#lists))                                                                 |
| `POST /users`             | `users:manage` | Creates the Firebase account and the local user, with roles if given; the sign-in link only for super administrators |
| `GET /users/:id`          | `users:read`   | User details                                                                                                         |
| `PATCH /users/:id`        | `users:update` | Edits the profile. Email, status and credentials are rejected (400)                                                  |
| `PATCH /users/:id/status` | `users:update` | Activates or deactivates: `{ status: "ACTIVE" \| "INACTIVE" }`                                                       |

### Lists

`GET /users` and `GET /roles` share one contract:

```text
GET /users?page=1&pageSize=20&sort=createdAt:desc&q=ana
          &filter[status]=ACTIVE&filter[role]=Support
          &filter[createdAt][from]=2026-01-01&filter[createdAt][to]=2026-01-31
→ { "data": [...], "meta": { "page": 1, "pageSize": 20, "total": 42, "totalPages": 3 } }
```

- `page` ≥ 1 (otherwise 400); a page past the end answers 200 with `data: []` and the correct `meta`. `pageSize`
  from 1 to 100 (20 by default).
- `sort` takes up to three `field:asc|desc` criteria separated by commas; ties are broken stably.
- `q` is a case-insensitive search (`%` and `_` are plain text).
- Allow-lists live in `presentation/schemas`: users sortable by `createdAt`, `updatedAt`, `email`, `firstName`,
  `lastName`, `status`; filterable by `status`, `role` (name) and `createdAt` (range; a `to` date without a time
  covers that whole day). Roles sortable by `name`, `createdAt`, `updatedAt`, `isSystem`; filterable by `isSystem`.
  Any other parameter, field or value is a 400 with `errors: [{ field, code }]`.
- Express 5 does not parse brackets: `parseListQuery` (`src/shared/http/list-query.ts`) reads them from the flat keys.
- Full contract reference (also for `GET /users/summaries` and `add module`): [`docs/list-contract.md`](./docs/list-contract.md).

## Set up Firebase

1. **Create the project** in the [Firebase console](https://console.firebase.google.com) (_Add project_).
2. **Enable Authentication:** _Build → Authentication → Get started_ and, under _Sign-in method_, enable the
   providers you will use (at least _Email/Password_ for the super administrator).
3. **Give the API credentials** in one of these two ways. Without either, it does not start.

### Option A: service account (default)

In the console: _Project settings → Service accounts → Generate new private key_. A JSON file is downloaded;
copy three of its fields into your `.env`:

| Variable                | JSON field     |
| ----------------------- | -------------- |
| `FIREBASE_PROJECT_ID`   | `project_id`   |
| `FIREBASE_CLIENT_EMAIL` | `client_email` |
| `FIREBASE_PRIVATE_KEY`  | `private_key`  |

The key goes on a single line, in double quotes in `.env` and with the line breaks written as `\n`, as it
appears in the JSON: from `-----BEGIN PRIVATE KEY-----` to `-----END PRIVATE KEY-----\n`. If you set the
variable in a hosting provider's dashboard, paste it without quotes. The API checks at startup that the key
can be read.

> ⚠️ **The private key never goes into git or into the image.** `.env` is ignored, and so are JSON files named
> `*firebase-adminsdk*.json`, `service-account*.json` or `*serviceAccount*.json` (in `.gitignore` and
> `.dockerignore`). **A file with any other name is not covered:** keep it outside the project or delete it
> after copying the values. If the key leaks, delete it in Google Cloud (_IAM → Service accounts → Keys_) and
> generate a new one.

### Option B: environment credentials (recommended for production on Google Cloud)

There is no long-lived key to store. Set `FIREBASE_USE_DEFAULT_CREDENTIALS=true`; the three variables of option A
are no longer needed.

- **Cloud Run or another GCP service:** give the service a service account allowed to manage Firebase
  Authentication (role _Firebase Authentication Admin_).
- **Locally:** `gcloud auth application-default login` and, since those credentials usually do not name the
  project, set `FIREBASE_PROJECT_ID`.

At startup the API asks for a token and finds out the project; if it cannot, it stops and says why.

### `FIREBASE_CHECK_REVOKED`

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

### Session cookie (`SESSION_COOKIE_ENABLED`)

Off by default: a browser-only front end (React + Vite) only needs the Bearer token. It is for a front end with its own
server, such as Next.js, which needs to know who is signed in before the JavaScript loads. With `true`, the API accepts a
[Firebase session cookie](https://firebase.google.com/docs/auth/admin/manage-cookies) **as well as** the Bearer token:

| Method and path         | Identified by    | Description                                                                                                    |
| ----------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------- |
| `POST /auth/session`    | Bearer only      | Exchanges the ID token for the cookie. Answers `201 { expiresAt }`. Requires a sign-in less than 5 minutes old |
| `POST /auth/logout`     | Nothing          | Deletes the cookie **of that browser**, even an expired one                                                    |
| `POST /auth/logout-all` | Bearer or cookie | Ends the session on **every device**: Firebase revokes all of that person's cookies and refresh tokens         |

- **The cookie** is called `__session` (the only name that
  [Firebase Hosting](https://firebase.google.com/docs/hosting/manage-cache) lets through) and is `HttpOnly`,
  `SameSite=Lax`, `Path=/`, without `Domain`, and `Secure` in production. It lasts `SESSION_COOKIE_TTL_SECONDS` (5 days)
  and is not renewed: when it expires, the person signs in again.
- **With `Authorization`, only the Bearer token counts**, even an invalid one. `POST /auth/register` does not accept the cookie.
- **CSRF.** Every write with the cookie needs the header `X-CSRF-Protection: 1` and, if it carries `Origin`, one listed in
  `CORS_ORIGINS`; otherwise `403`. Bearer requests do not need it. CORS still allows no credentials: the browser does not
  send the cookie to the API from another origin, the front end's server does.
- **No `GET` may change anything**: with `SameSite=Lax` the browser sends the cookie when following a link from another
  site. `tests/integration/read-only-routes.test.ts` checks every route, including the ones you add.
- **Revocation.** Every request with the cookie asks Firebase, also with `FIREBASE_CHECK_REVOKED=false`: a revoked session
  or a disabled account stops working on the next request, at the cost of that call on each one. If Firebase does not
  answer, it is a `500` and the cookie is kept.
- **Errors:** `401 SESSION_EXPIRED` and `INVALID_SESSION` (the API deletes the cookie), `401 RECENT_SIGN_IN_REQUIRED` when
  opening it, and `403 CSRF_HEADER_MISSING` or `ORIGIN_NOT_ALLOWED`.
- **Permission.** The service account needs `firebaseauth.users.createSession`. The
  [_Firebase Authentication Admin_](https://docs.cloud.google.com/iam/docs/roles-permissions/firebaseauth) role includes
  it; add it to a custom role.

> ⚠️ **A stolen cookie works until it expires.** `POST /auth/logout` only deletes the one in that browser: a copy still
> gets in. To cancel it, use `POST /auth/logout-all` or deactivate the user. `logout-all` does not cancel ID tokens already
> issued if `FIREBASE_CHECK_REVOKED=false`: they stay valid as Bearer for up to 1 h, though they cannot open another session.

> ⚠️ **Tested once against a real Firebase** (28 December 2026), with the hexagonal architecture only; this is not a general
> guarantee. [What was tested, what was not and how long it takes](https://github.com/wschub/start-stack/blob/main/docs/en/usage-guide.md#session-cookie).

### How it works

1. **How someone is identified.** `requireAuth` verifies the ID token, looks the local user up by `uid` and
   answers **401** when there is none (`USER_NOT_REGISTERED`), **403** when inactive (`ACCOUNT_INACTIVE`) and
   **500** when the database or Firebase fail (never 401). An expired, malformed or invalid token is a 401
   with `TOKEN_EXPIRED`, `MALFORMED_TOKEN` or `INVALID_TOKEN`.
2. **Sign-up.** The front end signs in or creates the account with the Firebase SDK, then calls
   `POST /auth/register` with the ID token and the profile `{ firstName, lastName, … }`. The email, `uid`
   and provider (`password`, `google.com`…) come from the token, not the body. The user starts with no roles.
   If a user with that email and a different `uid` already exists it answers 409 (accounts are not linked
   automatically).
3. **Creation by an administrator.** `POST /users` (`users:manage`; it replaces the old `POST /auth/users`)
   creates the Firebase account, saves the local user, assigns the requested roles (`roleIds`) and writes the
   claims. Only when the caller is a **super administrator** does it generate and return a Firebase
   `passwordResetLink` (with `Cache-Control: no-store`) so the person can set a password (until e-mail delivery
   exists); for anyone else the link is not generated. Only a super administrator can grant `SUPER_ADMIN`. If Firebase
   already has that email it answers 409 `IDENTITY_EMAIL_ALREADY_EXISTS`; if saving to the database fails,
   the Firebase account just created is deleted.
4. **Claims.** Roles also travel in the token as custom claims, `{ userId, roles }` (`userId` is the user's
   `publicId`; `roles` are role names only, never permissions). They are a **hint** for the front end and
   other services: they are updated after the change is committed to the database (when roles are assigned,
   and when a role is renamed or deleted), with limited concurrency and failures logged, never rolled back.
5. **Status.** Setting a user to `INACTIVE` disables their Firebase account and revokes their refresh tokens;
   reactivating enables it again. The database already blocks them even if Firebase is down.
   If the database says `ACTIVE` and the account stayed disabled in Firebase (reactivation failed, or it was done in
   the console), sending `PATCH /users/:id/status` with `ACTIVE` again enables it. Nobody can do it on their own
   account, and only a super administrator can re-enable another one. **Always deactivate through the API, not in the
   console**: the database is the source of truth, and a bulk activation silently re-enables the accounts that someone
   disabled in the console.

**For the front end:**

- Sign-in and sign-up: the Firebase SDK (`signInWithEmailAndPassword`, `createUserWithEmailAndPassword`,
  `signInWithPopup`…); send `await user.getIdToken()` in `Authorization: Bearer`.
- Password recovery: the SDK's `sendPasswordResetEmail(auth, email)`; this API is not involved.
- After a role change the user's token keeps the old claims until it is renewed: call `getIdToken(true)` to
  force it. The API does not need it (it authorises against the database).

## Roles and permissions

## Application settings

A **setting** is a non-secret business option that a super administrator changes without redeploying. The catalogue lives in code
(`modules/*/application/settings.ts`, like permissions): key, type (`boolean`, `string`, `number`, `enum` or `role`), default value,
validation schema, group and texts in Spanish and English. The database (`app_settings`) stores **only** the values someone
changed: key, value, when and who.

| Setting                     | Type    | Default | Initial value from `.env` |
| --------------------------- | ------- | ------- | ------------------------- |
| `public_registration`       | boolean | `false` | `PUBLIC_REGISTRATION`     |
| `default_registration_role` | role    | none    | —                         |

- **Precedence:** value in the DB → `.env` (initial value) → code default. `GET /settings` reports each value's **source**.
  `DELETE /settings/:key` removes the DB value and falls back to the previous level.
- **What is NOT a setting:** secrets, JWT, database, Firebase and token lifetimes stay in `.env`. A test prevents a setting from
  reading a secret-looking variable.
- **Cache:** each instance keeps settings in memory for `SETTINGS_CACHE_TTL_SECONDS` (5 s by default). A write is visible at once on
  the instance that makes it; **the others take at most one TTL** (with several instances, registration may stay open up to 5 s after closing it).
- **Database failure:** with an in-memory copy the last known value is served. **Without one it does NOT fall back to `.env`**: each
  setting declares a `failSafe` value (closed for `public_registration`) and a warning with the key is logged.
- **Default registration role:** stores the role's `publicId`. It cannot be a system role and **may only hold read permissions
  (`*:read`)**, so signing up never grants write power. It is validated on save (`UNKNOWN_ROLE`, `SYSTEM_ROLE_NOT_ALLOWED`,
  `ROLE_NOT_READ_ONLY`) and **again at registration**: if the role was edited, deleted or no longer qualifies, the account is created
  without a role and a warning is logged. `GET /settings` flags the setting with `warning` in that case.
- **Projects that used `PUBLIC_REGISTRATION`:** if their `.env` defines it, it stays the initial value (source `env`). If they relied on the
  old default (`true`) without writing it, registration is now closed: define it or open it in Settings.
- Each context declares its **permissions** in code (in its `application` layer), shaped as
  `resource:action`. `GET /permissions` returns them grouped by module, with a label in es/en.
- **Roles** are created through the API and stored in the database. A user can have several, and their
  permissions are the union of all of them.
- **`SUPER_ADMIN`** is the only fixed role: the migration creates it, it has every permission (including
  those of future contexts) and it cannot be edited or deleted.
- Permissions are checked on every request: a role change applies immediately, without waiting for the
  token to expire. A newly registered user has no roles.
- Safeguards: only a super administrator grants or removes `SUPER_ADMIN` or changes the status of another
  super administrator; nobody can deactivate themselves; at least one always remains active.

The first super administrator is created from the terminal, because without one nobody could assign roles:

```bash
npm run admin:create                      # asks for email, name and password
npm run admin:create -- --email ana@example.com --first-name Ana --last-name Gómez
```

If the email already exists in Firebase, that account is linked (no second account is created and its
password is untouched); otherwise it is created with the given password. If the local user already exists it
is only granted the role. Without an interactive terminal (CI, containers) the password is read from the
`ADMIN_PASSWORD` variable.

## Errors

Every error is `application/problem+json`:

```json
{
  "type": "about:blank",
  "title": "Forbidden",
  "status": 403,
  "code": "PERMISSION_DENIED",
  "detail": "You do not have the permission required for this action."
}
```

- `code` is **stable**: it is what the front end should branch on.
- `detail` is translated to Spanish or English according to `Accept-Language`.
- Validation errors add `errors: [{ field, code }]`.
- Statuses: 400 validation, 401 unauthenticated, 403 forbidden, 404, 409 conflict, 413 payload too large,
  429 too many attempts (with `Retry-After`), 503 database unavailable. Any other failure is a generic 500
  that never leaks internal details.

## Security

- The API stores no passwords and issues no tokens: identity belongs to Firebase. Passwords set by `admin:create` need 12 characters minimum.
- Permissions are never read from the token.
- Strict request bodies: an unknown field is a 400.
- In-memory rate limits per IP: sign-up 10/h (every attempt counts) and creation of users by a super
  administrator 30/h. Several instances need a shared store.
- JSON API headers: CSP `default-src 'none'`, `X-Frame-Options: DENY`, `Cache-Control: no-store`.
- CORS disabled except for the origins in `CORS_ORIGINS`.
- Behind a proxy or load balancer, set `TRUST_PROXY` so the limits use the real client IP.
- The internal database `id` is never exposed: `publicId` (UUID) is used externally.

## Testing

| Level       | Command                    | What it covers                                                       |
| ----------- | -------------------------- | -------------------------------------------------------------------- |
| Unit        | `npm run test:unit`        | Domain, commands, queries, events and the architecture rules         |
| Acceptance  | `npm run test:acceptance`  | The whole HTTP contract with in-memory doubles                       |
| Integration | `npm run test:integration` | Real adapters against Postgres (Testcontainers) and end-to-end flows |

Tests use neither Firebase nor an emulator: an in-memory identity provider (`tests/helpers/session-fakes.ts`)
issues `access:<uid>` tokens (also `expired` and `malformed`).

Two tests watch things that tend to break silently: `tests/unit/architecture/layers.test.ts` fails when an
import breaks the layer rules or a context uses another context's domain, and `tests/unit/config/env-example.test.ts` fails when `.env.example` stops
matching the variables the code validates.

## Docker

```bash
docker compose up -d                                       # Postgres only (development)
API_PORT=3100 docker compose --profile app up -d --build   # Postgres + migrations + API
docker compose --profile app rm -sf api migrate            # stops and removes the API and the migration
```

The image needs the three `FIREBASE_*` variables in your `.env`: `docker compose --profile app` does not inherit
your machine's credentials ([option A](#set-up-firebase)). `FIREBASE_USE_DEFAULT_CREDENTIALS` reaches the container
too, but compose mounts no credentials into it: with `true`, on your machine the API does not start.

- `docker-compose.yml` is for development and local testing: **it is not a production template**. The containerised
  API takes the variables documented in `.env.example` from `.env`, except `DATABASE_URL` (compose builds it),
  `PORT` (use `API_PORT` to choose the port outside the container) and `NODE_ENV`, which is `development` unless you
  set `API_NODE_ENV`.
- The `Dockerfile` is multi-stage; the final image holds production dependencies only and runs as the
  `node` user, with a `HEALTHCHECK`.
- Migrations are a separate step (the `migrate` service): the API never migrates at startup.
- Creating the super administrator inside the container:

```bash
docker compose --profile app run --rm -e ADMIN_PASSWORD api \
  node dist/cli/create-admin.js --email ana@example.com --first-name Ana --last-name Gómez
```

## Deploying without Docker

For platforms that build from the repository (Railway, Render and the like):

| Step             | Value                                                                                                                                                                                                                                      |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Install          | `npm ci`                                                                                                                                                                                                                                   |
| Build            | `npm run db:generate && npm run build`                                                                                                                                                                                                     |
| Before deploying | `npm run db:migrate`                                                                                                                                                                                                                       |
| Start            | `npm start`                                                                                                                                                                                                                                |
| Variables to set | `NODE_ENV=production`, `DATABASE_URL`, `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` (or `FIREBASE_USE_DEFAULT_CREDENTIALS=true` instead of the three Firebase ones: recommended on Google Cloud), `CORS_ORIGINS` |
| Behind a proxy   | `TRUST_PROXY=1`                                                                                                                                                                                                                            |

> The Prisma CLI (`prisma`) is a development dependency. If your platform prunes `devDependencies` before
> running `npm run db:migrate`, move it to `dependencies` or configure the platform to keep them for that
> step.

Serve the API over HTTPS: ID tokens travel in the `Authorization` header.

When it starts in production the API logs a warning, without refusing to start, if `CORS_ORIGINS` is empty or holds
`http://` origins. Domains and proxy: [usage guide, "Deployment"](https://github.com/wschub/start-stack/blob/main/docs/en/usage-guide.md#9-deployment).

With Firebase it also warns when `FIREBASE_CHECK_REVOKED` is `false` (the default): accounts disabled or sessions
revoked in Firebase stay valid for up to 1 h; deactivating users from the API is immediate.

## Hooks and CI

- **pre-commit:** lint, format, types, unit and acceptance tests.
- **pre-push:** acceptance and integration tests (needs Docker).
- **GitHub Actions** (`.github/workflows/ci.yml`): quality and fast tests, integration, and a build with a
  dependency audit and a smoke test of the Docker image.
- **Dependabot** (`.github/dependabot.yml`): weekly updates for npm, GitHub Actions and Docker.

---

Generated with start-stack.
