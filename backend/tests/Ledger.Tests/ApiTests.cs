using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Xunit;

namespace Ledger.Tests;

/// <summary>Real HTTP + real PostgreSQL (TEST_POSTGRES_CONNECTION, default: local ledger_test db). Redis is optional.</summary>
public class ApiFixture : WebApplicationFactory<Program>
{
    public ApiFixture()
    {
        Environment.SetEnvironmentVariable("POSTGRES_CONNECTION", Environment.GetEnvironmentVariable("TEST_POSTGRES_CONNECTION")
            ?? "Host=localhost;Port=5432;Database=ledger_test;Username=ledger;Password=ledger;Maximum Pool Size=100");
        Environment.SetEnvironmentVariable("ASPNETCORE_URLS", "http://127.0.0.1:0");
    }
}

public class ApiTests(ApiFixture f) : IClassFixture<ApiFixture>
{
    readonly HttpClient http = f.CreateClient();

    static JsonElement J(HttpResponseMessage r) => r.Content.ReadFromJsonAsync<JsonElement>().Result;

    async Task<(HttpStatusCode, JsonElement)> Send(HttpMethod m, string url, object? body = null, string? idem = null)
    {
        var req = new HttpRequestMessage(m, url);
        if (body is not null) req.Content = JsonContent.Create(body);
        if (idem is not null) req.Headers.Add("Idempotency-Key", idem);
        var res = await http.SendAsync(req);
        var text = await res.Content.ReadAsStringAsync();
        return (res.StatusCode, text.Length == 0 ? default : JsonDocument.Parse(text).RootElement.Clone());
    }

    async Task<string> Branch() => (await Send(HttpMethod.Post, "/branches", new { name = "B-" + Guid.NewGuid().ToString("N")[..8] })).Item2.GetProperty("id").GetString()!;

    async Task<(string program, string[] courses)> Program(params long[] fees)
    {
        var (_, p) = await Send(HttpMethod.Post, "/programs", new { name = "P-" + Guid.NewGuid().ToString("N")[..8], courses = fees.Select((x, i) => new { name = "C" + i, fee = x }) });
        return (p.GetProperty("id").GetString()!, p.GetProperty("courses").EnumerateArray().Select(c => c.GetProperty("id").GetString()!).ToArray());
    }

    async Task<string> Student(string branch, string program, string[] courses, decimal pct = 0)
    {
        var (st, s) = await Send(HttpMethod.Post, "/students", new { name = "S", mobile = "01700000000", branchId = branch, programId = program, courseIds = courses, discountPercent = pct });
        Assert.Equal(HttpStatusCode.Created, st);
        return s.GetProperty("student").GetProperty("id").GetString()!;
    }

    Task<(HttpStatusCode, JsonElement)> Pay(string student, string branch, long amount, string? at = null, string? idem = null)
        => Send(HttpMethod.Post, $"/students/{student}/payments", new { branchId = branch, amount, receivedAt = at }, idem);

    [Fact]
    public async Task Admission_computes_fee_discount_and_payable()
    {
        var b = await Branch(); var (p, c) = await Program(100, 75);
        var (_, s) = await Send(HttpMethod.Post, "/students", new { name = "A", mobile = "01700000001", branchId = b, programId = p, courseIds = c, discountPercent = 50 });
        var st = s.GetProperty("student");
        Assert.Equal(175, st.GetProperty("totalFee").GetInt64());
        Assert.Equal(88, st.GetProperty("totalDiscount").GetInt64());   // 87.5 -> 88
        Assert.Equal(87, st.GetProperty("totalPayable").GetInt64());
        Assert.Equal(87, st.GetProperty("due").GetInt64());
        Assert.Equal(88, s.GetProperty("courses").EnumerateArray().Sum(x => x.GetProperty("discount").GetInt64()));
    }

    [Fact]
    public async Task Responses_expose_student_fields_at_top_level_and_payment_returns_due()
    {
        var b = await Branch(); var (p, c) = await Program(1000);
        var (_, s) = await Send(HttpMethod.Post, "/students", new { name = "T", mobile = "01700000009", branchId = b, programId = p, courseIds = c, discountPercent = 0 });
        Assert.Equal(1000, s.GetProperty("totalPayable").GetInt64());
        Assert.Equal(s.GetProperty("id").GetString(), s.GetProperty("student").GetProperty("id").GetString());
        var (_, pay) = await Pay(s.GetProperty("id").GetString()!, b, 300);
        Assert.Equal(700, pay.GetProperty("due").GetInt64());
        Assert.Equal(s.GetProperty("id").GetString(), pay.GetProperty("studentId").GetString());
        var (_, d) = await Send(HttpMethod.Get, $"/students/{s.GetProperty("id").GetString()}");
        Assert.Equal(300, d.GetProperty("totalPaid").GetInt64());
    }

    [Fact]
    public async Task Bad_input_is_rejected_with_400()
    {
        var b = await Branch(); var (p, c) = await Program(1000);
        Assert.Equal(HttpStatusCode.BadRequest, (await Send(HttpMethod.Post, "/students", new { name = "A", mobile = "01700000001", branchId = b, programId = p, courseIds = c, discountPercent = 101 })).Item1);
        Assert.Equal(HttpStatusCode.BadRequest, (await Send(HttpMethod.Post, "/students", new { name = "A", mobile = "01700000001", branchId = b, programId = p, courseIds = c, discountPercent = 10.123 })).Item1);
        Assert.Equal(HttpStatusCode.BadRequest, (await Send(HttpMethod.Post, "/students", new { name = "A", mobile = "01700000001", branchId = b, programId = p, courseIds = Array.Empty<string>(), discountPercent = 0 })).Item1);
        var s = await Student(b, p, c);
        Assert.Equal(HttpStatusCode.BadRequest, (await Send(HttpMethod.Post, $"/students/{s}/payments", new { branchId = b, amount = 10.5 })).Item1);
        Assert.Equal(HttpStatusCode.BadRequest, (await Pay(s, b, 0)).Item1);
        Assert.Equal(HttpStatusCode.BadRequest, (await Pay(s, b, 10, DateTime.UtcNow.AddHours(2).ToString("o"))).Item1);
    }

    [Fact]
    public async Task Fee_change_does_not_touch_existing_students()
    {
        var b = await Branch(); var (p, c) = await Program(1000);
        var s = await Student(b, p, c, 10);
        Assert.Equal(HttpStatusCode.OK, (await Send(HttpMethod.Patch, $"/courses/{c[0]}", new { fee = 5000 })).Item1);
        var (_, d) = await Send(HttpMethod.Get, $"/students/{s}");
        Assert.Equal(900, d.GetProperty("student").GetProperty("totalPayable").GetInt64());
        Assert.Equal(1000, d.GetProperty("courses")[0].GetProperty("fee").GetInt64());
        var s2 = await Student(b, p, c, 10); // new admission sees the new fee
        Assert.Equal(4500, (await Send(HttpMethod.Get, $"/students/{s2}")).Item2.GetProperty("student").GetProperty("totalPayable").GetInt64());
    }

    [Fact]
    public async Task Cannot_pay_more_than_due_even_when_many_cashiers_pay_at_once()
    {
        var b1 = await Branch(); var b2 = await Branch(); var (p, c) = await Program(10_000);
        var s = await Student(b1, p, c);
        var results = await Task.WhenAll(Enumerable.Range(0, 40).Select(i => Pay(s, i % 2 == 0 ? b1 : b2, 500)));
        Assert.Equal(20, results.Count(r => r.Item1 == HttpStatusCode.Created));
        Assert.Equal(20, results.Count(r => r.Item1 == HttpStatusCode.UnprocessableEntity));
        var (_, d) = await Send(HttpMethod.Get, $"/students/{s}");
        Assert.Equal(0, d.GetProperty("student").GetProperty("due").GetInt64());
        Assert.Equal(10_000, d.GetProperty("student").GetProperty("totalPaid").GetInt64());
    }

    [Fact]
    public async Task Receipt_numbers_are_ten_digits_per_branch_gapless_and_unique_even_with_failures()
    {
        var b = await Branch(); var (p, c) = await Program(300);
        var students = new List<string>();
        for (int i = 0; i < 10; i++) students.Add(await Student(b, p, c));
        // 10 students x 5 attempts of 100 each: 3 succeed, 2 fail with 422 -> failures must not burn receipt numbers
        var tasks = students.SelectMany(s => Enumerable.Range(0, 5).Select(_ => Pay(s, b, 100))).ToArray();
        var res = await Task.WhenAll(tasks);
        var ok = res.Where(r => r.Item1 == HttpStatusCode.Created).Select(r => r.Item2.GetProperty("receiptNo").GetString()!).ToList();
        Assert.Equal(30, ok.Count);
        Assert.All(ok, r => Assert.Equal(10, r.Length));
        Assert.Equal(30, ok.Distinct().Count());
        Assert.Single(ok.Select(r => r[..3]).Distinct());
        var seq = ok.Select(r => long.Parse(r[3..])).OrderBy(x => x).ToList();
        Assert.Equal(Enumerable.Range((int)seq[0], 30).Select(x => (long)x), seq);
        Assert.Equal(1, seq[0]);
    }

    [Fact]
    public async Task Different_branches_have_different_receipt_prefixes()
    {
        var b1 = await Branch(); var b2 = await Branch(); var (p, c) = await Program(1000);
        var s = await Student(b1, p, c);
        var r1 = (await Pay(s, b1, 10)).Item2.GetProperty("receiptNo").GetString()!;
        var r2 = (await Pay(s, b2, 10)).Item2.GetProperty("receiptNo").GetString()!;
        Assert.NotEqual(r1[..3], r2[..3]);
    }

    [Fact]
    public async Task Payment_can_be_reversed_once_and_concurrent_reversals_yield_one_success()
    {
        var b = await Branch(); var (p, c) = await Program(1000);
        var s = await Student(b, p, c);
        var pay = (await Pay(s, b, 400)).Item2; var pid = pay.GetProperty("id").GetString()!;
        Assert.Equal(HttpStatusCode.BadRequest, (await Send(HttpMethod.Post, $"/payments/{pid}/reversal", new { reason = " " })).Item1);
        var res = await Task.WhenAll(Enumerable.Range(0, 10).Select(_ => Send(HttpMethod.Post, $"/payments/{pid}/reversal", new { reason = "wrong student" })));
        Assert.Equal(1, res.Count(r => r.Item1 == HttpStatusCode.Created));
        Assert.Equal(9, res.Count(r => r.Item1 == HttpStatusCode.Conflict));
        var (_, d) = await Send(HttpMethod.Get, $"/students/{s}");
        Assert.Equal(1000, d.GetProperty("student").GetProperty("due").GetInt64());
        Assert.True(d.GetProperty("payments")[0].GetProperty("reversed").GetBoolean());
        // a reversed receipt number is never handed out again: next payment gets the next number
        var next = (await Pay(s, b, 400)).Item2.GetProperty("receiptNo").GetString()!;
        Assert.NotEqual(pay.GetProperty("receiptNo").GetString(), next);
    }

    [Fact]
    public async Task Idempotency_key_makes_a_retried_payment_a_single_payment()
    {
        var b = await Branch(); var (p, c) = await Program(1000);
        var s = await Student(b, p, c);
        var key = Guid.NewGuid().ToString();
        var res = await Task.WhenAll(Enumerable.Range(0, 8).Select(_ => Pay(s, b, 100, null, key)));
        Assert.All(res, r => Assert.True(r.Item1 is HttpStatusCode.Created or HttpStatusCode.OK));
        Assert.Single(res.Select(r => r.Item2.GetProperty("id").GetString()).Distinct());
        Assert.Equal(900, (await Send(HttpMethod.Get, $"/students/{s}")).Item2.GetProperty("student").GetProperty("due").GetInt64());
    }

    [Fact]
    public async Task Same_amount_twice_with_different_keys_is_two_payments_and_a_reused_key_with_other_data_is_refused()
    {
        var b = await Branch(); var (p, c) = await Program(1000);
        var s = await Student(b, p, c);
        var r1 = await Pay(s, b, 200, null, "key-1"); var r2 = await Pay(s, b, 200, null, "key-2");
        Assert.NotEqual(r1.Item2.GetProperty("id").GetString(), r2.Item2.GetProperty("id").GetString());
        Assert.NotEqual(r1.Item2.GetProperty("receiptNo").GetString(), r2.Item2.GetProperty("receiptNo").GetString());
        var bad = await Pay(s, b, 300, null, "key-1");   // same key, different amount
        Assert.Equal(HttpStatusCode.UnprocessableEntity, bad.Item1);
        Assert.Equal("idempotency_key_reused", bad.Item2.GetProperty("code").GetString());
        Assert.Equal(600, (await Send(HttpMethod.Get, $"/students/{s}")).Item2.GetProperty("student").GetProperty("due").GetInt64());
    }

    [Fact]
    public async Task Collection_report_uses_bangladesh_days_and_later_reversal_does_not_change_old_day()
    {
        var b = await Branch(); var (p, c) = await Program(10_000);
        var s = await Student(b, p, c);
        // 2026-01-01 19:00 UTC = 2026-01-02 01:00 in Dhaka -> belongs to 2 Jan
        var p1 = (await Pay(s, b, 1000, "2026-01-01T19:00:00Z")).Item2;
        // 2026-01-01 17:59 UTC = 2026-01-01 23:59 in Dhaka -> belongs to 1 Jan
        await Pay(s, b, 200, "2026-01-01T17:59:00Z");
        // zone-less time is Bangladesh time: 10:00 on 3 Jan Dhaka
        await Pay(s, b, 300, "2026-01-03T10:00:00");

        async Task<JsonElement> Report(string date) => (await Send(HttpMethod.Get, $"/branches/{b}/collections?date={date}")).Item2;
        Assert.Equal(200, (await Report("2026-01-01")).GetProperty("paymentsTotal").GetInt64());
        Assert.Equal(1000, (await Report("2026-01-02")).GetProperty("paymentsTotal").GetInt64());
        Assert.Equal(300, (await Report("2026-01-03")).GetProperty("paymentsTotal").GetInt64());

        Assert.Equal(HttpStatusCode.Created, (await Send(HttpMethod.Post, $"/payments/{p1.GetProperty("id").GetString()}/reversal", new { reason = "typo" })).Item1);

        var jan2 = await Report("2026-01-02"); // unchanged by the later reversal
        Assert.Equal(1000, jan2.GetProperty("paymentsTotal").GetInt64());
        Assert.Equal(0, jan2.GetProperty("reversalsTotal").GetInt64());
        var today = await Report(Api(DateTimeOffset.UtcNow)); // reversal counted today, on the original payment's branch
        Assert.Equal(1000, today.GetProperty("reversalsTotal").GetInt64());
        Assert.Equal(-1000, today.GetProperty("netTotal").GetInt64());
        Assert.Equal(HttpStatusCode.BadRequest, (await Send(HttpMethod.Get, $"/branches/{b}/collections?date=02-01-2026")).Item1);
    }

    [Fact]
    public async Task Payment_belongs_to_the_cashier_branch_not_the_admission_branch()
    {
        var home = await Branch(); var other = await Branch(); var (p, c) = await Program(1000);
        var s = await Student(home, p, c);
        await Pay(s, other, 250);
        var today = Api(DateTimeOffset.UtcNow);
        Assert.Equal(250, (await Send(HttpMethod.Get, $"/branches/{other}/collections?date={today}")).Item2.GetProperty("paymentsTotal").GetInt64());
        Assert.Equal(0, (await Send(HttpMethod.Get, $"/branches/{home}/collections?date={today}")).Item2.GetProperty("paymentsTotal").GetInt64());
    }

    [Fact]
    public async Task Due_report_groups_by_program()
    {
        var b = await Branch(); var (p, c) = await Program(1000); var (p2, c2) = await Program(500);
        var s1 = await Student(b, p, c); await Student(b, p, c); await Student(b, p2, c2);
        await Pay(s1, b, 300);
        var (_, r) = await Send(HttpMethod.Get, $"/branches/{b}/due-report");
        Assert.Equal(3, r.GetProperty("studentCount").GetInt32());
        Assert.Equal(2200, r.GetProperty("totalDue").GetInt64());
        Assert.Equal(2, r.GetProperty("programs").GetArrayLength());
    }

    static string Api(DateTimeOffset now) => Ledger.Api.Dhaka.Today(now).ToString("yyyy-MM-dd");

    [Fact]
    public async Task Search_by_name_or_mobile()
    {
        var b = await Branch(); var (p, c) = await Program(1000);
        var uniq = Guid.NewGuid().ToString("N")[..8];
        var mob = "19" + Random.Shared.NextInt64(10_000_000, 99_999_999);
        await Send(HttpMethod.Post, "/students", new { name = "Zed " + uniq, mobile = "+880" + mob, branchId = b, programId = p, courseIds = c, discountPercent = 0 });
        Assert.Single((await Send(HttpMethod.Get, "/students?q=" + uniq)).Item2.EnumerateArray());
        Assert.Single((await Send(HttpMethod.Get, "/students?q=0" + mob)).Item2.EnumerateArray());
    }
}

public class ErrorShapeTests(ApiFixture f) : IClassFixture<ApiFixture>
{
    readonly HttpClient http = f.CreateClient();

    [Theory]
    [InlineData("POST", "/branches", "{ not json", "application/json", 400)]
    [InlineData("POST", "/branches", "name=x", "text/plain", 415)]
    [InlineData("GET", "/students/not-a-guid", null, null, 400)]
    [InlineData("GET", "/no/such/route", null, null, 404)]
    [InlineData("DELETE", "/branches", null, null, 405)]
    [InlineData("GET", "/students/00000000-0000-0000-0000-000000000000", null, null, 404)]
    public async Task Every_error_is_json_with_code_and_message(string method, string url, string? body, string? ct, int status)
    {
        var req = new HttpRequestMessage(new HttpMethod(method), url);
        if (body is not null) req.Content = new StringContent(body, System.Text.Encoding.UTF8, ct!);
        var res = await http.SendAsync(req);
        Assert.Equal(status, (int)res.StatusCode);
        var json = JsonDocument.Parse(await res.Content.ReadAsStringAsync()).RootElement;
        Assert.True(json.TryGetProperty("code", out _) && json.TryGetProperty("message", out _));
    }
}

public class HardeningTests(ApiFixture f) : IClassFixture<ApiFixture>
{
    readonly HttpClient http = f.CreateClient();

    [Theory]
    [InlineData("0001-01-01")] [InlineData("9999-12-31")] [InlineData("2026-13-40")] [InlineData("12/12/2026")]
    public async Task Odd_report_dates_are_400_not_500(string date)
    {
        var b = (await (await http.PostAsJsonAsync("/branches", new { name = "H-" + Guid.NewGuid().ToString("N")[..8] })).Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString();
        Assert.Equal(HttpStatusCode.BadRequest, (await http.GetAsync($"/branches/{b}/collections?date={date}")).StatusCode);
    }

    [Fact]
    public async Task Control_characters_and_huge_numbers_are_400()
    {
        Assert.Equal(HttpStatusCode.BadRequest, (await http.PostAsJsonAsync("/branches", new { name = "bad\u0000name" })).StatusCode);
        var r = await http.PostAsync("/programs", new StringContent("{\"name\":\"P\",\"courses\":[{\"name\":\"C\",\"fee\":1e40}]}", System.Text.Encoding.UTF8, "application/json"));
        Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode);
    }
}
