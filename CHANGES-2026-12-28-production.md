# Production hardening (28 Dec 2026)

Includes the income feature: run `migrations/2026-12-28c_income.sql` before deploying.

- **Sign-in with third-party cookies blocked**: the session cookie is now "Partitioned" (`config/cookie.js`).
- **Database**: every query has a time limit (`DB_QUERY_TIMEOUT_MS`, 15 s). Dropped idle connections are retried for reads only.
- **Speed**: services, articles and videos are remembered for a minute and still shown if the database is down. Dashboards and free times ask the database in parallel.
- **Input**: bad ids, broken addresses, duplicate sign-ups and impossible ticket values get a clear 4xx instead of a 500.
- **Sign-in limit**: 10 tries per account per network, 100 per network (`LOGIN_IP_RATE_LIMIT`).
- **Headers**: security headers added, framework name hidden.
- **Backups**: the nightly job encrypts the backup and fails when its secrets are missing. New secret: `BACKUP_PASSPHRASE`. See `docs/OPERATIONS.md`.
- **Packages**: known vulnerabilities down from 22 to 4 (none high or critical); unused `nodemailer` removed.
- Admin → `GET /api/health/metrics` shows `your_ip`. It should be your own public IP.

Delete these old files: `test-ws.js`, `scripts/debug/test-ws.js`.
