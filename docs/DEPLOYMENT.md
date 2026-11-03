# Deployment

## Current state (read this first)

**Ledgerly is not deployed to Vercel.** The private GitHub repository exists at
<https://github.com/sagarxettri000/ledgerly-personal-finance>. There is no Vercel project/deployment
and no hosted PostgreSQL database (this machine has neither `psql` nor Docker). The app is
SQLite-backed, so deploying it to Vercel as-is would lose data on a cold start. That deployment was
deliberately not performed.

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
cp .env.example .env
npm run db:migrate
npm run dev
```

Environment variables (all optional locally):

| Name | Default | Purpose |
| --- | --- | --- |
| `DATABASE_PATH` | `./data/ledgerly.db` | SQLite file location |
| `UPLOAD_DIR` | `./data/uploads` | Private receipt storage |
| `SESSION_TTL_DAYS` | `30` | Session lifetime |
| `DEV_SHOW_AUTH_LINKS` | `1` | Development-only auth token visibility |

The database file and uploads are git-ignored. Deleting `./data` resets the app.

---

## Moving to PostgreSQL + Vercel

This is the intended production shape, and it is **not executed or verified**. The repository and
CI workflow are in place; the missing prerequisite is a managed PostgreSQL database and the data
layer port.

1. **Provision PostgreSQL** (Supabase, Neon, RDS). Record the pooled and direct connection strings.
2. **Port the data layer** following `docs/DATABASE.md` (pg-core schema, async transactions,
   RLS policies). Re-run the ledger suite against Postgres and require it to pass.
3. **Migrate data** with a one-off script that replays users, accounts, categories, journal entries
   and lines in order; reconcile with `findLedgerProblems` for every user.
4. **Environment variables** in Vercel (Production and Preview separately):
   - `DATABASE_URL` (pooled)
   - `DIRECT_URL` (migrations)
   - `UPLOAD_DIR` or an object-storage bucket for receipts (Vercel's filesystem is ephemeral)
   - `SESSION_TTL_DAYS`
   - `APP_URL`
5. **Storage**: replace the local filesystem adapter in `src/server/services/attachments.ts` with a
   private bucket (signed URLs or authenticated streaming). Do not place receipts in `public/`.
6. **Email**: implement a transactional provider for verification and reset tokens. Until then,
   those flows cannot complete for real users. Never enable `DEV_SHOW_AUTH_LINKS` in production.
7. **Background jobs**: schedule `syncNotifications` (and future bill reminders) with a cron job.
   The generator is safe to run repeatedly thanks to dedupe keys.
8. **Monitoring**: add Sentry (server + client) with PII scrubbing, uptime checks on `/api/health`,
   and alerts on 5xx and repeated auth failures.
9. **Deploy**: connect the repository to Vercel, set Preview/Production environments, run migrations
   against the direct URL as a release step, then verify the deployed origin.

### Pre-deployment checklist

- [ ] PostgreSQL migrations applied and ledger tests pass against Postgres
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

- Node runtime is required for `better-sqlite3`; after the Postgres port, no native SQLite
  dependency remains.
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
