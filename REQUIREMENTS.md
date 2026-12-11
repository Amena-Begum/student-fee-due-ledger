# Requirements checklist (brief section → where it is done → how it was verified)

Test names refer to `backend/tests/Ledger.Tests/ApiTests.cs` (real HTTP + PostgreSQL). "Browser" = walk-through of the real UI in Chrome (desktop and phone width, browser clock set to a non-Bangladesh timezone).

## 1.1 Situation
| Requirement | Done in | Verified |
|---|---|---|
| Several branches; programs with several courses, each with its own fee | `branches`, `programs`, `courses` tables; Setup screen | Browser; `Fee_change_does_not_touch_existing_students` |
| Student enrols at one branch in one program with 1+ courses and a % discount | `POST /students`, Admission screen (live preview) | `Admission_computes_fee_discount_and_payable`, browser |
| Pays in several installments at **any** branch counter | `branchId` in the payment body; payment belongs to the cashier's branch | `Payment_belongs_to_the_cashier_branch_not_the_admission_branch` |
| Receipt for every payment | `receiptNo` + printable receipt dialog | browser |
| No delete/edit of payments; reverse instead | no update/delete endpoints; `reversals` table | `Payment_can_be_reversed_once_…` |
| Daily collection report per branch | `GET /branches/{id}/collections`, Daily collection screen (printable) | `Collection_report_uses_bangladesh_days_…`, browser |
| Many cashiers per branch, hundreds of payments a minute | row locks, per-branch receipt counter | `Cannot_pay_more_than_due_even_when_many_cashiers_…`, load test (≈270–540 req/s, 3,600 ok / 2,400 refused exactly as expected) |
| Backend + React UI; everything from the UI | all five screens | browser |
| Unclear points decided with reasons in DECISIONS.md | `DECISIONS.md` | read it |

## 1.2 Technology
| Requirement | Done in |
|---|---|
| C# .NET 8+ | ASP.NET Core 8 minimal API (rolls forward to newer runtimes) |
| React 18+ | React 18.3 + TypeScript + Vite |
| PostgreSQL | Npgsql + Dapper, schema applied on startup |
| Redis, with the decision written down | cache of branches/programs/reports with version counters, never for money; see DECISIONS.md "What Redis holds"; API still works with Redis down |
| Backend on http://localhost:8080 | default listen address |
| PostgreSQL/Redis connection by environment variable | `POSTGRES_CONNECTION`, `REDIS_CONNECTION` |
| Frontend → backend URL by environment variable | `VITE_API_URL` |
| README steps are followed to run the app | README; verified by building and testing a fresh clone |

## 1.3 UI
| Requirement | Done in |
|---|---|
| No login; branch dropdown at the top; payment in that branch's name | header dropdown (remembered), payment form shows the branch |
| Setup: create branch, program with courses, change course fee | Setup screen |
| Admission: name, mobile, program, several courses, discount %; after saving shows course-wise fee, discount, payable | Admission screen + result card |
| Student list: program, total payable, total paid, due; search by name or mobile | Student list (search, "only due", sort) |
| Student details: course-wise fee/discount/payable, totals, all payments and reversals, "টাকা নাও" form (amount, optional received time), Reverse button next to every payment asking for a reason | Student page |
| Daily collection by branch and date | Daily collection screen |

## 1.4 API (all 11)
`POST/GET /branches`, `POST/GET /programs`, `PATCH /courses/{id}`, `POST/GET /students`, `GET /students/{id}`, `POST /students/{id}/payments`, `POST /payments/{id}/reversal`, `GET /branches/{id}/collections?date=` – all implemented; JSON in camelCase; errors always `{code, message}` (`Every_error_is_json_with_code_and_message`).

## 1.5 Mandatory rules
| Rule | Done in | Verified |
|---|---|---|
| Whole taka; discount 0–100, at most 2 decimals | `bigint`, `numeric(5,2)`, validation | `Bad_input_is_rejected_with_400` |
| Total discount = fee × pct ÷ 100, rounded to whole taka, .5 rounds up (87.5 → 88) | `Money.Discount` (decimal) | `Total_discount_rounds_half_up`, `Admission_computes_…` |
| Later fee change never alters admitted students | fee/discount/payable snapshot in `enrollment_courses` | `Fee_change_does_not_touch_existing_students`, browser |
| due = payable − non-reversed payments; more than due → 422, also with concurrent cashiers | student row lock (`FOR UPDATE`) then re-compute | `Cannot_pay_more_than_due_even_when_many_cashiers_…`, load test on 1 and 2 instances |
| Receipt: 10 digits, shows branch, sequential, no gaps, no duplicates, also under concurrency and failures | `branchCode(3) + running(7)`; counter updated in the payment transaction | `Receipt_numbers_are_ten_digits_per_branch_gapless_…`, load test gap check |
| No edit/delete; reverse once, then 409; reversed receipt number never reissued | `reversals` table, unique `payment_id` | `Payment_can_be_reversed_once_and_concurrent_reversals_yield_one_success` |
| Report: payment on its `receivedAt` day; reversal on the day it was made, in the original payment's branch; later reversal never changes older days | `payments.received_at`, `reversals.reversed_at/branch_id` | `Collection_report_uses_bangladesh_days_and_later_reversal_…` |
| "Day" = Asia/Dhaka whatever the server timezone; `receivedAt` not in the future | fixed +06:00 range, explicit zone parsing | `Dhaka_day_is_utc_plus_six`, `Timestamp_without_zone_…`, `Bad_input_…` |
| Same-student payment/reversal serialised; several instances | PostgreSQL row lock, not an in-process lock | concurrency tests, two-instance load test |
| Everything from the UI, no Postman/DB | all flows have screens | browser |
| Double-click on "টাকা নাও"/"Reverse" never makes two | ref lock in the UI + idempotency key; key reset after success so the next payment is a new one | browser (triple click ⇒ one payment; same amount twice ⇒ two receipts), `Idempotency_key_makes_a_retried_payment_a_single_payment`, `Same_amount_twice_…` |
| Dates/times in Bangladesh time whatever the PC timezone | `Intl.DateTimeFormat(timeZone: 'Asia/Dhaka')`, input sent as +06:00 | `format.test.ts`, browser with LA clock |
| Every error in plain language, never a blank page / console-only | Bangla messages per error code, error banners, retry, error boundary | browser (over-due, bad input, empty reason, server down) |

## 1.6 Bonus
| Bonus | Done in |
|---|---|
| Branch due report by program | `GET /branches/{id}/due-report` + section on the Daily collection screen (`Due_report_groups_by_program`) |
| Own load test with result in README | `loadtest/load.mjs` (works with one or several instances), results in README |

## 1.7 / 2 Deliverables
| Item | Status |
|---|---|
| Git repo with `backend/` and `frontend/`, commits as the work progressed | yes (see `git log`) |
| README (run app and tests) | yes |
| DECISIONS.md (assumptions, trade-offs, what to change in production) | yes |
| AI_USAGE.md (which tool, where it was wrong, how it was caught) | yes |
| Public GitHub repository, final state before the deadline | yes: github.com/Amena-Begum/student-fee-due-ledger |
| The assignment PDF is not published or shared | not in the repository |
