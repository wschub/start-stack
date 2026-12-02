# Security policy

## Reporting a vulnerability

Please **do not open a public issue** for a security problem. Use GitHub's private vulnerability reporting
(_Security → Report a vulnerability_) on this repository. Include what you found, how to reproduce it and
which part is affected (the CLI, a reference backend, the frontend, or a generated project).

You can expect an acknowledgement within a few days. This is a small open-source project maintained in spare
time, so there is no formal SLA; fixes for confirmed issues are prioritised over features.

## Supported versions

The project is pre-1.0 (`0.x`). Only the latest release and the `main` branch receive fixes.

## Scope

In scope: the `start-stack` CLI, the reference backends (`hex-mockup`, `ddd-mockup`, `clean-mockup`,
`mvc-mockup`) and the Firebase variant, the reference frontend (`front-mockup`), and the projects they
generate with their documented defaults (authentication, sessions, password reset, roles and permissions,
application settings, rate limiting, security headers).

Out of scope: vulnerabilities in third-party dependencies that are already tracked upstream (Dependabot
covers those), problems that need the project to be deployed against its documentation (for example
`NODE_ENV=production` without HTTPS), and the example secrets in `.env.example` files (they are
placeholders and the apps refuse to start with them).

## Notes for people who deploy a generated project

- Set a real `JWT_ACCESS_SECRET` (32+ random characters); never commit `.env`.
- Public registration is **closed by default**. Open it only if you want anyone to create an account, and
  prefer a read-only default registration role.
- Set `TRUST_PROXY` correctly behind a proxy so the rate limits see the real client address.
- With several instances, a settings change reaches the others within `SETTINGS_CACHE_TTL_SECONDS` (5 s).
