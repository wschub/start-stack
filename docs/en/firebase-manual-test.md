# Manual test: the frontend with a real Firebase

Walk through registration, sign-in and password recovery by hand in a project generated with
`--auth firebase` and one of the two web apps, React or Next.js, against a real Firebase project. The automated tests use a faked SDK: this
checks what they cannot. Español: [prueba manual](../es/prueba-firebase.md).

Allow about 45 minutes, plus the 2-hour wait in step 12b. With Next.js, do section 7 too.

> ⚠️ Use a **disposable** Firebase project. Do not paste the private key, a token or a password link into a chat, an issue
> or a screenshot: whoever opens that link chooses the account's password. To report a failure, describing what you see
> is enough.

## 1. Prepare Firebase

In the [Firebase console](https://console.firebase.google.com):

1. Create a project (the free Spark plan is enough).
2. _Authentication → Sign-in method_: enable **Email/Password**.
3. _Authentication → Settings_:
   - **Email enumeration protection**: on.
   - **Password policy**, for step 1. Set all three and save:
     - enforcement mode **Require enforcement**;
     - minimum length **12**;
     - **require an uppercase character**. The minimum of 12 alone proves nothing: the web app already asks for 12, and
       Firebase would accept `onlylowercase1`, which has 14 characters and a number but no uppercase letter.
   - **Authorized domains**: add `localhost` if it is missing. Projects created after 28 April 2025 do not have it; email and
     password may not need it, but this rules it out as a cause.
4. _Project settings → General → Your apps_: register a **web** app. The three frontend values come from there.
5. _Project settings → Service accounts_: generate a private key. Keep the JSON **outside the repository and the generated
   project**, and restrict it with `chmod 600`.

Do not restrict the API key yet: with a wrong restriction, failures look like the application's fault.

You also need **three real mailboxes** you can open, different from the super administrator's email: one for steps 2–11, one
for 12a and one for 12b. The half-finished registration (optional) needs a fourth. If your provider supports aliases
(`name+one@…`), they work.

## 2. Generate the project from the repository

From the repository, not from npm: the published version may not have this combination yet. You need Node 24+ and Docker
running.

```bash
REPO=/path/to/start-stack                        # your clone, on an up-to-date main
(cd "$REPO" && git switch main && git pull --ff-only)
(cd "$REPO/cli" && npm ci)

TRIAL=$(mktemp -d "$HOME/fb-trial.XXXXXX")       # disposable folder, outside the repository
cd "$TRIAL"
node "$REPO/cli/src/bin.ts" create fb-web --auth firebase --frontend react-vite -y
cd fb-web
```

For the Next.js web app, replace `react-vite` with `next`.

`-y` uses the hexagonal architecture (add `--architecture ddd`, `clean` or `mvc` for another one), installs the
dependencies, starts Postgres and applies the migrations.

## 3. Fill in the `.env` files

Do it **before the first start**: `PUBLIC_REGISTRATION` is only the setting's initial value.

| File            | Variable                          | What to put                                                            |
| --------------- | --------------------------------- | ---------------------------------------------------------------------- |
| `backend/.env`  | `FIREBASE_PROJECT_ID`             | `project_id` from the JSON                                             |
| `backend/.env`  | `FIREBASE_CLIENT_EMAIL`           | `client_email` from the JSON                                           |
| `backend/.env`  | `FIREBASE_PRIVATE_KEY`            | `private_key` from the JSON: one line, in double quotes, with its `\n` |
| `backend/.env`  | `PUBLIC_REGISTRATION`             | `true`                                                                 |
| `backend/.env`  | `FIREBASE_REQUIRE_EMAIL_VERIFIED` | `true`                                                                 |
| `backend/.env`  | `CORS_ORIGINS`                    | Already set to the web app's address: leave it                         |
| `frontend/.env` | `VITE_FIREBASE_API_KEY`           | `apiKey` of the web app                                                |
| `frontend/.env` | `VITE_FIREBASE_AUTH_DOMAIN`       | `authDomain` of the web app                                            |
| `frontend/.env` | `VITE_FIREBASE_PROJECT_ID`        | `projectId` of the web app: the same project as the backend            |

With Next.js the last three are `FIREBASE_WEB_API_KEY`, `FIREBASE_WEB_AUTH_DOMAIN` and `FIREBASE_WEB_PROJECT_ID`, also in
`frontend/.env`. Set `SESSION_COOKIE_TTL_SECONDS=300` in `backend/.env` as well, for section 7.

Check it from the root of `fb-web` (it never prints the values):

```bash
node "$REPO/cli/src/bin.ts" doctor
```

It must end with `Everything is in place.`

## 4. Start order

```bash
# Terminal 1, in fb-web
(cd backend && npm run admin:create)     # super administrator; 12+ characters with an uppercase letter
(cd backend && npm run dev)              # API on :3000

# Terminal 2, in fb-web
(cd frontend && npm run dev)             # web on :5173
```

With Next.js the web app is on :3001. Start it **built**, with `(cd frontend && npm run build && npm start)`: `npm run dev` uses a
weaker security policy and its timings are not valid.

If Postgres is not up: `docker compose --env-file backend/.env up -d --wait postgres` and
`(cd backend && npm run db:migrate)` before `admin:create`.

Open <http://localhost:3000/health/ready> (it must say `ready`) and <http://localhost:5173> (<http://localhost:3001> with Next.js). Keep the Firebase console
next to it, on _Authentication → Users_, and reload it after each step.

## 5. The steps

The texts are those of the English interface (language button in the header).

| #   | Action                                                                                                                                   | In the web app                                                                                                | In the Firebase console       |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| 1   | On `/register`, try the password `short` (rejected by the web app) and then `onlylowercase1` (rejected by Firebase: no uppercase letter) | "Use between 12 and 128 characters."; then "The password does not meet the security requirements…"            | No new account                |
| 2   | Register with a valid password                                                                                                           | "Verify your email", with your address                                                                        | The account appears           |
| 3   | Press "I have verified it" without opening the link                                                                                      | "The email is not verified yet…"                                                                              | No changes, no duplicates     |
| 4   | Press "Resend email"                                                                                                                     | "Email sent again." and another message arrives (check spam)                                                  | No changes                    |
| 5   | Open the link in the most recent email, go back to the web app and press "I have verified it"                                            | It goes to sign-in: "Account created. Sign in to continue."                                                   | The same account              |
| 6   | Sign in and reload the page                                                                                                              | "Your account has no permissions yet" (expected: it has no role). After reloading, the session is still there | The last sign-in date changes |
| 7   | Open the web app in another tab and sign out in one of them                                                                              | Both go back to sign-in, and reloading does not bring the session back                                        | No changes                    |
| 8   | "Forgot your password?" with your email                                                                                                  | "If there is an account with that email, we have sent instructions to it." and the message arrives            | No changes                    |
| 9   | The same with an email that has no account                                                                                               | Exactly the same text as in 8                                                                                 | No account appears            |
| 10  | Open the link from step 8 and choose a new password                                                                                      | Firebase's page, with the console's password policy                                                           | The same account              |
| 11  | Sign in with the old password and then with the new one                                                                                  | "Incorrect email or password." and then it signs in                                                           | The last sign-in date changes |
| 12a | Sign in as super administrator → _Users → New user_, with another mailbox. Open the link in a private window                             | The link is shown only once, with a warning that it expires. The person chooses a password and signs in       | The account appears           |
| 12b | Create another user with another mailbox, keep the link and open it about 2 hours later                                                  | Firebase should say that the link expired. If it still works, do **not** choose a password, and note it down  | The account is still there    |
| 12c | With that same user, who never had a password: "Forgot your password?"                                                                   | The email arrives, they choose a password and sign in                                                         | The same account              |

The most telling ones are **6** (the API accepts a real Firebase token) and **12c** (someone who lost their link can get
in without help).

**Optional, half-finished registration.** Register with another email and, on "Verify your email", reload the page.
Register again with the same details and the same password: it must return to that screen without creating a second
account in the console.

## 6. Session cookie

The Next.js web app uses it; the React one does not. With a React project only the API is tested. A program does what that server would do and checks every answer.
It never shows tokens, cookies or the password. It takes less than a minute.

> Done once, on 28 December 2026, with the hexagonal architecture and a wider set of checks than this one: 22 cases, all
> passed ([result and what is still untested](usage-guide.md#session-cookie)). What helps most now is repeating it with `ddd`,
> `clean` or `mvc`, doing point 6 and measuring from a deployed server.

With a Next.js project the web app must be running too: the program detects it and repeats the important checks through it.

1. In `backend/.env` set `SESSION_COOKIE_ENABLED=true` (already set with Next.js) and `SESSION_COOKIE_TTL_SECONDS=300` (5 minutes, the minimum) and
   restart the API.
2. Run it with the super administrator's account or the one from step 11:

```bash
# In fb-web; read -s does not show the password
export CHECK_EMAIL=you@example.com
read -rs CHECK_PASSWORD && export CHECK_PASSWORD
node "$REPO/cli/scripts/check-session-cookie.ts"
```

3. It must end with `All checks passed.`: the cookie is created and identifies the user, a tampered one is rejected, writes
   without CSRF or from another origin get 403, `logout` does not cancel a copy and `logout-all` ends every session.
4. **Latency.** Note down the two lines it prints, `Bearer` and `cookie`: the difference is the cost of asking Firebase on
   every request. From a local network the medians were about 10 ms and 160 ms. It depends on your network: if you can,
   measure also from where the API will run.
5. Run it again with `--slow` at the end (about 6 minutes): it also checks that an expired cookie is rejected
   (`SESSION_EXPIRED`) and that a sign-in more than 5 minutes old does not open another session.
6. **Permission** (optional). With a service account that lacks `firebaseauth.users.createSession`, `POST /auth/session` must
   answer 500, with the reason in the API's log, and create no cookie.

When you finish, `unset CHECK_EMAIL CHECK_PASSWORD`. With React, set `SESSION_COOKIE_ENABLED=false` again; with Next.js leave it at
`true`.

## 7. The Next.js web app

With the built web app (section 4), `SESSION_COOKIE_TTL_SECONDS=300` and the browser console open. Tick off each point:

1. **Full walk-through.** The steps in section 5, on <http://localhost:3001>. The session lasts 5 minutes: being asked to sign in
   again is normal.
2. **Program.** The one in section 6, with the super administrator's account, first without `--slow` and then with it. Through the web
   app, it checks that with a forged cookie `/users` goes to the sign-in page with no data and a write gets 401; the CSRF
   protection; `logout`, `logout-all` and expiry. Note down the timings of `/profile` and `/`.
3. **Forged cookie, by hand** (optional). In _Application → Cookies_, change a letter in the middle of the last part of `__session`
   and reload `/users`: "Your session has ended".
4. **Revocation.** Sign in with the same account in two browsers. In one, user menu → "Sign out on all devices"; in the other, go to
   another page: it asks you to sign in. Then, with another person signed in on the second browser, deactivate them from
   _Users_: when they change page, they are signed out.
5. **Expiry.** Sign in, wait more than 5 minutes and go to another page: "Your session has ended".
6. **CSP.** Go through every screen and open its panels, menus and dialogs. The console must show no _Content Security Policy_
   message.
7. **Another architecture.** Stop everything, generate another project with another name and `--architecture ddd`, `clean` or `mvc`,
   and repeat point 2. `admin:create` with the same email links the account that already exists in
   Firebase and does not change its password.
8. **Restricted API key.** Leave it for last: with a restricted key, the program in section 6 cannot sign in. In Google Cloud →
   _APIs & Services → Credentials_, restrict the key to `http://localhost:3001/*` and your `FIREBASE_WEB_AUTH_DOMAIN`, wait a
   few minutes and repeat: sign in, register and recover the password to the end.

This is a local test. Latency from a deployed server and [`CLIENT_IP_HOPS`](usage-guide.md#client_ip_hops) with real proxies remain
unchecked.

## 8. If something fails

Write down the step number, what you expected, the text you got and, from the browser's _Network_ tab, the path and HTTP
status of the failed request. Do not copy headers, bodies or links.

| What you see                                                 | Usual cause                                                                                    |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| The React app names `VITE_FIREBASE_*` variables, not sign-in | They are missing in `frontend/.env`; after filling them in, restart `npm run dev`              |
| The Next.js app does not start and names a variable          | It is missing or wrong in `frontend/.env`. The value is not shown                              |
| The API does not start                                       | A `FIREBASE_*` variable is missing or the private key lost its `\n`                            |
| Firebase sign-in works but the API answers 401               | The two folders point to different projects: run `doctor`                                      |
| "Create one" does not appear on the sign-in page             | The API started before `PUBLIC_REGISTRATION=true` was set: open it in _Settings_               |
| `onlylowercase1` is accepted in step 1                       | The console policy does not require an uppercase letter or is not enforced. Delete the account |

## 9. Clean up

1. Stop the API and the web app with Ctrl+C. In `fb-web`: `docker compose --env-file backend/.env down -v` (deletes only this
   test's database).
2. In Google Cloud → _IAM & Admin → Service accounts → Keys_, delete the key you generated: deleting the JSON does not
   invalidate it. Then delete the JSON.
3. Delete the `$TRIAL` folder and, if you will not reuse it, the Firebase project.
