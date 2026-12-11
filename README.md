# Student Fee ও Due Ledger

Backend (C# / .NET 8, PostgreSQL, Redis) and React UI for tracking student fees, payments, reversals and daily
collection across branches. Spec decisions are in [DECISIONS.md](DECISIONS.md), AI usage in [AI_USAGE.md](AI_USAGE.md).

```
backend/    ASP.NET Core 8 minimal API (src/Ledger.Api) + xUnit tests (tests/Ledger.Tests)
frontend/   React 18 + TypeScript + Vite
loadtest/   load test script (bonus)
```

## Requirements

- .NET SDK 8.0 or newer (the projects target net8.0 and are set to roll forward, so a newer SDK/runtime such as 9 or 10 works too)
- Node.js 18+ and npm
- PostgreSQL 14+ and Redis 6+ (easiest: Docker, see below)

## 1. Start PostgreSQL and Redis

```bash
docker compose up -d
```

This gives you PostgreSQL on `localhost:5432` (user/password/db all `ledger`) and Redis on `localhost:6379`.
Without Docker, install both yourself and create a database with a matching user.

## 2. Run the backend (http://localhost:8080)

```bash
cd backend/src/Ledger.Api
dotnet run
```

The tables are created automatically on startup (safe to run from several instances at once).

| Environment variable   | Default                                                                                   | Meaning |
|------------------------|-------------------------------------------------------------------------------------------|---------|
| `POSTGRES_CONNECTION`  | `Host=localhost;Port=5432;Database=ledger;Username=ledger;Password=ledger;Maximum Pool Size=50` | Npgsql connection string |
| `REDIS_CONNECTION`     | `localhost:6379`                                                                          | StackExchange.Redis connection string. If Redis is down the API still works, just without cache |
| `CORS_ORIGINS`         | any origin                                                                                | Comma-separated allowed UI origins, e.g. `http://localhost:5173` |
| `ASPNETCORE_URLS`      | `http://0.0.0.0:8080`                                                                     | Listen address |

Health check: `GET http://localhost:8080/health`.

## 3. Run the frontend (http://localhost:5173)

```bash
cd frontend
npm install
npm run dev
```

The backend URL comes from `VITE_API_URL` (default `http://localhost:8080`). To point elsewhere, copy `.env.example`
to `.env` and edit it (works on every OS), or on macOS/Linux: `VITE_API_URL=http://my-server:8080 npm run dev`
(Windows PowerShell: `$env:VITE_API_URL="http://my-server:8080"; npm run dev`). `npm run build` makes a production bundle.

### First use
1. Open **Setup (admin)**: create a branch, then a program with its courses and fees.
2. Pick your branch in the dropdown at the top of the page.
3. **ভর্তি**: admit a student (select courses, discount %). **Student তালিকা** → open a student → **টাকা নাও** / **Reverse**.
4. **দৈনিক collection**: choose a date; the branch due report (bonus) is on the same page.

## Tests

```bash
cd backend
dotnet test                # needs PostgreSQL running; uses database "ledger_test"
cd ../frontend
npm test                   # date/timezone helpers
```

`docker compose up -d` already creates the `ledger_test` database (without Docker: `createdb ledger_test`; or point
`TEST_POSTGRES_CONNECTION` at any empty database). The backend tests are real HTTP + real PostgreSQL and include:
rounding, Asia/Dhaka day boundaries, 40 simultaneous payments against one student, gap-free receipt numbers with failing
requests mixed in, 10 simultaneous reversals of one payment, idempotent retries and report rules.

## API

| Method & path | Notes |
|---|---|
| `POST /branches`, `GET /branches` | |
| `POST /programs`, `GET /programs` | program with courses and current fees |
| `PATCH /courses/{courseId}` | `{ "fee": 12000 }`; affects only future admissions |
| `POST /students`, `GET /students?q=` | admission; list with due; `q` searches name or mobile |
| `GET /students/{studentId}` | course-wise fee/discount/payable, totals, payments and reversals |
| `POST /students/{studentId}/payments` | `{ branchId, amount, receivedAt? }`, optional `Idempotency-Key` header. 422 if above due |
| `POST /payments/{paymentId}/reversal` | `{ reason }`. 409 if already reversed |
| `GET /branches/{branchId}/collections?date=YYYY-MM-DD` | daily collection (Bangladesh day) |
| `GET /branches/{branchId}/due-report` | bonus: total due of students admitted at the branch, per program |

Errors are always JSON, including bad JSON, bad ids, unknown routes and wrong content types: `{ "code": "...", "message": "..." }` (400 validation, 404, 409, 415, 422, 503 database down).
Successful `POST /students` / `GET /students/{id}` return the student's fields at the top level and also under `student`;
`POST …/payments` returns the payment plus `studentId` and the remaining `due`.

## Load test (bonus)

```bash
node loadtest/load.mjs [baseUrl] [students] [requests] [concurrency]
# default: node loadtest/load.mjs http://localhost:8080 200 6000 100
```

It creates 3 branches and 200 students (payable ৳9,000 each), then fires 6,000 payments of ৳500 at random branches with
100 in flight. Each student can accept exactly 18, so exactly 3,600 must succeed and 2,400 must get 422. Afterwards it
checks that nobody is overpaid and that receipt numbers are unique and gap-free per branch.

Results on my machine (2015-era Intel Mac, API + PostgreSQL + Redis + load generator + a busy desktop all on the same machine, Release build).
Throughput varied between runs with background load (three consecutive runs: 544, 268 and 371 req/s); a representative run:

```
requests: 6000 at concurrency 100 in 16.2s = 371 req/s
status codes: { '201': 3600, '422': 2400 }
latency ms  p50=242  p95=461  p99=687  max=1033
ALL CHECKS PASSED: no overpayment, receipt numbers unique and gap-free per branch
```

Multi-instance (the brief says production runs several instances): start a second API on another port against the same database and Redis, e.g.
`ASPNETCORE_URLS=http://0.0.0.0:8081 dotnet run`, then `node loadtest/load.mjs http://localhost:8080,http://localhost:8081`.
Result with two instances: 447 req/s, 3,600 accepted / 2,400 refused (422), nobody overpaid, receipt numbers unique and gap-free.

Every run passed the correctness checks. The speed is bounded by the per-branch receipt counter (gap-free numbers need payments of one branch to commit one
after another, see DECISIONS.md), and is still far above the "hundreds per minute" the brief describes.
