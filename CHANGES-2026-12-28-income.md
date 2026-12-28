# Income (28 Dec 2026)

The admin dashboard and Payments page now show income: labour, calls, repairs
and cash received, minus parts, specialists, refunds and other costs. Pickup,
delivery and visit transport is left out. The old Revenue figure only added up
completed tickets, so it missed repairs.

Order: run `migrations/2026-12-28c_income.sql` (backend), push the backend,
then the website and app.
