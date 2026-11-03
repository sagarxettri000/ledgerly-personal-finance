# Security

## Threat model

| Threat | Exposure | Mitigation |
| --- | --- | --- |
| Credential stuffing / brute force | `/login` | scrypt hashing, DB-backed sliding window (8 failures/15 min per email, 30 per IP), generic error text |
| Session theft | Cookie | httpOnly, sameSite=lax, secure in production, hashed session tokens, expiry, per-device revocation |
| Horizontal privilege escalation | Every read/write | Ownership predicates in every service query; foreign ids return 404; isolation tests |
| CSRF | Server actions | Next.js same-origin action protocol + sameSite cookie; file routes are GET-only and session-scoped |
| SQL injection | All queries | Drizzle parameter binding and tagged SQL templates; no string interpolation of user input |
| XSS | Descriptions, notes, filenames | React escaping; no `dangerouslySetInnerHTML`; attachment names rendered as text |
| Malicious uploads | Receipts | MIME allowlist, 5 MB cap, random stored names, storage outside `public/`, `nosniff`, sandbox CSP on download |
| Path traversal | Receipt download | Stored name is generated; resolved path must stay inside the upload root |
| Formula injection | CSV export/import | Export prefixes dangerous cells with `'`; imports are parsed, not evaluated |
| Enumeration | Login, password reset, detail pages | Generic messages; identical response for unknown emails |
| Open redirect | Auth flows | No user-supplied redirect targets are honoured |
| Secret leakage | Repository | No secrets required to run; `.env` ignored; no keys in client bundles |
| Dependency risk | Supply chain | Pinned ranges and lockfile; `npm audit` recorded below |
| Denial of service | Auth, imports | Password length cap, CSV size cap, pagination caps, SQL window limits |
| Database exposure | Local database directory / managed database | PGlite data lives under `./data`, outside the web root and git-ignored; managed PostgreSQL access is configured by server-only environment variables |

## Implemented controls

- **Passwords** — scrypt, N=32768, r=8, p=1, 64-byte key, 16-byte random salt, parameters stored with
  the hash, constant-time comparison.
- **Sessions** — 32-byte random token, only its SHA-256 hash stored; cookie holds the raw token;
  expiry default 30 days; logout and password change revoke sessions. Sign-out uses a same-origin
  `POST /api/logout` route that checks `Origin`, revokes the row and expires the cookie.
- **Authorization** — every service resolves resources by `(id, userId)`. There is no "admin"
  bypass, and no endpoint accepts a user id from the client.
- **Validation** — Zod for action payloads plus domain rules in services (positive amounts, valid
  dates, category kind matching, balanced entries).
- **Money safety** — integer minor units, safe-integer checks, explicit overflow handling.
- **Audit logging** — registrations, logins, transaction create/update/void, password changes, resets,
  profile changes and account deletion.
- **Headers** — `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`,
  `Permissions-Policy`, no DNS prefetch. No CSP is set globally yet (see gaps).
- **Error hygiene** — unexpected errors are logged, never returned; the UI shows a digest only.
- **Uploads** — private directory (`UPLOAD_DIR`, default `./data/uploads`), excluded from git and
  never served statically.

## Not implemented / residual risk

These are real gaps and are listed rather than glossed over:

1. **No MFA.** A stolen password plus a live session is sufficient to sign in.
2. **No email delivery**, so password reset and verification cannot be completed in production
   without integrating a provider. Tokens are stored securely but not delivered.
3. **No CSP header.** A strict nonce-based CSP should be added at the edge; untested here.
4. **No distributed rate limiting.** The limiter is database-backed and works per instance; a
   serverless deployment with many instances still shares the database, but this was not load-tested.
5. **No encryption at rest** is provided by the local PGlite store; production should use a managed
   PostgreSQL service with encryption and point-in-time recovery.
6. **No automated dependency audit in CI.** CI runs typecheck, lint, tests and build, but dependency
   advisories must still be reviewed with `npm audit`.
7. **No penetration test.** Nothing in this repository should be described as audited or compliant.
8. **No GDPR/CCPA compliance programme.** Account deletion anonymises and deactivates; it is not a
   substitute for a legal review.
9. **Service worker** caches only static assets, but a compromised origin can still serve malicious
   JS; standard web threat model applies.
10. **PostgreSQL row-level security is not enabled.** Ownership is enforced in the application
    layer and covered by isolation tests; a database-level RLS policy would be an additional control.

## Operational recommendations before production

- Deploy behind HTTPS with HSTS.
- Move secrets to the platform's secret manager; never commit `.env`.
- Use a managed PostgreSQL instance with encryption and point-in-time recovery.
- Add a CSP, `Cross-Origin-Opener-Policy` and `Cross-Origin-Resource-Policy`.
- Add a WAF or edge rate limit in front of `/login`.
- Enable Sentry (or equivalent) with PII scrubbing, and alert on 5xx and auth failures.
- Schedule nightly backups and rehearse a restore (see `BACKUP_AND_RECOVERY.md`).
- Run `npm audit --omit=dev` on every release and review Dependabot alerts. The current report has
  2 Next/PostCSS advisories; fixing them requires a breaking Next 16 upgrade that has not been done.
- Test account isolation again against the deployed origin, not just locally.

## Reporting

This is a demonstration product. Do not store real banking credentials or highly sensitive records
until the gaps above are closed and an independent review has been performed.
