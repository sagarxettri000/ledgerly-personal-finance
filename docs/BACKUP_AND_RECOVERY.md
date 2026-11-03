# Backup and recovery

## What must be protected

1. The database (accounts, ledger, budgets, users).
2. Receipt files in `UPLOAD_DIR` (default `./data/uploads`).
3. Environment configuration (not committed; stored in a secret manager in production).

Losing the database loses the ledger. Losing receipts is recoverable in meaning but not in files.

---

## Local PGlite

Stop the app before copying the configured `DATABASE_PATH` directory. Copy it together with
`UPLOAD_DIR` (default `./data/uploads`) and keep both copies access-controlled. Do not copy the
database directory while the app is running.

### Restore

Stop the app, preserve the current database directory for investigation, restore the backed-up
database and uploads to their configured paths, then run `npm run db:migrate` and start the app.

Verify with:

- sign in,
- open the dashboard and compare net worth,
- open `/transactions` and spot-check the most recent entries,
- run the integrity check below.

### Integrity check

Run `npm test` against the real migrations after restoring, then sign in and reconcile every user's
trial balance before reopening writes. Any imbalance must be investigated before the system is used.

### Receipts

```bash
tar -czf backups/uploads-$(date +%Y%m%d).tgz data/uploads
```

Restore by extracting back into `UPLOAD_DIR`. Filenames are random UUIDs; the database holds the
mapping, so restore both together to keep attachments reachable.

---

## Managed PostgreSQL

- Enable automated daily snapshots plus point-in-time recovery on the managed instance.
- Take a manual snapshot before every migration.
- Retention: at least 30 days of daily backups, with one monthly backup retained longer.
- Encrypt backups at rest and restrict access to the operations role.

```bash
pg_dump --format=custom --no-owner --file="backup-$(date +%Y%m%d).dump" "$DIRECT_URL"
pg_restore --clean --if-exists --no-owner --dbname="$DIRECT_URL" backup-<date>.dump
```

Production PostgreSQL and object-storage backups have not been configured or verified in this
environment. Receipts should use private object storage with versioning; replicate to a second
region if the retention policy requires it.

---

## Recovery procedure

1. **Stop writes.** Put the app in maintenance mode or scale to zero.
2. **Assess.** Identify the last known-good timestamp and the failing change.
3. **Snapshot the current state** before restoring anything, so the failed state can be examined.
4. **Restore** the most recent backup that predates the incident.
5. **Reconcile.** Run the trial-balance query above, and `findLedgerProblems` per user via a script.
6. **Replay** any recoverable records from exports or logs — never invent entries.
7. **Verify** sign-in, dashboard totals, a transaction's journal lines and a report.
8. **Resume** writes and record an incident note with the recovery window.
9. **Fix the cause** and add a regression test before closing the incident.

### Recovery objectives (targets, not measured)

- RPO: 24 hours with daily backups; 15 minutes if PITR is enabled.
- RTO: 1–2 hours for a managed database restore.

These are goals. No restore drill has been performed in this environment.
