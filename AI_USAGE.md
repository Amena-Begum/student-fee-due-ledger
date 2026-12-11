# AI_USAGE

**Tool:** Claude Code (Anthropic's coding agent, model Sonnet 5.5), driven from the terminal on my computer. The brief allows AI tools.

**Where it was used**
- Wrote the first version of nearly all code: the .NET API (SQL schema, endpoints, concurrency, caching), the React UI, the xUnit tests, the load-test script and drafts of the documents.
- Installed the tools on the machine (.NET SDK, PostgreSQL, Redis) and ran the build, tests and load test.
- I gave the requirements, made the decisions listed in DECISIONS.md possible to review, and checked the behaviour (below).

**Where the AI got it wrong and how it was caught**
1. *Money rounding*: the obvious per-course rounding does not add up to the total the brief defines. Caught while reasoning about the 87.5 → 88 rule and the course-wise display; fixed with total-first, largest-remainder split, plus a unit test.
2. *Receipt numbers*: a PostgreSQL `SEQUENCE` was the first idea, but it skips values on rollback, which the brief treats as a red flag. Replaced by a per-branch counter updated inside the payment transaction; the test fires failing and succeeding payments together and checks the sequence has no gaps.
3. *`now()` for `reversed_at`*: in PostgreSQL `now()` is the transaction start time, which can be before the wait for the student lock. Changed to `clock_timestamp()`.
4. *Timestamps without zone*: ASP.NET would silently parse them in the server's timezone, breaking "Dhaka day, whatever the server timezone". Parsing is now explicit and tested.
5. *A blanket search-and-replace* while refactoring the reversal endpoint also rewrote column names inside SQL strings; the compiler/tests/review caught it and it was repaired by hand.
6. Two *test* bugs: a 3-digit mobile that the validator correctly refused, and a search test that depended on rows left by earlier runs (made unique per run).
7. The first attempt to install PostgreSQL/Redis through Homebrew failed (permissions); the agent switched to downloading binaries instead of changing system permissions.

**What was verified:** the full backend test suite (23 tests), the frontend type-check/build and unit tests, and the load test were run. The UI was *not* clicked through in an automated browser session by the AI (the browser tool was unavailable), so the screens were verified by building them against the tested API, not by visual testing. Please do a manual pass through the flows in the README before relying on it.
