# DECISIONS

Where the brief was silent I chose the option below. Each entry says why, and what I would change for production.

## Money and rounding
- **Whole taka everywhere**, stored as `bigint`. Amounts with decimals are rejected (400); no floating point is used for money.
- `discountPercent` is `numeric(5,2)`; more than 2 decimals, below 0 or above 100 is rejected.
- **Total discount** = `round_half_up(totalFee × pct ÷ 100)` computed with `decimal` (so 87.5 → 88, never banker's rounding).
- The brief shows discount **course-wise** too but defines rounding only for the total. Rounding each course separately can
  make the parts disagree with the total (101+101+101 at 50% gives 51+51+51 = 153, total says 152). So the **total is
  authoritative** and is split across courses by largest remainder; per-course discounts always add up to the total.
- **Fee snapshot**: admission copies each course's fee/discount/payable into `enrollment_courses`. Changing a course fee later
  only changes the `courses` row, so old students never change.

## Programs, branches, students
- Programs/courses are **global** (the brief says a company runs a program across the country; a student at any branch
  enrolls in one). A student has one *admission branch*; payments may be taken at **any** branch.
- A student enrolls in **one program** with 1..n of its courses; a course can't be chosen twice; courses must belong to the program.
- Branch names are unique (case-insensitive) → 409. A branch gets a 3-digit code (100, 101, …), used as the receipt prefix, so at most 900 branches (see production).
- Mobile: kept as typed, must contain 7–15 digits. I did not force the Bangladeshi `01XXXXXXXXX` format because the brief doesn't say and the
  spec's examples don't contain one. A separate normalised digits column (`+88017…` → `017…`) makes search work whichever way it was typed.
  Two students may share a mobile (siblings, one phone), so mobile is not unique.
- A student's course fee may be 0 (free course); payable 0 is allowed, and then there is simply nothing to collect.
- `GET /students` returns everyone (the brief asks for "all students") with an optional `?q=` search; no pagination yet.

## Payments
- `due = totalPayable − sum(non-reversed payments)`. A payment above due → **422**, including when due is 0.
- Amount must be a positive whole number. `receivedAt` is optional (default: now). Future → 400. A timestamp **without a zone is read as
  Bangladesh time**, never the server's timezone. I deliberately allow back-dated `receivedAt` (cashier recording a payment
  received earlier), including one before admission, because the brief doesn't forbid it.
- `branchId` is required in the body: the payment is "in the name of" the cashier's branch (the dropdown), not the student's admission branch.
- No cashier identity is stored (the brief says no login).

## Concurrency (several cashiers, several app instances)
- Every payment/reversal first runs `SELECT … FROM students WHERE id = … FOR UPDATE` inside a transaction. This serialises all money
  movement of one student **in PostgreSQL**, so it holds across any number of app instances (an in-process lock would not).
  Different students never block each other.
- Due is recomputed from the database after taking the lock; the 422 check therefore cannot be raced.
- Reversal takes the same student lock, then checks for an existing reversal (also protected by a unique constraint on `reversals.payment_id`).
  Ten parallel reversals produce exactly one 201 and nine 409s (covered by a test).

## Receipt numbers
- Format: **3-digit branch code + 7-digit running number** = 10 digits, e.g. `1000000001`. The prefix identifies the branch; max 9,999,999 payments per branch.
- Gap-free is the hard part: a PostgreSQL `SEQUENCE` skips numbers on rollback, which the brief calls a sign of stolen money. Instead each
  branch row holds a counter incremented with `UPDATE branches SET receipt_seq = receipt_seq + 1 … RETURNING` **in the same transaction
  as the payment insert**, as the last step before commit. If anything fails (422, crash, network) the increment rolls back with it, so no
  number is burnt; a concurrent payment waits on the row lock and gets the next number. `receipt_no` also has a UNIQUE constraint as a safety net.
- Trade-off: payments of one branch serialise for the few milliseconds between taking the number and commit. That is the price of gap-free; it
  measured at ~540 payments/s for 3 branches on a laptop, far above "hundreds per minute".
- A reversed payment keeps its receipt number and the number is never reissued (reversal is a separate row; the payment row is never changed or deleted).

## Reversal
- A reversal is a new row (`reversals`), payment rows are never updated or deleted. Reason is required (≤500 chars). Second reversal → 409.
- Reversing is always allowed (it only increases due, so it cannot break the due rule).

## Collection report and "day"
- A "day" is a calendar day in **Asia/Dhaka (UTC+6)**, computed with a fixed +6 offset (Bangladesh has no DST) so server timezone is irrelevant.
  The day is converted to the UTC range `[00:00, 24:00)` and queried on a `timestamptz` column.
- Payments are counted on the day of their `receivedAt`, in the payment's branch. Reversals are counted on the day `reversed_at`, in the **original payment's** branch.
  Net = payments − reversals (this is the cash figure). Reversing later therefore never changes an earlier day's report.
- Response contains totals and both detailed lists so the cashier can tick them off against cash.
- Default date if the query parameter is missing: today in Bangladesh. Wrong format → 400.

## What Redis holds
Redis is **only a cache**, never the source of truth, and the API works if it is down (every Redis call is guarded and falls back to PostgreSQL).
- `GET /branches`, `GET /programs` (read on every screen, rarely change) and daily collection reports (the heaviest read query).
- **Not cached**: student due/details/payment totals, anything touched by the due check. Correctness must never depend on a cache.
- Invalidation is by **version counter**: writers `INCR ver:<scope>`, readers include the version in the key. A reader can therefore never
  see data older than the last completed write, with no race between "delete key" and "re-populate". Entries also expire after 5 minutes.
- Idempotency is stored in PostgreSQL (unique `(student_id, idempotency_key)`), not Redis, because losing it would allow a duplicate payment.

## Double click protection
- UI: every action goes through a lock held in a `ref`, so a second click in the same tick is ignored before React re-renders; buttons also show a busy state.
- Server: the payment form sends an `Idempotency-Key` (new key per distinct amount/time/branch). A retry or double submit with the same key
  returns the first payment instead of creating another, which also makes "retry after a lost response" safe. Reversal is naturally safe (409 on the second).

## UI
- All text is Bangla with the English technical words used in the brief. All dates/times use `Intl.DateTimeFormat` with `timeZone: 'Asia/Dhaka'`, and
  the optional "received at" input is interpreted as Bangladesh time and sent with `+06:00`, whatever the cashier's computer clock zone is. (Unit-tested.)
- Server error codes are mapped to Bangla messages; network failure shows "server not reachable" with a retry; no blank pages.
- The selected branch is remembered in `localStorage`. There is no login, as required.

## Schema management
- A single idempotent `schema.sql` is applied at startup under a PostgreSQL advisory lock, so several instances can boot together. Simple for a take-home.

## What I would change for production
- Authentication/authorisation: cashiers locked to their branch, separate admin role; store `received_by` on payments and reversals (audit trail). The branch dropdown is trivially spoofable.
- Real migrations (DbUp / EF Migrations) in CI instead of a startup script; a non-superuser DB role.
- Branch-code scheme without the 900-branch limit (e.g. longer branch code and shorter running number, or a branch table of codes) if the business needs more.
- Idempotency keys with expiry; request logging/metrics/tracing; rate limiting; health/readiness endpoints that check dependencies.
- Redis with persistence/Sentinel (still only a cache); PostgreSQL with replicas and backups; read-only report queries on a replica.
- Pagination for the student list and report lists; server-side limits for very large days.
- Cash-day *closing* (lock a day once cash is counted) and a correction workflow for back-dated payments.
- Money in a dedicated `Money` type / currency; stricter mobile validation for the real country format.
- Hosting: containerise the API, run N instances behind a load balancer (the design already assumes this), serve the UI as static files from a CDN.
