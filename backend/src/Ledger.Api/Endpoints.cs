using System.Globalization;
using Dapper;
using Npgsql;

namespace Ledger.Api;

public static class Endpoints
{
    static readonly TimeSpan CacheTtl = TimeSpan.FromMinutes(5);
    // reports are rebuilt often: if a version bump were ever lost (Redis blip) a stale report lives at most this long
    static readonly TimeSpan ReportTtl = TimeSpan.FromSeconds(30);

    static ApiException Bad(string code, string msg) => new(400, code, msg);
    static ApiException NotFound(string what) => new(404, "not_found", $"{what} not found.");

    static string Name(string? s, string field, int max = 120)
    {
        var t = s?.Trim();
        if (string.IsNullOrEmpty(t)) throw Bad("validation", $"{field} is required.");
        if (t.Length > max) throw Bad("validation", $"{field} is too long (max {max}).");
        if (t.Any(char.IsControl)) throw Bad("validation", $"{field} contains invalid characters.");
        return t;
    }

    static long WholeTaka(decimal? v, string field, bool allowZero)
    {
        if (v is null) throw Bad("validation", $"{field} is required.");
        if (v != decimal.Truncate(v.Value)) throw Bad("validation", $"{field} must be a whole taka amount.");
        if (v < 0 || (!allowZero && v == 0)) throw Bad("validation", $"{field} must be greater than zero.");
        if (v > 1_000_000_000_000m) throw Bad("validation", $"{field} is too large.");
        return (long)v.Value;
    }

    public static void Map(WebApplication app)
    {
        // ---------------- branches ----------------
        app.MapPost("/branches", async (CreateBranchReq? req, Database db, Cache cache) =>
        {
            var name = Name(req?.Name, "Branch name");
            await using var c = await db.OpenAsync();
            await using var tx = await c.BeginTransactionAsync();
            await c.ExecuteAsync("SELECT pg_advisory_xact_lock(727002)", transaction: tx);
            if (await c.ExecuteScalarAsync<bool>("SELECT EXISTS(SELECT 1 FROM branches WHERE lower(name)=lower(@name))", new { name }, tx))
                throw new ApiException(409, "duplicate_branch", "A branch with this name already exists.");
            int code = await c.ExecuteScalarAsync<int>("SELECT COALESCE(MAX(code), 99) + 1 FROM branches", transaction: tx);
            if (code > 999) throw new ApiException(422, "branch_limit", "No more branch codes available (max 900 branches).");
            var id = Guid.NewGuid();
            await c.ExecuteAsync("INSERT INTO branches(id,name,code) VALUES (@id,@name,@code)", new { id, name, code }, tx);
            await tx.CommitAsync();
            await cache.BumpAsync("branches");
            return Results.Created($"/branches/{id}", new BranchRow { Id = id, Name = name, Code = code });
        });

        app.MapGet("/branches", async (Database db, Cache cache) =>
            await cache.GetOrCreateAsync("branches", "all", CacheTtl, async () =>
            {
                await using var c = await db.OpenAsync();
                return (await c.QueryAsync<BranchRow>("SELECT id,name,code FROM branches ORDER BY code")).ToList();
            }));

        // ---------------- programs / courses ----------------
        app.MapPost("/programs", async (CreateProgramReq? req, Database db, Cache cache) =>
        {
            var name = Name(req?.Name, "Program name");
            if (req!.Courses is null || req.Courses.Count == 0) throw Bad("validation", "A program needs at least one course.");
            var courses = req.Courses.Select(c => (Name: Name(c?.Name, "Course name"), Fee: WholeTaka(c?.Fee, "Course fee", true))).ToList();
            if (courses.Select(c => c.Name.ToLowerInvariant()).Distinct().Count() != courses.Count)
                throw Bad("validation", "Course names must be unique within a program.");
            var view = new ProgramView { Id = Guid.NewGuid(), Name = name };
            await using var c = await db.OpenAsync();
            await using var tx = await c.BeginTransactionAsync();
            await c.ExecuteAsync("INSERT INTO programs(id,name) VALUES (@Id,@Name)", view, tx);
            int pos = 0;
            foreach (var (cn, fee) in courses)
            {
                var cid = Guid.NewGuid();
                await c.ExecuteAsync("INSERT INTO courses(id,program_id,name,fee,position) VALUES (@cid,@pid,@cn,@fee,@pos)",
                    new { cid, pid = view.Id, cn, fee, pos = pos++ }, tx);
                view.Courses.Add(new CourseView { Id = cid, Name = cn, Fee = fee });
            }
            await tx.CommitAsync();
            await cache.BumpAsync("programs");
            return Results.Created($"/programs/{view.Id}", view);
        });

        app.MapGet("/programs", async (Database db, Cache cache) =>
            await cache.GetOrCreateAsync("programs", "all", CacheTtl, async () =>
            {
                await using var c = await db.OpenAsync();
                var programs = (await c.QueryAsync<ProgramView>("SELECT id,name FROM programs ORDER BY created_at, id")).ToList();
                var courses = (await c.QueryAsync<CourseRow>("SELECT id,program_id,name,fee FROM courses ORDER BY position")).ToList();
                foreach (var p in programs)
                    p.Courses = courses.Where(x => x.ProgramId == p.Id).Select(x => new CourseView { Id = x.Id, Name = x.Name, Fee = x.Fee }).ToList();
                return programs;
            }));

        app.MapPatch("/courses/{courseId}", async (Guid courseId, PatchCourseReq? req, Database db, Cache cache) =>
        {
            var fee = WholeTaka(req?.Fee, "Fee", true);
            await using var c = await db.OpenAsync();
            // Enrollments hold their own fee snapshot, so this never touches existing students.
            var row = await c.QuerySingleOrDefaultAsync<CourseRow>(
                "UPDATE courses SET fee=@fee WHERE id=@courseId RETURNING id,program_id,name,fee", new { fee, courseId });
            if (row is null) throw NotFound("Course");
            await cache.BumpAsync("programs");
            return Results.Ok(new CourseView { Id = row.Id, Name = row.Name, Fee = row.Fee });
        });

        // ---------------- students ----------------
        app.MapPost("/students", async (EnrollReq? req, Database db) =>
        {
            var name = Name(req?.Name, "Student name");
            var mobile = Name(req?.Mobile, "Mobile", 20);
            var digits = Mobile.Digits(mobile);
            if (digits.Length < 7 || digits.Length > 15 || mobile.Any(ch => !(char.IsAsciiDigit(ch) || " +-()".Contains(ch))))
                throw Bad("validation", "Mobile number is not valid.");
            if (req!.BranchId is null) throw Bad("validation", "Branch is required.");
            if (req.ProgramId is null) throw Bad("validation", "Program is required.");
            if (req.CourseIds is null || req.CourseIds.Count == 0) throw Bad("validation", "Select at least one course.");
            if (req.CourseIds.Distinct().Count() != req.CourseIds.Count) throw Bad("validation", "A course was selected twice.");
            if (req.DiscountPercent is null) throw Bad("validation", "Discount percent is required (use 0 for none).");
            var pct = req.DiscountPercent.Value;
            if (pct < 0 || pct > 100) throw Bad("validation", "Discount must be between 0 and 100.");
            if (decimal.Round(pct, 2) != pct) throw Bad("validation", "Discount can have at most 2 decimal places.");

            await using var c = await db.OpenAsync();
            await using var tx = await c.BeginTransactionAsync();
            if (!await c.ExecuteScalarAsync<bool>("SELECT EXISTS(SELECT 1 FROM branches WHERE id=@id)", new { id = req.BranchId }, tx)) throw NotFound("Branch");
            if (!await c.ExecuteScalarAsync<bool>("SELECT EXISTS(SELECT 1 FROM programs WHERE id=@id)", new { id = req.ProgramId }, tx)) throw NotFound("Program");
            var rows = (await c.QueryAsync<CourseRow>(
                "SELECT id,program_id,name,fee FROM courses WHERE id = ANY(@ids)", new { ids = req.CourseIds.ToArray() }, tx)).ToDictionary(r => r.Id);
            var chosen = new List<CourseRow>();
            foreach (var id in req.CourseIds)
            {
                if (!rows.TryGetValue(id, out var r)) throw NotFound("Course");
                if (r.ProgramId != req.ProgramId) throw Bad("validation", $"Course \"{r.Name}\" does not belong to the selected program.");
                chosen.Add(r);
            }
            var fees = chosen.Select(x => x.Fee).ToArray();
            var (totalDiscount, perCourse) = Money.Discount(fees, pct);
            long totalFee = fees.Sum();
            var sid = Guid.NewGuid();
            await c.ExecuteAsync(@"INSERT INTO students(id,name,mobile,mobile_digits,branch_id,program_id,discount_percent,total_fee,total_discount,total_payable)
                VALUES (@sid,@name,@mobile,@digits,@bid,@pid,@pct,@totalFee,@totalDiscount,@payable)",
                new { sid, name, mobile, digits, bid = req.BranchId, pid = req.ProgramId, pct, totalFee, totalDiscount, payable = totalFee - totalDiscount }, tx);
            for (int i = 0; i < chosen.Count; i++)
                await c.ExecuteAsync("INSERT INTO enrollment_courses(student_id,course_id,position,fee,discount,payable) VALUES (@sid,@cid,@i,@fee,@disc,@pay)",
                    new { sid, cid = chosen[i].Id, i, fee = fees[i], disc = perCourse[i], pay = fees[i] - perCourse[i] }, tx);
            await tx.CommitAsync();
            return Results.Created($"/students/{sid}", await LoadDetail(db, sid));
        });

        app.MapGet("/students", async (string? q, Database db) =>
        {
            string? pat = null, dpat = null;
            if (!string.IsNullOrWhiteSpace(q))
            {
                static string Esc(string s) => s.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_");
                pat = "%" + Esc(q.Trim()) + "%";
                var d = Mobile.Digits(q);
                if (d.Length > 0) dpat = "%" + d + "%";
            }
            await using var c = await db.OpenAsync();
            var rows = await c.QueryAsync<StudentRow>(StudentSelect + @"
                WHERE (@pat IS NULL OR s.name ILIKE @pat OR s.mobile_digits LIKE @dpat OR s.mobile ILIKE @pat)
                ORDER BY s.enrolled_at DESC, s.id", new { pat, dpat });
            return rows;
        });

        app.MapGet("/students/{studentId}", async (Guid studentId, Database db) =>
            await LoadDetail(db, studentId) ?? throw NotFound("Student"));

        // ---------------- payments ----------------
        app.MapPost("/students/{studentId}/payments", async (Guid studentId, PaymentReq? req, HttpRequest http, Database db, Cache cache) =>
        {
            var amount = WholeTaka(req?.Amount, "Amount", false);
            if (req!.BranchId is null) throw Bad("validation", "Branch is required.");
            var now = DateTime.UtcNow;
            DateTime receivedAt = now;
            if (!string.IsNullOrWhiteSpace(req.ReceivedAt))
            {
                if (!Dhaka.TryParseInstant(req.ReceivedAt, out receivedAt)) throw Bad("validation", "Received time is not a valid date/time.");
                if (receivedAt > now) throw Bad("future_received_at", "Received time cannot be in the future.");
                if (receivedAt.Year < 2000) throw Bad("validation", "Received time is not a valid date/time.");
            }
            string? idem = http.Headers["Idempotency-Key"].FirstOrDefault();
            if (idem is { Length: > 100 }) throw Bad("validation", "Idempotency-Key is too long.");
            if (string.IsNullOrWhiteSpace(idem)) idem = null;

            await using var c = await db.OpenAsync();
            await using var tx = await c.BeginTransactionAsync();
            // 1. serialise every payment/reversal for this student, across all app instances
            var payable = await c.ExecuteScalarAsync<long?>("SELECT total_payable FROM students WHERE id=@studentId FOR UPDATE", new { studentId }, tx)
                ?? throw NotFound("Student");
            if (idem is not null)
            {
                var existing = await c.QuerySingleOrDefaultAsync<PaymentView>(PaymentSelect + " WHERE p.student_id=@studentId AND p.idempotency_key=@idem", new { studentId, idem }, tx);
                if (existing is not null)
                {
                    if (existing.Amount != amount || existing.BranchId != req.BranchId ||
                        (!string.IsNullOrWhiteSpace(req.ReceivedAt) && Math.Abs((existing.ReceivedAt - receivedAt).TotalMilliseconds) > 1))
                        throw new ApiException(422, "idempotency_key_reused", "This Idempotency-Key was already used for a different payment.");
                    existing.StudentId = studentId;
                    existing.Due = payable - await c.ExecuteScalarAsync<long>("SELECT COALESCE(SUM(p.amount),0) FROM payments p WHERE p.student_id=@studentId AND NOT EXISTS (SELECT 1 FROM reversals r WHERE r.payment_id=p.id)", new { studentId }, tx);
                    existing.Reversed = await c.ExecuteScalarAsync<bool>("SELECT EXISTS(SELECT 1 FROM reversals WHERE payment_id=@id)", new { id = existing.Id }, tx);
                    http.HttpContext.Response.Headers["Idempotent-Replayed"] = "true";
                    return Results.Ok(existing);
                }
            }
            var branch = await c.QuerySingleOrDefaultAsync<BranchRow>("SELECT id,name,code FROM branches WHERE id=@id", new { id = req.BranchId }, tx)
                ?? throw NotFound("Branch");
            var paid = await c.ExecuteScalarAsync<long>(
                "SELECT COALESCE(SUM(p.amount),0) FROM payments p WHERE p.student_id=@studentId AND NOT EXISTS (SELECT 1 FROM reversals r WHERE r.payment_id=p.id)", new { studentId }, tx);
            var due = payable - paid;
            if (amount > due)
                throw new ApiException(422, "exceeds_due", due == 0
                    ? "This student has no due left; no more payment can be taken."
                    : $"Amount exceeds the student's due. Due is ৳{due.ToString("N0", CultureInfo.InvariantCulture)}.");
            // 2. receipt number: taken last, inside the same transaction. If anything fails the increment rolls back,
            //    so numbers never skip; the row lock makes concurrent payments take consecutive numbers.
            var seq = await c.ExecuteScalarAsync<long>("UPDATE branches SET receipt_seq = receipt_seq + 1 WHERE id=@id RETURNING receipt_seq", new { id = branch.Id }, tx);
            var receipt = Receipt.Format(branch.Code, seq);
            var pid = Guid.NewGuid();
            await c.ExecuteAsync(@"INSERT INTO payments(id,student_id,branch_id,receipt_no,amount,received_at,idempotency_key)
                VALUES (@pid,@studentId,@bid,@receipt,@amount,@receivedAt,@idem)", new { pid, studentId, bid = branch.Id, receipt, amount, receivedAt, idem }, tx);
            await tx.CommitAsync();
            await cache.BumpAsync("coll:" + branch.Id);
            return Results.Created($"/students/{studentId}", new PaymentView
            {
                Id = pid, ReceiptNo = receipt, Amount = amount, BranchId = branch.Id, BranchName = branch.Name,
                ReceivedAt = receivedAt, CreatedAt = now, Reversed = false, StudentId = studentId, Due = due - amount
            });
        });

        app.MapPost("/payments/{paymentId}/reversal", async (Guid paymentId, ReversalReq? req, Database db, Cache cache) =>
        {
            var reason = Name(req?.Reason, "Reason", 500);
            await using var c = await db.OpenAsync();
            await using var tx = await c.BeginTransactionAsync();
            var p = await c.QuerySingleOrDefaultAsync<PayLookup>(
                "SELECT student_id,branch_id,receipt_no,amount FROM payments WHERE id=@paymentId", new { paymentId }, tx) ?? throw NotFound("Payment");
            // same student lock as payments → payment and reversal for one student never interleave
            await c.ExecuteAsync("SELECT 1 FROM students WHERE id=@sid FOR UPDATE", new { sid = p.StudentId }, tx);
            if (await c.ExecuteScalarAsync<bool>("SELECT EXISTS(SELECT 1 FROM reversals WHERE payment_id=@paymentId)", new { paymentId }, tx))
                throw new ApiException(409, "already_reversed", "This payment has already been reversed.");
            var id = Guid.NewGuid();
            var at = await c.ExecuteScalarAsync<DateTime>(
                "INSERT INTO reversals(id,payment_id,reason,branch_id,reversed_at) VALUES (@id,@paymentId,@reason,@bid,clock_timestamp()) RETURNING reversed_at",
                new { id, paymentId, reason, bid = p.BranchId }, tx);
            await tx.CommitAsync();
            await cache.BumpAsync("coll:" + p.BranchId);
            return Results.Created($"/payments/{paymentId}", new
            {
                id, paymentId, studentId = p.StudentId, receiptNo = p.ReceiptNo, amount = p.Amount, reason, reversedAt = at
            });
        });

        // ---------------- reports ----------------
        app.MapGet("/branches/{branchId}/collections", async (Guid branchId, string? date, Database db, Cache cache) =>
        {
            DateOnly day;
            if (string.IsNullOrWhiteSpace(date)) day = Dhaka.Today(DateTimeOffset.UtcNow);
            else if (!DateOnly.TryParseExact(date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out day))
                throw Bad("validation", "date must be in YYYY-MM-DD format.");
            if (day.Year < 2000 || day.Year > 2100) throw Bad("validation", "date is out of range (2000-2100).");
            await using (var c0 = await db.OpenAsync())
                if (!await c0.ExecuteScalarAsync<bool>("SELECT EXISTS(SELECT 1 FROM branches WHERE id=@branchId)", new { branchId })) throw NotFound("Branch");
            return await cache.GetOrCreateAsync("coll:" + branchId, day.ToString("yyyy-MM-dd"), ReportTtl, async () =>
            {
                var (s, e) = Dhaka.DayRange(day);
                await using var c = await db.OpenAsync();
                var pays = (await c.QueryAsync<CollectionPayment>(@"
                    SELECT p.id, p.receipt_no, p.amount, p.received_at, st.id AS student_id, st.name AS student_name
                    FROM payments p JOIN students st ON st.id=p.student_id
                    WHERE p.branch_id=@branchId AND p.received_at >= @s AND p.received_at < @e
                    ORDER BY p.received_at, p.receipt_no", new { branchId, s, e })).ToList();
                var revs = (await c.QueryAsync<CollectionReversal>(@"
                    SELECT r.id, p.id AS payment_id, p.receipt_no, p.amount, r.reason, r.reversed_at, st.id AS student_id, st.name AS student_name
                    FROM reversals r JOIN payments p ON p.id=r.payment_id JOIN students st ON st.id=p.student_id
                    WHERE r.branch_id=@branchId AND r.reversed_at >= @s AND r.reversed_at < @e
                    ORDER BY r.reversed_at", new { branchId, s, e })).ToList();
                long pt = pays.Sum(x => x.Amount), rt = revs.Sum(x => x.Amount);
                return new CollectionReport
                {
                    BranchId = branchId, Date = day.ToString("yyyy-MM-dd"),
                    PaymentsCount = pays.Count, PaymentsTotal = pt, ReversalsCount = revs.Count, ReversalsTotal = rt, NetTotal = pt - rt,
                    Payments = pays, Reversals = revs
                };
            });
        });

        // Bonus: total due of every student admitted at a branch, split by program
        app.MapGet("/branches/{branchId}/due-report", async (Guid branchId, Database db) =>
        {
            await using var c = await db.OpenAsync();
            var b = await c.QuerySingleOrDefaultAsync<BranchRow>("SELECT id,name,code FROM branches WHERE id=@branchId", new { branchId }) ?? throw NotFound("Branch");
            var programs = (await c.QueryAsync<DueProgram>(@"
                SELECT s.program_id, pr.name AS program_name, COUNT(*)::int AS student_count,
                       SUM(s.total_payable) AS total_payable,
                       SUM(COALESCE(pay.paid,0)) AS total_paid,
                       SUM(s.total_payable - COALESCE(pay.paid,0)) AS total_due
                FROM students s JOIN programs pr ON pr.id=s.program_id
                LEFT JOIN (SELECT p.student_id, SUM(p.amount) paid FROM payments p
                           WHERE NOT EXISTS (SELECT 1 FROM reversals r WHERE r.payment_id=p.id) GROUP BY p.student_id) pay ON pay.student_id=s.id
                WHERE s.branch_id=@branchId GROUP BY s.program_id, pr.name ORDER BY pr.name", new { branchId })).ToList();
            return new { branchId, branchName = b.Name, studentCount = programs.Sum(x => x.StudentCount), totalPayable = programs.Sum(x => x.TotalPayable),
                         totalPaid = programs.Sum(x => x.TotalPaid), totalDue = programs.Sum(x => x.TotalDue), programs };
        });
    }

    const string StudentSelect = @"
        SELECT s.id, s.name, s.mobile, s.branch_id, b.name AS branch_name, s.program_id, pr.name AS program_name,
               s.discount_percent, s.total_fee, s.total_discount, s.total_payable,
               COALESCE(pay.paid,0) AS total_paid, s.total_payable - COALESCE(pay.paid,0) AS due, s.enrolled_at
        FROM students s
        JOIN branches b ON b.id=s.branch_id JOIN programs pr ON pr.id=s.program_id
        LEFT JOIN (SELECT p.student_id, SUM(p.amount) AS paid FROM payments p
                   WHERE NOT EXISTS (SELECT 1 FROM reversals r WHERE r.payment_id=p.id) GROUP BY p.student_id) pay ON pay.student_id=s.id";

    const string PaymentSelect = @"
        SELECT p.id, p.receipt_no, p.amount, p.branch_id, b.name AS branch_name, p.received_at, p.created_at
        FROM payments p JOIN branches b ON b.id=p.branch_id";

    static async Task<StudentDetail?> LoadDetail(Database db, Guid id)
    {
        await using var c = await db.OpenAsync();
        var st = await c.QuerySingleOrDefaultAsync<StudentRow>(StudentSelect + " WHERE s.id=@id", new { id });
        if (st is null) return null;
        var courses = (await c.QueryAsync<EnrollmentCourseRow>(@"
            SELECT ec.course_id, co.name, ec.fee, ec.discount, ec.payable FROM enrollment_courses ec
            JOIN courses co ON co.id=ec.course_id WHERE ec.student_id=@id ORDER BY ec.position", new { id })).ToList();
        var pays = (await c.QueryAsync<PaymentRow>(@"
            SELECT p.id, p.receipt_no, p.amount, p.branch_id, b.name AS branch_name, p.received_at, p.created_at,
                   r.id AS reversal_id, r.reason AS reversal_reason, r.reversed_at
            FROM payments p JOIN branches b ON b.id=p.branch_id LEFT JOIN reversals r ON r.payment_id=p.id
            WHERE p.student_id=@id ORDER BY p.received_at DESC, p.receipt_no DESC", new { id })).Select(r => new PaymentView
        {
            Id = r.Id, ReceiptNo = r.ReceiptNo, Amount = r.Amount, BranchId = r.BranchId, BranchName = r.BranchName,
            ReceivedAt = r.ReceivedAt, CreatedAt = r.CreatedAt, Reversed = r.ReversalId is not null,
            Reversal = r.ReversalId is null ? null : new ReversalView { Id = r.ReversalId.Value, Reason = r.ReversalReason!, ReversedAt = r.ReversedAt!.Value }
        }).ToList();
        var d = new StudentDetail { Student = st.Copy(), Courses = courses, Payments = pays };
        foreach (var p in typeof(StudentRow).GetProperties().Where(p => p.CanWrite)) p.SetValue(d, p.GetValue(st));
        return d;
    }
}

public class CollectionPayment { public Guid Id { get; set; } public string ReceiptNo { get; set; } = ""; public long Amount { get; set; } public DateTime ReceivedAt { get; set; } public Guid StudentId { get; set; } public string StudentName { get; set; } = ""; }
public class CollectionReversal { public Guid Id { get; set; } public Guid PaymentId { get; set; } public string ReceiptNo { get; set; } = ""; public long Amount { get; set; } public string Reason { get; set; } = ""; public DateTime ReversedAt { get; set; } public Guid StudentId { get; set; } public string StudentName { get; set; } = ""; }
public class CollectionReport
{
    public Guid BranchId { get; set; } public string Date { get; set; } = "";
    public int PaymentsCount { get; set; } public long PaymentsTotal { get; set; }
    public int ReversalsCount { get; set; } public long ReversalsTotal { get; set; } public long NetTotal { get; set; }
    public List<CollectionPayment> Payments { get; set; } = new(); public List<CollectionReversal> Reversals { get; set; } = new();
}
public class DueProgram { public Guid ProgramId { get; set; } public string ProgramName { get; set; } = ""; public int StudentCount { get; set; } public long TotalPayable { get; set; } public long TotalPaid { get; set; } public long TotalDue { get; set; } }

public class PayLookup { public Guid StudentId { get; set; } public Guid BranchId { get; set; } public string ReceiptNo { get; set; } = ""; public long Amount { get; set; } }
