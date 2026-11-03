# Deployment

## Current state (read this first)

**Ledgerly is not deployed to Vercel.** The private GitHub repository exists at
<https://github.com/sagarxettri000/ledgerly-personal-finance>. There is no Vercel project/deployment
or hosted PostgreSQL database. Local development and automated tests use PGlite; the application
also supports managed PostgreSQL through `DATABASE_URL`. A production deployment has not been
configured or verified, and local receipt storage is not suitable for an ephemeral serverless
filesystem.

Verified locally:

- `npm run typecheck` — passes
- `npm run lint` — passes
- `npm run build` — passes (26 routes)
- `npm test` — 44/44
- `npm run test:e2e` — 1/1 Chromium journey (two users, ledger, isolation, 320px, axe)
- `npm audit --omit=dev` — 2 residual Next/PostCSS advisories; `--force` would perform a breaking
  Next 16 upgrade and was not applied

---

## Local setup

```bash
npm install
npm run db:migrate
npm run dev
```

Environment variables:

| Name | Default | Purpose |
| --- | --- | --- |
| `DATABASE_PATH` | `./data/ledgerly-pg` | Local PGlite data directory |
| `DATABASE_URL` | unset | Managed PostgreSQL connection; takes precedence over PGlite |
| `DATABASE_URL_UNPOOLED` | unset | Direct connection used for migrations when configured |
| `UPLOAD_DIR` | `./data/uploads` | Private receipt storage |
| `SESSION_TTL_DAYS` | `30` | Session lifetime |
| `DEV_SHOW_AUTH_LINKS` | `1` | Development-only auth token visibility |

The database directory and uploads are git-ignored. `npm run db:reset` removes only local database
and upload paths inside `./data`, and refuses to run when a PostgreSQL URL is configured.

---

## Production deployment prerequisites

The PostgreSQL runtime is implemented, but deployment is **not executed or verified**. Before
deploying:

1. **Provision PostgreSQL** (Supabase, Neon, RDS). The managed service itself has not been tested
   here; the same PostgreSQL migrations and query paths are tested with PGlite.
2. **Configure environment variables** in Vercel (Production and Preview separately):
   - `DATABASE_URL` (pooled)
   - `DATABASE_URL_UNPOOLED` (direct connection for the migration command)
   - `UPLOAD_DIR` or an object-storage bucket for receipts (Vercel's filesystem is ephemeral)
   - `SESSION_TTL_DAYS`
   - `APP_URL`
3. **Storage**: replace the local filesystem adapter in `src/server/services/attachments.ts` with a
   private bucket (signed URLs or authenticated streaming). Do not place receipts in `public/`.
4. **Email**: implement a transactional provider for verification and reset tokens. Until then,
   those flows cannot complete for real users. Never enable `DEV_SHOW_AUTH_LINKS` in production.
5. **Background jobs**: schedule `syncNotifications` (and future bill reminders) with a cron job.
   The generator is safe to run repeatedly thanks to dedupe keys.
6. **Monitoring**: add Sentry (server + client) with PII scrubbing, uptime checks on `/api/health`,
   and alerts on 5xx and repeated auth failures.
7. **Deploy**: connect the repository to Vercel, set Preview/Production environments, run
   `npm run db:migrate` as a release step, then verify the deployed origin.

### Pre-deployment checklist

- [ ] Managed PostgreSQL connection and migrations verified
- [ ] `npm audit --omit=dev` reviewed
- [ ] Secrets in the platform store, not in git
- [ ] HTTPS + HSTS enabled; secure cookies confirmed
- [ ] CSP and cross-origin headers added
- [ ] Receipt storage private, with signed or authenticated access
- [ ] Email provider configured and tested end to end
- [ ] Two-account isolation retested on the deployed origin
- [ ] Backup schedule running; restore rehearsed
- [ ] Error monitoring receiving events
- [ ] Rate limits verified at the edge

---

## Vercel configuration notes

- Node runtime is required for the PostgreSQL driver and filesystem receipt operations.
- Production fails closed unless `DATABASE_URL`/`POSTGRES_URL` or an explicit persistent
  `DATABASE_PATH` is configured; do not rely on ephemeral PGlite storage for Vercel.
- Set the build command to `npm run build` and the install command to `npm ci`.
- Do not run `npm run db:migrate` at runtime from multiple instances. Run it once as a release step
  or a dedicated job with the direct connection string.
- Preview deployments should use a separate database or schema; never point previews at production
  financial data.

---

## Rollback

1. Redeploy the previous Vercel build (instant, no data change).
2. If a migration is at fault, restore the database to the pre-migration backup and redeploy the
   matching build. Drizzle migrations are forward-only here; do not hand-edit applied files.
3. Communicate the recovery window; never partially restore a ledger.

---

## What not to claim

Do not describe the application as "production-ready", "verified on Vercel", or "backed by
PostgreSQL" until steps 1–9 have actually been executed and verified.
