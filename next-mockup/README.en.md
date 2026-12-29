# next-mockup

Web application with **Next.js 16** (App Router) and Firebase Authentication, for a start-stack API. It has sign-in and
sign-out, registration, password recovery, protected routes, the home page, the profile, and user, role and settings
management.

[Español](README.md)

## Start it

You need Node 24 and a start-stack API with Firebase. In the API's `.env`:

```bash
SESSION_COOKIE_ENABLED=true
CORS_ORIGINS=http://localhost:3001
```

In this folder, fill in `FIREBASE_WEB_*` in `.env`, from the same Firebase project as the API. If there is no `.env`, copy
`.env.example`. Then:

```bash
npm ci
npm run dev                    # http://localhost:3001
npm run verify                 # lint, format, types, tests, build and tests of the built app
```

With a wrong configuration the server exits on startup and names the variable, without showing its value.

## Variables

They are read on the server at startup, not at build time. None of them uses `NEXT_PUBLIC_`.

| Variable         | What it is                                                                                         |
| ---------------- | -------------------------------------------------------------------------------------------------- |
| `API_URL`        | The API's address. The browser never sees it                                                       |
| `APP_ORIGIN`     | This app's public address, without a trailing slash. Every write requires this exact origin        |
| `CLIENT_IP_HOPS` | Trusted proxies in front of this app. `0`: nobody's IP is sent                                     |
| `PROXY_SECRET`   | The same as in the API. Required if `CLIENT_IP_HOPS` is not `0`. It goes in `.env.local`           |
| `FIREBASE_WEB_*` | Firebase web configuration. Not a secret: restrict the API key to your domains in Google's console |

> ⚠️ **`CLIENT_IP_HOPS` is the exact number of proxies.** Too low, and everyone shares the attempt limits. Too high, and
> anyone can make up their IP and get around them.

## Docker

```bash
docker build -t web .
docker run --rm -p 3001:3001 --env-file .env --env-file .env.local -e API_URL=… web
```

- **No `.env` file goes into the image.** `.dockerignore` leaves them out and, if one shows up, the build fails. Next.js copies
  `.env` into the build output, so without this it would end up inside.
- **Configuration is given at startup**, with environment variables: the same image works in any environment. Without the
  required ones, the server exits and says which are missing.
- **The health check** only looks at whether this server answers, not at whether the API is available.

## How the session works

1. The browser signs in to Firebase, in memory only, and sends the ID token to `POST /api/auth/session`.
2. Next.js exchanges it at the API for the `__session` cookie (`HttpOnly`), and the browser forgets the Firebase session.
3. Every protected page asks the API who this is (`requireSession`), also when navigating between pages.

- **`/api` is not an open proxy.** It is the routes in `src/server/api-routes.ts`, and no others, to a fixed address. The only variable part is the identifier. Headers are built from
  scratch: `Host`, `X-Forwarded-*` and other cookies are not forwarded.
- **Bodies:** only the route that declares one accepts it, and they are checked before calling the API: uncompressed JSON, a
  maximum size and the exact fields in `src/server/api-bodies.ts`. If your API accepts one more field, add it there too.
- **CSRF:** every write requires an `Origin` equal to `APP_ORIGIN` and the `X-CSRF-Protection` header. There are no Server
  Actions.
- **Cache:** nothing is stored (`no-store`) for pages, sign-in or `/api`. Lint forbids `"use cache"`, `next/cache` and
  calling `fetch` outside `src/server/api.ts`.
- **Content Security Policy (CSP):** every page carries one with a fresh nonce, built in `src/server/csp.ts`. The browser only
  runs the app's own scripts and only connects to the app and to `identitytoolkit.googleapis.com`, which is what the Firebase SDK
  uses. In production there is no `unsafe-inline` and no `unsafe-eval`.
- **Logs:** an API failure leaves one line with the method, path, status and `requestId`. Never `Authorization`, cookies,
  bodies, identifiers or what someone searches for.
- **A new page** goes in `src/app/(app)/` and starts with `await requireSession("/its-path")`. The layout is not enough:
  Next.js does not run it again when navigating. To show it without a session, add it to `PUBLIC_PAGES` in `src/proxy.ts`.

## Registration and password

- **Registration:** the browser creates the account in Firebase and sends the ID token to `POST /api/auth/register`, with the name
  and language. It does not sign the person in. It is only offered if the API's `public_registration` setting is on.
- **Email verification** (`FIREBASE_REQUIRE_EMAIL_VERIFIED=true` in the API): while the person opens the link, neither the
  password nor the Firebase session is kept, so the password is asked for again afterwards.
- **Password recovery:** the email and the page to choose a new one belong to Firebase. The answer is the same whether the account
  exists or not.
- **Unfinished registration:** it leaves an account in Firebase without a user in the API. Registering again with the same password
  picks it up.

## Users, roles and settings

- **Permissions:** the page checks the ones in `/auth/me` before asking for data. Without the read one (`users:read`, `roles:read` or `settings:read`) it says "Access denied" and asks
  for nothing. Hiding things is only a convenience: the API authorizes every request.
- **Reading** is always done by the server; the browser only calls `/api` to write. The search, filters and page are in the address, so
  they also end up in the browser history and in the logs of any proxy in front of the app.
- **Saving** changes nothing on screen until the API answers and the page is read again.
- **New account link:** if a super admin creates the account, the API returns a link to choose the password. It is shown once, in the
  dialog: it never goes through the address, storage, notifications or logs.
- **Permission catalog:** the API defines it and here you only choose from it. It is requested only for people who can edit roles.
  Saving a role sends only what changed.
- **Settings:** a switch or a list saves when you choose; a field, with its button. Keys longer than 64 characters cannot be changed
  from here.

## Profile

Each person changes their own name, last name and language, with no special permission: the API knows who they are from the cookie.
Only what changed is sent. The saved language becomes the interface language in that browser, and in the others the next time the person signs in; while signed in, the language menu decides. The
email cannot be changed, and the country and the phone are only shown.

## Good to know

- **Latency and quotas.** The API asks Firebase on every request with a cookie, to reject a revoked session right away: about
  150 ms measured from a local network. The home page makes one request and then up to four at once: about 300 ms and five
  checks per visit. The users page makes one request and then two at once: about 320 ms with
  that same delay, and three checks. With heavy traffic, review the
  [Firebase Authentication quotas](https://firebase.google.com/docs/auth/limits).
- **Two projects on `localhost` overwrite each other's cookie.** Cookies ignore ports: signing in to one signs you out of the
  other. Use a private window, or a different name for each (`a.localhost`, `b.localhost`) in `APP_ORIGIN`
  and in its API's `CORS_ORIGINS`.
- **Forged signatures are only tested with a real Firebase.** The emulator issues unsigned cookies, so the automated tests do
  not prove that a cookie with a forged signature is rejected.
- **Signing out** deletes this browser's cookie. A stolen copy works until it expires or the person chooses "Sign out on all
  devices" in the user menu.
- **CSP limits:**
  - `next dev` needs `unsafe-eval` and inline styles, so the policy is weaker there. Check it with `npm run build` and `npm start`.
  - The Firebase emulator (`FIREBASE_AUTH_EMULATOR_HOST`) is only allowed with `next dev`.
  - `strict-dynamic` lets one of the app's scripts load others: it does not protect against a malicious dependency.
  - It does not limit navigation: a link can lead elsewhere.
  - Blocks are not reported anywhere: they only show in the browser console.
  - A font, image or service from another domain is blocked until you add it to `src/server/csp.ts`. Signing in with Google or another
    provider needs more addresses too.

### Recalculating the CSP hashes

Some styles cannot carry a nonce and are allowed by their exact text. Updating Radix or sonner, or adding a `style={…}` rendered on
the server, can make a test fail. Look at what changed first: a hash is a permission.

| Failing test                                    | What to do                                                                                                               |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `cada atributo style del HTML tiene su hash…`   | It shows the attribute's text. Copy it as is into `STYLE_ATTRIBUTES`; the hash is computed. If one is unused, remove it. |
| `los estilos de las librerías son los de las…`  | It shows the new hash. Copy it into `LIBRARY_STYLES`.                                                                    |
| `ninguna pantalla infringe la CSP…` (in Chrome) | It shows the page, directive and file. It is a new style or script: use a CSS class, or the nonce if possible.           |

For a `style` of your own, prefer a CSS class: it needs no hash. To compute one by hand:

```sh
printf '%s' 'pointer-events:none' | openssl dgst -sha256 -binary | openssl base64
```
