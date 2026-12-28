# Fixer API

Backend for [fixerng.app](https://fixerng.app): accounts and sessions, paid
support calls (voice, video, remote desktop), device pickup and repair across
Abuja with a quote/approval flow, Paystack payments, FixBot diagnosis, articles
and DIY videos. Node 20 + Express 5 + MySQL, deployed on Render.

Frontend: [fixer-vite](https://github.com/Dayveed14/fixer-vite).
Operations (backups, rollback, alerts): [`docs/OPERATIONS.md`](docs/OPERATIONS.md).

## Run it locally

```bash
npm ci
cp .env.example .env          # fill in DB_* and the keys you have
# local MySQL/MariaDB without TLS: add DB_SSL=false
npm run db:setup              # creates the database: db/schema.sql + migrations/
npm run dev                   # http://localhost:4000, restarts on changes
```

| Command | What it does |
| --- | --- |
| `npm start` | Production start (`node app.js`) |
| `npm run dev` | Development with nodemon |
| `npm test` | Unit + route tests (database mocked), ~800 tests |
| `npm run test:integration` | Real-database tests: payments, concurrency, sessions, migrations (needs MySQL/MariaDB, see below) |
| `npm run db:setup` | Create the database from `db/schema.sql` + every migration (`-- --reset` to rebuild) |
| `npm run db:backup` / `db:restore` / `db:verify-restore` | Backups — see `docs/OPERATIONS.md` |

### Bookings calendar

Calls, visits and pickups share one calendar with one appointment at a time
(`services/slotService.js`). Hours are in `utils/schedule.js`.

### Integration tests

They build a throwaway database (`fixer_integration`) and run the real app
against it. Point them at any MySQL 8 / MariaDB 10.11+ you can create databases on:

```bash
DB_HOST=127.0.0.1 DB_USER=root DB_PASSWORD=secret npm run test:integration
```

CI runs them on both MySQL 8.0 and MariaDB 10.11.

## Configuration

Every variable is listed in `.env.example`. In production the server refuses
to start without: `JWT_SECRET` (32+ chars), `DB_HOST`, `DB_USER`,
`DB_PASSWORD`, `DB_NAME`, `PAYSTACK_SECRET_KEY`, `RESEND_API_KEY`.

## How it fits together

```
app.js              Express app: CORS allowlist, JSON limits, CSRF guard,
                    request monitoring, routes, error handler, graceful shutdown
routes/             One file per area, mounted under /api/<area>
controllers/        Request handling
models/             Database queries for newer features (Booking, User, PasswordReset,
                    Article, DiyVideo, ContentRun)
services/           paymentService (Paystack verify/fulfil/webhook), pricingService,
                    shipmentLifecycle, videoService (LiveKit), passwordResetService,
                    contentAutomation + contentWriter (Gemini) + youtubeService
                    + stockPhotoService (weekly articles and videos),
                    sessionService,
                    monitor (alerts), mailService (Resend), aiGuard (FixBot limits)
middleware/         auth (sessions/roles), rateLimit, upload (+ Cloudinary)
utils/validate.js   Shared input rules (email, password, lengths, slugs, limits)
db/schema.sql       Base tables;  migrations/  dated changes (+ rollback/)
scripts/            db-setup, backup/restore/verify, debug tools
```

### Sessions and roles

- Login sets an httpOnly cookie (`fixer_token`, 1 day). A Bearer header also works
  for non-browser clients.
- Every request re-checks the account (cached 60 s): deleted accounts, changed
  roles and old sessions after a password change are rejected.
- `PATCH /api/users/me/password` (any role) checks the current password, signs
  out every other session and emails a security notice.
- Forgot password: `POST /api/users/forgot-password` emails a one-time link
  (`APP_URL/reset-password?token=…`, 30 minutes). Only a SHA-256 of the token
  is stored, the answer is the same whether or not the email has an account,
  and resetting signs the account out everywhere. See "Forgot password" below.
- Roles: `user` (customer), `technician`, `admin`. Customers and technicians
  only ever see their own records; admin-only routes use `authorize("admin")`.
- Browser requests that change data must send `X-Fixer-Client: web` (CSRF guard).

### Video calls (LiveKit)

Video bookings are held inside the web app at `/call/<booking id>` (no outside
meeting link). The browser asks `POST /api/bookings/:id/video-token`; the
server checks the caller is the customer, the assigned technician or an admin,
that the booking is a paid, confirmed video call, and that it's within the
call window (15 minutes before the slot to 2 hours after; admins any time).
It then returns a short-lived LiveKit token for room `fixer-booking-<id>`.
When the technician joins, the customer gets a notification.

Set up: create a project at [cloud.livekit.io](https://cloud.livekit.io)
(free tier is enough to start), then set `LIVEKIT_URL` (`wss://…livekit.cloud`),
`LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET`. Without them the endpoint answers
503 "Video calls aren't set up yet". To try it locally:
`livekit-server --dev` and `LIVEKIT_URL=ws://127.0.0.1:7880`,
`LIVEKIT_API_KEY=devkey`, `LIVEKIT_API_SECRET=secret`.

`POST /api/bookings/:id/meeting` still exists for older app versions and
returns the call page's address.

### Forgot password

| Endpoint | Body | Answer |
| --- | --- | --- |
| `POST /api/users/forgot-password` | `{ email }` | Always 200 with the same message |
| `POST /api/users/reset-password/verify` | `{ token }` | `{ valid, email }` (partly hidden) or 400 `INVALID_LINK` |
| `POST /api/users/reset-password` | `{ token, password }` | 200, or 400 `INVALID_LINK` / password problem |

Links expire after `PASSWORD_RESET_MINUTES` (30), work once, and a new link
cancels the previous one. An account gets at most `PASSWORD_RESET_MAX_PER_HOUR`
(3) emails an hour; requests are also rate-limited per IP. Needs the
`2026-11-06a_password_resets` migration.

### Weekly content (AI articles + YouTube videos)

Every Monday morning GitHub Actions (`.github/workflows/weekly-content.yml`)
calls `POST /api/automation/weekly`. The backend then:

- **Writes and publishes one article.** Google Gemini (free tier, the same
  `GEMINI_API_KEY` as FixBot) picks a fresh topic, avoiding existing titles, and
  writes 700–1000 words. A cover photo comes from Pixabay and is copied into
  Cloudinary. The article goes live under the first admin account (or
  `CONTENT_AUTHOR_EMAIL`), and `ADMIN_EMAIL` gets an email with the link.
  Set `CONTENT_ARTICLE_STATUS=draft` to review articles before they go live.
- **Finds YouTube DIY videos as drafts** (2 a week). Gemini picks topics, the
  YouTube API finds well-watched tutorials that allow embedding, and Gemini
  writes the notes. They wait in Admin → Videos for you to publish or delete.
  The same YouTube video is never added twice.

Each part runs at most once every `CONTENT_EVERY_DAYS` (7), so a retry or
a second trigger doesn't post twice. Admins can also run either part now, and
see the history, from the admin Articles and Videos pages.

Set up (all free):

1. **Gemini:** already set (`GEMINI_API_KEY`).
2. **Pixabay:** sign up free at pixabay.com, open pixabay.com/api/docs (your key is shown
   there once you're logged in) → `PIXABAY_API_KEY` on Render. Photos are copied into
   Cloudinary because Pixabay doesn't allow linking to its images permanently.
3. **YouTube:** console.cloud.google.com → create a project → APIs & Services →
   enable "YouTube Data API v3" → Credentials → Create API key (restrict it to
   that API) → `YOUTUBE_API_KEY` on Render. The free quota is 10,000 units a day;
   a weekly run uses a few hundred.
4. **The trigger:** make a long random key (e.g. `openssl rand -hex 32`). Put it
   in Render as `CONTENT_AUTOMATION_KEY`, and in GitHub as the
   `CONTENT_AUTOMATION_KEY` secret (repo Settings → Secrets and variables → Actions).
5. Run the migration `2026-12-03a_content_automation.sql`.
6. Optional: `VERCEL_DEPLOY_HOOK_URL` (Vercel → Settings → Git → Deploy Hooks)
   so the website rebuilds and the sitemap lists each new article.

**Starter articles:** Admin → Articles → "Add 10 starter articles" (or
`npm run seed:articles`) publishes ten ready-written guides
(`db/seed/starterArticles.js`: surges, overheating, batteries, slow Windows,
phishing, backups, Wi-Fi, buying used, phone storage, liquid spills) so the
blog isn't empty on day one. The button adds Pixabay covers when
`PIXABAY_API_KEY` is set; on the command line add `-- --photos`, or
`-- --dry-run` to preview. Safe to run twice (existing slugs are skipped).

Test it: GitHub → Actions → Weekly content → Run workflow (tick "force"), or
use the buttons in the admin pages.

On the free tier Google may use what's sent to Gemini to improve its
products. That's fine for public blog content; nothing private is sent.

### Payments (Paystack)

1. `POST /api/payments/initialize` — the server prices the request (booking,
   pickup, repair quote, return delivery) and records a pending payment.
2. The customer pays in the Paystack popup.
3. The booking/shipment/approval request includes the reference; the server
   verifies it with Paystack, checks amount, currency, owner and details, then
   creates the record in one transaction. A payment can be used exactly once.
4. `POST /api/payments/webhook` (signed by Paystack) marks payments paid even if
   the customer's browser closed. Safe to receive any number of times.

Paid-but-unused payments and amount mismatches raise alerts (see Operations).

## API overview

| Area | Base path | Notes |
| --- | --- | --- |
| Accounts | `/api/users` | register, login, logout, me, change password; admin: list/create/edit/delete |
| Bookings | `/api/bookings` | support types & slots (public), book (paid), assign, status, meeting links |
| Services | `/api/services` | price list (public), edit (admin) |
| Shipments | `/api/shipments` | zones & slots (public), pickup (paid), quote, approve/decline, repair result, delivery |
| Payments | `/api/payments` | initialize, status, webhook; admin list + audit trail |
| Pricing | `/api/pricing` | admin: support prices, pickup zones, settings |
| Tickets, devices, ratings, notifications, stats | `/api/…` | dashboards |
| Content | `/api/articles`, `/api/diy-videos` | public: published only; admin: manage |
| FixBot | `/api/diagnosis/run` | knowledge base first, AI fallback with limits |
| Health | `/api/health`, `/api/health/ready`, `/api/health/metrics` (admin) | |

## Deploying (Render)

- Build: `npm ci` · Start: `npm start` · Health check path: `/api/health`
- Node 20+. Apply new files in `migrations/` **before** deploying code that needs them.
- Paystack dashboard → Settings → API Keys & Webhooks → webhook URL
  `https://<render-host>/api/payments/webhook`.
- CI (`.github/workflows/ci.yml`) runs unit tests, integration tests on MySQL 8
  and MariaDB, a backup/restore check and a production start-up check on every push.
