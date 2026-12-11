# AI_USAGE

**Tool:** Claude Code (Anthropic's coding agent, run in the terminal on my computer). I also had a second Claude model (Fable) review the finished code and
screenshots independently, without letting it edit anything. The brief allows AI tools.

**Where it was used**
- First versions of nearly all code: the .NET API (SQL schema, endpoints, concurrency, cache), the React UI, the xUnit tests, the load test and the documents.
- Installing the tools on the machine (.NET SDK, PostgreSQL, Redis) and running builds, tests and the load test.
- Driving the real Chrome on my Mac (macOS Apple Events with "Allow JavaScript from Apple Events" turned on) through the whole flow: branches, program, admission with live preview, two payments of the same amount, over-due refusal, reversal with and without a reason, daily report and student list, then looking at a screenshot of the window; and a headless Chrome (browser clock set to Los Angeles time) through every screen: setup, admission, payments, double-click, reversal, search,
  reports, fee change, server-down, phone width; screenshots were reviewed and the UI was iterated from them.
- An independent review pass (second model) that read the code against the brief.

**Where the AI got it wrong, and how it was caught**
1. *Idempotency key reused after success* (found by the independent review, the most serious one): the payment form kept its key after a successful
   payment, so a second payment of the same amount was silently treated as a replay of the first: the toast said "paid", but no new payment or receipt existed.
   Fixed: the key is dropped after success or any definite refusal; the server now also refuses a key reused with different data; both have tests, plus a browser test
   (3 identical payments in a row => 3 receipts).
2. *Money rounding*: per-course rounding does not add up to the total the brief defines. Fixed with total-first, largest-remainder split and a unit test.
3. *Receipt numbers*: a PostgreSQL SEQUENCE skips values on rollback, which the brief treats as a red flag. Replaced by a per-branch counter updated in the payment
   transaction; a test mixes failing and succeeding concurrent payments and checks there are no gaps.
4. *`now()` for the reversal time* is the transaction start, not the real time; changed to `clock_timestamp()`.
5. *Timestamps without a zone* would be parsed in the server's timezone by default; parsing is explicit (Bangladesh time) and tested.
6. *"Errors are always JSON" was not true*: malformed JSON, wrong content type, bad id in the URL and unknown routes returned empty bodies, and a database
   value error became a misleading "database unavailable". Found by the review, verified against the running API, fixed and covered by tests.
7. *Out-of-range dates* (`0001-01-01`) caused HTTP 500; now 400. Control characters and huge numbers are rejected.
8. A global search-and-replace while refactoring once rewrote column names inside SQL strings; caught by compiling and running the tests.
9. Test bugs: an invalid 3-digit mobile in a test, a search test depending on leftovers of earlier runs, and (browser tests) helper code that clicked a heading instead of a button.
10. Redis' dump file got committed by accident; removed and ignored. .NET 8 is out of support, so the projects now roll forward to newer runtimes.
11. Installing PostgreSQL/Redis with Homebrew failed on permissions; the tools were downloaded into the home folder instead of changing system permissions.

**What was verified**
- 36 backend tests (real HTTP + real PostgreSQL; concurrency, receipts, reversal, reports, error shapes, hardening), 7 frontend tests, type-check and build.
- A walk-through in my real Chrome (12 checks, all passed), the load test (numbers in README) and a browser walk-through of all screens in desktop and phone size with the clock of the browser set to a non-Bangladesh timezone.
- A fresh clone was built and tested by following the README.
