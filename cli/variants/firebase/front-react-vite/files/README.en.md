# front-mockup

> 🇪🇸 [Versión en español](README.md)

Web application in **React + Vite + TypeScript**, the reference frontend of start-stack: sign-in against the API,
permission-protected routes, a dashboard with real numbers, a users table, a profile page, light/dark theme and Spanish/English.
`start-stack create <name> --frontend react-vite` generates it in the `frontend/` folder of a repository that also
holds the backend in `backend/`.

## Stack

| Piece          | Choice                                                                 |
| -------------- | ---------------------------------------------------------------------- |
| Runtime        | Node.js 24 (LTS), ESM                                                  |
| UI             | React 19, Tailwind CSS 4, shadcn/ui (Radix), lucide                    |
| Tables         | TanStack Table 8 (server-driven)                                       |
| Routing        | react-router 8 in library mode, per-route loading (`lazy`)             |
| Data and state | TanStack Query (server), Zustand (session), hand-written typed `fetch` |
| Forms          | react-hook-form + zod                                                  |
| i18n           | i18next: Spanish and English                                           |
| Tests          | Vitest, Testing Library, MSW (API simulated from the contract)         |
| Quality        | ESLint, Prettier, husky                                                |

## Getting started

```bash
npm ci
cp .env.example .env     # already done in a generated project
npm run dev              # http://localhost:5173 (the API must be at VITE_API_URL)
```

To sign in you need a user: the super administrator created by `npm run admin:create` in the backend.

## Scripts

| Script              | What it does                                                            |
| ------------------- | ----------------------------------------------------------------------- |
| `npm run dev`       | Development server on port 5173                                         |
| `npm run build`     | Type-checks and builds to `dist/`                                       |
| `npm test`          | Tests (Vitest, with the API simulated by MSW)                           |
| `npm run verify`    | Lint, format, types, tests and build                                    |
| `npm run ui:update` | Copies the shadcn/ui components again at the version pinned in the lock |
| `npm run ui:check`  | Checks, offline, that no copied component was edited by hand            |

## Environment variables

| Variable                    | Default                 | What it is for                                       |
| --------------------------- | ----------------------- | ---------------------------------------------------- |
| `VITE_API_URL`              | `http://localhost:3000` | Base URL of the API (no trailing slash)              |
| `VITE_FIREBASE_API_KEY`     | (empty)                 | API key of the Firebase web app                      |
| `VITE_FIREBASE_AUTH_DOMAIN` | (empty)                 | Authentication domain (`<project>.firebaseapp.com`)  |
| `VITE_FIREBASE_PROJECT_ID`  | (empty)                 | The same project as `FIREBASE_PROJECT_ID` in the API |

They are read at build time (Vite inlines them): changing `VITE_API_URL` requires running `npm run build` again. Do not
put secrets in `VITE_*` variables: they end up in the JavaScript the browser downloads. The backend allows the origin
`http://localhost:5173` by default (`CORS_ORIGINS`); when deploying, add the frontend's origin there.

## Session with Firebase

The session belongs to the Firebase SDK: it keeps the refresh token in the browser (IndexedDB), renews the ID token and
the tabs share it. The API only receives that token as `Authorization: Bearer`; there is no session cookie.

- **Accepted risk:** the refresh token is within reach of JavaScript, so an XSS could take it. And signing out
  (`signOut`) only removes it from this browser: it does not revoke it on the server. To cut an account off, deactivate
  it through the API (which revokes its Firebase sessions).
- **Restrict the API key:** in Google Cloud → APIs & services → Credentials, limit the key to the websites of your
  domains (plus `localhost` for development). It is advisable to include the one in `VITE_FIREBASE_AUTH_DOMAIN`, which
  hosts the Firebase pages that the email links open; we have not checked this with a restricted key: try password
  recovery after restricting it. The key is not a secret, but unrestricted it can be used from any site.
- Without the three `VITE_FIREBASE_*` variables the app shows a screen naming them; `npm run build` does not fail.
- When the app opens it waits for the SDK to read the session. On a 401 it asks for a new token (once, shared) and
  repeats the request. The SDK's `auth/*` codes are translated in `adapters/firebase-errors.ts`.

## Structure

```text
src/
  app/             shared services (API, authentication, session) and their React context
  components/
    ui/            copied shadcn/ui: do NOT edit (guarded by shadcn.lock.json)
    layout/        sidebar, header, user menu, theme and language switchers
  features/        one folder per feature: auth, dashboard, profile, users, roles
  i18n/            es.ts and en.ts (same keys; a test checks it)
  lib/api/         typed client, normalised errors and the list serializer
  routes/          router.tsx (routes and guards) and nav.ts (menu entries)
tests/             tests; tests/msw/backend.ts is the simulated API
```

## Session and permissions

- `AuthProvider` (`features/auth/auth-provider.ts`) is the interface; here the Firebase adapter implements it
  (`adapters/firebase-auth-provider.ts`), chosen in `features/auth/create-auth-provider.ts`. The JWT adapter stays
  only as the test double of the screen tests (`tests/setup.ts`).
- The session (user, roles and permissions from `GET /auth/me`) lives in a Zustand store. `useCan()("users:read")`
  hides parts of the UI, and the `RequireAuth`, `RequirePermission` and `RequireRole` guards protect routes. A
  permission is declared in two places that must match: the route (`routes/router.tsx`) and its menu entry
  (`routes/nav.ts`). **Hiding is a convenience; the API is what authorises.**
- Lists are requested with `api.list(path, params)`; the serializer follows the [list contract](https://github.com/wschub/start-stack/blob/main/docs/list-contract.md). The dashboard
  numbers come from `meta.total` of a one-item page, with no new endpoints.

## Users table and table components

`/users` (permission `users:read`) is a server-driven table: columns email, name, roles, status and created date; sort
by `createdAt`, `updatedAt`, `email`, `firstName`, `lastName` and `status` (up to 3 criteria); filters `q`,
`filter[status]`, `filter[role]` (options come from `GET /roles?pageSize=100`) and `filter[createdAt]` (range). All the
state lives in the URL (`?page=2&sort=email:desc&filter[status]=ACTIVE`): it survives a reload and can be shared.

- **Actions** (with `can()`): edit and activate/deactivate (`users:update`), create (`users:manage`). There is no
  delete. You cannot deactivate yourself or touch a super administrator unless you are one (the action is disabled);
  the last active super administrator is protected by the API and explained with a notice.
- **A single Sheet** creates and edits (`useResourceSheet`): the email is not editable; API errors are assigned to
  their field (`409 EMAIL_ALREADY_EXISTS` → email field) and anything else shows as a translated notice.
- **Bulk actions** (activate/deactivate selected): one request per user with `Promise.allSettled`, with a summary of
  successes and failures; the selection is cleared afterwards.
- **Table ↔ Sheet sync:** both read the TanStack Query cache (keys in `features/users/queryKeys.ts`:
  `['users','list',params]`, `['users','detail',id]`). Mutations are optimistic (`onMutate` updates every cached list and
  the detail), roll back in `onError` (with a notice) and refetch in `onSettled`; if the row no longer matches the
  active filter it leaves after the refetch. No page reload and no data copied into `useState`.

The generic components live in `src/components/data-table/` and know nothing about users:

```ts
const productsResource = defineResource({            // what that resource's API admits
  sortable: ["name", "price"], filters: { category: "select" }, search: true,
});
const col = createColumns<Product>()(productsResource);
const columns = [
  col.text("name", { label: "Name", sortable: true, filter: { type: "text" } }), // «text» = global search q
  col.badge("category", { label: "Category", filter: { type: "select", options } }),
  col.number("price", { label: "Price", sortable: true }),
  // col.text("secret", { sortable: true })  ← compile error: not in the whitelist
];
<DataTable tableId="products" resource={productsResource} path="/products"
  queryKey={(params) => ["products", "list", params]} columns={columns} getRowId={(r) => r.id} />
```

`DataTable` (server) and `DataTableLocal` (in memory) share UI and columns: pagination (10/20/50/100), sorting,
filters (`text`, `select`, `boolean`, `date-range`), visible columns, row selection, row and bulk actions.
`useResourceSheet` renders the form through a `ResourcePresenter` (today only the Sheet; a modal or a separate page
would be another presenter). Limitation: one table per URL (the parameters have no prefix).

## Account: sign-up, password recovery, profile

With Firebase the screens are the same as with JWT; what changes is who does the work:

- **Sign-up:** creates the account in Firebase, registers the user with `POST /auth/register` and goes back to the login.
  If the second step fails, the Firebase account is **not deleted**: signing up again with the same password resumes it.
- **Unverified email:** if the API requires it (`FIREBASE_REQUIRE_EMAIL_VERIFIED=true`), Firebase's email is sent and a
  screen offers "I have verified it" and "Resend email".
- **Password recovery:** the email and the page to choose the new password belong to Firebase; the API is not involved.
  Link only, no code. The login link shows even if `/auth/config` says `passwordReset: false`.
- **User created by an administrator:** no password. A super administrator gets a link that is shown **only once** and
  expires; whoever opens it chooses the account's password. If it expired, the person uses "Forgot your password?".
- **Changing the password** from the profile: not available with Firebase.

Check two settings in the Firebase console (Authentication → Settings):

- **Password policy:** only this website checks the 12–128 characters, and anyone with the API key can create accounts
  without going through it. Set a minimum of 12 there too: the default is 6. Firebase's recovery page applies
  Firebase's policy, not this one.
- **Email enumeration protection:** keep it on. It is off in projects created before 15 September 2023. With it, asking
  for recovery answers the same whether the account exists or not; without it, Firebase reveals it to whoever calls its
  API, even though this website always shows the same message. Sign-up does reveal that an email is taken, with or
  without the protection.

Creating a Firebase account while registration is closed gives no access: the API rejects it.

What follows describes the screens; the parts about codes, reset tokens and revoked sessions belong to JWT
authentication.

On start-up the app reads `GET /auth/config` (TanStack Query, once) and only shows what the backend supports:
`publicRegistration` → `/register` and the "Create one" link; `passwordReset` → `/forgot-password`, `/reset-password`
and the "Forgot your password?" link; `passwordChange` → the "Change password" section of the profile. Disabled routes
redirect to `/login`. **If the configuration cannot be read, the app assumes sign-in only** (sign-up and recovery
hidden) and keeps working.

- **Sign-up** (`/register`): email, password (12–128 characters, no composition rules; the policy is shown), first and
  last name. `201` → notice and redirect to `/login` **without opening a session**. New accounts have **no roles or
  permissions**: the dashboard says "your account has no permissions yet" until an administrator assigns a role.
- **Recovery** (`/forgot-password`): email and method (link or 6-digit code). The answer is always the same whether the
  account exists or not. **Reset** (`/reset-password?token=…`): the token is read once and removed from the URL with
  `history.replaceState`; `index.html` has `<meta name="referrer" content="strict-origin">`, which only sends the origin. A successful reset revokes
  every session: it goes to the login.
- **Reset token locally:** the backend sends no email. With `PASSWORD_RESET_LOG_LINK=true` (as in the generated `.env`;
  only valid locally) the default notifier writes the link or code to the **backend log**: copy the `token` from there.
  Without the variable only the request is recorded. In production replace the notifier (`PasswordResetNotifier`) with a
  real email provider (SES, Resend, SMTP…) in the backend's composition root.
- **Profile** (`/profile`): first name, last name and language (`PATCH /auth/me`); email, roles and permissions are
  read-only. The profile language sets the UI language on sign-in and on save.
- **Change password** (profile): current + new + confirmation (`POST /auth/password/change`). The response carries a new
  access token that replaces the in-memory one (the browser manages the refresh cookie); other sessions are closed. A
  `401 PASSWORD_CHANGED` (the password was changed elsewhere) is resolved by the client's normal refresh: if the cookie
  is still valid the request is repeated; otherwise the user is asked to sign in again.
- Password fields have show/hide and correct `autocomplete` (`username`, `current-password`, `new-password`); every
  error code is translated (the raw code is never shown).

## Mandatory password change

With jwt, a user created by an administrator (`POST /users`) is born with `mustChangePassword: true`. While set, the API only
allows `GET /auth/me`, the password change, refresh and sign-out (everything else answers `403 PASSWORD_CHANGE_REQUIRED`). The
frontend reflects it like this:

- **Global guard:** if the session user has `mustChangePassword === true` (absent = `false`, as with Firebase), every protected
  route redirects to `/change-password`, a screen of its own without the sidebar that reuses the profile's change form (the
  "current" password is the initial one the administrator gave) and always shows "Sign out". On success the new token replaces
  the in-memory one, the flag becomes `false` in the store and the dashboard opens. Signing in with the flag goes straight there.
- **403 `PASSWORD_CHANGE_REQUIRED`** (e.g. an administrator sets the flag while the session is open): the existing 403 handler
  re-reads `/auth/me` (allowed), the store receives the flag and the guard kicks in. It is not treated as "lost a permission":
  no redirect to `/403`, and the re-read happens once (no loop).
- **Creating users with Firebase:** the Sheet asks for no password; each person chooses their own. If a super administrator
  creates the user, the API returns a link to choose it: it is shown once, with a copy button, and discarded on close. It
  never goes through the query cache, the URL or the console. Send it through a private channel: whoever opens it controls
  the account. It expires (Firebase sets the time limit) and the application does not generate another: if it no longer works,
  the person uses "Forgot your password?". Other administrators are told to point the person to "Forgot your password?".
- **Administration:** the create Sheet warns (only with JWT) that the user will have to change their password,
  and the table has the "Password change pending" column, hidden by default and offered only if the list carries the field.
  `DataTable` columns support `defaultHidden` and `availableWhen(rows)` in their `meta`.

## Application settings

`/settings` (menu entry and route need `settings:read`; changing values needs `settings:manage`) lists the business settings a
super administrator changes without redeploying (`GET /settings`, `PATCH /settings/:key`, `DELETE /settings/:key`). It uses
`DataTableLocal` (there are few) with name and description, editable value, source (`Default`, `Environment` or `Application`),
group and last change (date and who). Texts come from the API in the request language, and the language is part of the cache key.

- **Controls by type:** `boolean` → a switch that saves at once (optimistic, with rollback); `string` and `number` → a field with a
  "Save" button or Enter (it does **not** save on every keystroke; it shows "Unsaved"); `enum` → a select; `role` → a select with
  "None" and the roles from `GET /roles?pageSize=100` already known to qualify (not system, only `*:read` permissions). The backend
  validates the rest. Without `settings:manage` the value is read-only; without `roles:read` the role shows with its name (`valueLabel`).
- **Public registration:** turning it on asks for confirmation ("anyone will be able to create an account"); turning it off does not.
  After changing it `/auth/config` is invalidated, so the "Create one" link and the `/register` route react without reloading.
  `/auth/config` is also re-read when the window regains focus (valid for 5 s), since another administrator may have changed it.
- **Reset** (`DELETE`): shown when the source is "Application", with a short confirmation; the value goes back to `.env` or the default.
- **Warnings:** if the default role was deleted or stopped being read-only, the row says so (`warning`); registration would keep
  creating accounts without a role.
- **Errors:** `400 errors[{ field: "value", code }]` (`INVALID_SETTING_VALUE`, `UNKNOWN_ROLE`, `SYSTEM_ROLE_NOT_ALLOWED`,
  `ROLE_NOT_READ_ONLY`) appear translated under the control itself; `404 SETTING_NOT_FOUND` as a toast. Never the raw code.
- **Synchronisation:** keys in `features/settings/queryKeys.ts` (`["settings", "list", language]`).

## Roles and permissions

`/roles` (permission `roles:read`; create, edit and delete need `roles:manage`) reuses the users building blocks: a
server-driven `DataTable` (sort by `name`, `createdAt`, `updatedAt` and `isSystem`; `q` searches name and description;
`filter[isSystem]`), a single Sheet to create and edit, and optimistic mutations with rollback.

- **System roles** (`isSystem`): Edit and Delete are disabled with a tooltip. If the API still answers
  `SYSTEM_ROLE_IMMUTABLE`, a toast explains it.
- **Delete** opens an `AlertDialog` saying "N users will lose this role" (`userCount`): the backend removes it from
  all of them in cascade, and the frontend warns first.
- **Permissions:** `GET /permissions` (grouped by module, label in the request language). The picker has "select all"
  per group and a counter. The language is part of the cache key: changing it fetches the labels again.
  `UNKNOWN_PERMISSION` (the API returns `errors[{field:"permissions", code:<key>}]`) is shown in the picker with the
  key; `ROLE_NAME_TAKEN` (409) goes to the name field.
- **Synchronisation:** cache keys live in `features/roles/queryKeys.ts` (`["roles", …]`). Creating, editing or
  deleting a role also invalidates `["users"]` (the roles column) and the role options of the filters and the users
  Sheet, which hang from `["roles", "options"]`.
- **Roles in the users Sheet:** checkboxes with the roles (`GET /roles?pageSize=100`; **100 is the API maximum**, beyond
  that you would need paging or search). Shown only with `roles:assign` **and** `roles:read`. Saved in the order
  profile → status → roles, and `PUT /users/:id/roles` only when the set changed. A partial failure keeps what was
  saved and warns (`SUPER_ADMIN_REQUIRED`, `LAST_SUPER_ADMIN`, translated). The roles column updates immediately.
- **`Accept-Language`:** the API client sends it on every request with the current language.
- **Fresh permissions.** The backend applies role changes instantly, but `can()` uses what was read from `/auth/me`.
  `/auth/me` is re-read (a) when the window regains focus after more than 5 s, (b) on any 403, and (c) when the
  signed-in user edits themselves (their roles, or the permissions of a role they hold). Menu and guards react, and
  losing the permission of the current page sends the user to `/403`.

## shadcn/ui

The components are copied into `src/components/ui` with a pinned version of the shadcn CLI (`shadcn.lock.json`, holding
the licence and the SHA-256 of every file). To update: `npm run ui:update` (or `npm run ui:update -- --version X.Y.Z`),
review `git diff` and run `npm run verify`. To add a component, add its name to `components` in the lock and run
`ui:update` again. A test fails if a copied file changes, is extra or is missing, or if a dependency has a disallowed
licence. The shadcn registry imports `cn` from the `cn` package; `ui:update` redirects it to `@/lib/utils` (which
re-exports it) so you can customise it in one place.
