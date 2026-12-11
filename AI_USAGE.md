# AI_USAGE

## Tools and where I used them

| Tool | Used for |
|---|---|
| **Claude Code** (Anthropic's coding agent) | First drafts of the backend (schema, endpoints, concurrency handling, cache), the React UI, tests, the load-test script and the documents; running builds, tests and the load test; installing PostgreSQL/Redis/.NET locally. |
| **A second Claude model, used as an independent reviewer** | Read the finished code and the UI screenshots against the brief and listed defects. It made no edits; I verified every finding against the running API before fixing it. |

I made the design decisions (what is written in `DECISIONS.md`) and checked the behaviour myself by running the app: automated tests against a real PostgreSQL, a load test (one and two app instances), and manual and scripted walk-throughs of every screen in Chrome at desktop and phone width, with the browser's clock set to a non-Bangladesh timezone.

## Where the AI was wrong, how I caught it, how I fixed it

| # | Problem | How I caught it | Fix |
|---|---|---|---|
| 1 | **Payment form reused its idempotency key after a successful payment.** A second payment of the same amount was treated as a replay of the first: the screen said "paid", but no new payment or receipt was created. | The independent review flagged it; I reproduced it by reasoning through the form code and wrote the failing case first. | Key is discarded after success or any definite refusal (4xx) and kept only when the outcome is unknown (network/5xx). The server now also refuses a key reused with different data (422). Covered by an API test and a browser test (three identical payments in a row ⇒ three receipts). |
| 2 | **Receipt numbers from a PostgreSQL `SEQUENCE`.** Sequences skip values when a transaction rolls back; the brief treats a missing receipt number as evidence of stolen money. | While checking the "no gaps even if payments fail" rule against how sequences behave. | A per-branch counter row is incremented inside the same transaction as the payment insert, so a failed payment rolls the number back. A test fires succeeding and failing payments together and checks for gaps; the load test re-checks it on one and on two app instances. |
| 3 | **Rounding per course** does not add up to the total the brief defines (101+101+101 at 50% gives 153, the rule gives 152). | Working through the 87.5 → 88 example and the course-wise display together. | Total discount is computed first (round half up, `decimal`), then split across courses by largest remainder so the parts always sum to the total. Unit-tested; the admission preview in the UI uses the same rule (also tested). |
| 4 | **Timestamps without a time zone** are parsed in the *server's* zone by default, which breaks "a day means Bangladesh time regardless of the server". Also `now()` in PostgreSQL is the transaction start, not the real time. | Reviewing the date handling against the time-zone rule. | Explicit parsing (no zone = Bangladesh time), a fixed +06:00 day range, and `clock_timestamp()` for reversal time. Unit and API tests around the 18:00 UTC boundary. |
| 5 | **"Every error is JSON" was not true.** Malformed JSON, a wrong content type, a bad id in the URL and unknown routes returned empty bodies; a database value error was reported as "database unavailable". | Independent review; I confirmed each case against the running API. | All failures now return `{ code, message }` with the right status (400/404/405/409/415/422/503). A parameterised test covers each case. |
| 6 | **Out-of-range input caused HTTP 500** (`date=0001-01-01`, `receivedAt` in year 1, control characters in names, numbers like `1e40`). | Independent review; reproduced against the API. | Validation returns 400 with a clear message; tests added. |
| 7 | **A global search-and-replace** while refactoring the reversal endpoint also rewrote column names inside SQL strings. | The compiler and the test suite failed immediately. | Reverted the SQL strings by hand; I now review such edits line by line. |
| 8 | **Smaller issues:** an idempotent replay always reported "not reversed"; a stale Redis cache entry could live 5 minutes if a version bump was lost; the Redis dump file was committed; .NET 8 is past end of support; validation messages stayed on screen after the user fixed the field; the receipt dialog had no Esc/focus handling; the progress bar showed 100% at 99.6%. | Review and my own walk-through of the screens. | Replay now reads the reversal state; reports use a 30 s TTL and the bump is retried; dump file removed and ignored; projects roll forward to newer runtimes; UI items fixed. |
| 9 | **Mistakes in the AI's own tests:** an invalid 3-digit mobile number, and a search test that depended on rows left by earlier runs. | Tests failed on a clean run. | Test data is now valid and unique per run. |

## What was verified before submitting

- 36 backend tests (real HTTP + PostgreSQL): rounding, Bangladesh-day boundaries, 40 simultaneous payments on one student, gap-free receipts with failing requests mixed in, simultaneous reversals, idempotency, report rules, error shapes, input hardening.
- 7 frontend tests, type-check and production build; a fresh clone was built and tested by following the README.
- Load test with one and with two app instances (results in `README.md`): no overpayment, receipt numbers unique and gap-free.
- Browser walk-through of all screens: admission with live preview, payments (including triple-click and same-amount-twice), over-due refusal, reversal with and without a reason, daily report, student search, fee change, server-down message and phone layout.
