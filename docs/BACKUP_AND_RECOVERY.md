# Backup and recovery

## What must be protected

1. The database (accounts, ledger, budgets, users).
2. Receipt files in `UPLOAD_DIR` (default `./data/uploads`).
3. Environment configuration (not committed; stored in a secret manager in production).

Losing the database loses the ledger. Losing receipts is recoverable in meaning but not in files.

---

## Local SQLite

### Online backup (safe while the app runs)

```bash
mkdir -p backups
node -e "const D=require('better-sqlite3');const db=new D('./data/ledgerly.db');db.backup('./backups/ledgerly-'+Date.now()+'.db').then(()=>console.log('backup complete')).catch(e=>{console.error(e);process.exit(1)})"
```

`db.backup()` uses SQLite's backup API and produces a consistent snapshot even with WAL enabled.
Do **not** copy `ledgerly.db` with `cp` while writes are in flight; copy the `-wal` and `-shm` files
too if you must use the filesystem.

### Offline copy

Stop the app, then copy `ledgerly.db` plus any `-wal`/`-shm` files.

### Restore

```bash
# stop the app first
cp backups/ledgerly-<timestamp>.db data/ledgerly.db
rm -f data/ledgerly.db-wal data/ledgerly.db-shm
npm run db:migrate
npm run dev
```

Verify with:

- sign in,
- open the dashboard and compare net worth,
- open `/transactions` and spot-check the most recent entries,
- run the integrity check below.

### Integrity check

```bash
node -e "const D=require('better-sqlite3');const db=new D('./data/ledgerly.db');console.log(db.pragma('integrity_check'));console.log(db.prepare(\"select je.user_id, jl.currency, sum(jl.debit_minor) d, sum(jl.credit_minor) c from journal_lines jl join journal_entries je on je.id=jl.entry_id group by je.user_id, jl.currency having d<>c\").all());"
```

The second query must return an empty array: any rows mean the ledger is unbalanced and must be
investigated before the system is used again.

### Receipts

```bash
tar -czf backups/uploads-$(date +%Y%m%d).tgz data/uploads
```

Restore by extracting back into `UPLOAD_DIR`. Filenames are random UUIDs; the database holds the
mapping, so restore both together to keep attachments reachable.

---

## Production PostgreSQL (planned)

- Enable automated daily snapshots plus point-in-time recovery on the managed instance.
- Take a manual snapshot before every migration.
- Retention: at least 30 days of daily backups, with one monthly backup retained longer.
- Encrypt backups at rest and restrict access to the operations role.

```bash
pg_dump --format=custom --no-owner --file="backup-$(date +%Y%m%d).dump" "$DIRECT_URL"
pg_restore --clean --if-exists --no-owner --dbname="$DIRECT_URL" backup-<date>.dump
```

Receipts move to private object storage with versioning enabled; replicate to a second region if the
retention policy requires it.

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
