using System.Globalization;
using System.Text.RegularExpressions;

namespace Ledger.Api;

public class ApiException(int status, string code, string message) : Exception(message)
{
    public int Status { get; } = status;
    public string Code { get; } = code;
}

/// <summary>Whole-taka money rules from the brief.</summary>
public static class Money
{
    /// <summary>
    /// Total discount = round-half-up(totalFee * pct / 100) to a whole taka.
    /// The per-course split uses largest-remainder allocation so the parts always add up to the total.
    /// </summary>
    public static (long total, long[] perCourse) Discount(long[] fees, decimal pct)
    {
        var exact = fees.Select(f => f * pct / 100m).ToArray();
        long total = (long)Math.Round(exact.Sum(), 0, MidpointRounding.AwayFromZero);
        var parts = exact.Select(e => (long)Math.Floor(e)).ToArray();
        long remaining = total - parts.Sum();
        var order = Enumerable.Range(0, fees.Length)
            .OrderByDescending(i => exact[i] - Math.Floor(exact[i])).ThenBy(i => i).ToArray();
        for (int k = 0; remaining > 0 && order.Length > 0; k++, remaining--)
            parts[order[k % order.Length]]++;
        return (total, parts);
    }
}

public static class Dhaka
{
    public static readonly TimeSpan Offset = TimeSpan.FromHours(6); // Asia/Dhaka, no DST

    public static DateOnly Today(DateTimeOffset now) => DateOnly.FromDateTime(now.ToOffset(Offset).DateTime);

    /// <summary>UTC instants [start, end) covering a Bangladesh calendar day.</summary>
    public static (DateTime startUtc, DateTime endUtc) DayRange(DateOnly day)
    {
        var start = new DateTimeOffset(day.ToDateTime(TimeOnly.MinValue), Offset);
        return (start.UtcDateTime, start.AddDays(1).UtcDateTime);
    }

    static readonly Regex HasZone = new(@"(Z|[+-]\d{2}:?\d{2})$", RegexOptions.IgnoreCase | RegexOptions.Compiled);

    /// <summary>Parses an ISO timestamp; one with no zone is read as Bangladesh time, never server-local time.</summary>
    public static bool TryParseInstant(string s, out DateTime utc)
    {
        utc = default;
        s = s.Trim();
        if (HasZone.IsMatch(s))
        {
            if (!DateTimeOffset.TryParse(s, CultureInfo.InvariantCulture, DateTimeStyles.None, out var o)) return false;
            utc = o.UtcDateTime; return true;
        }
        if (!DateTime.TryParse(s, CultureInfo.InvariantCulture, DateTimeStyles.None, out var dt)) return false;
        utc = new DateTimeOffset(DateTime.SpecifyKind(dt, DateTimeKind.Unspecified), Offset).UtcDateTime;
        return true;
    }
}

public static class Receipt
{
    /// <summary>10 digits: 3-digit branch code + 7-digit per-branch running number.</summary>
    public static string Format(int branchCode, long seq)
    {
        if (seq < 1 || seq > 9_999_999) throw new ApiException(500, "receipt_exhausted", "Receipt numbers for this branch are exhausted.");
        return $"{branchCode:D3}{seq:D7}";
    }
}

public static class Mobile
{
    public static string Digits(string s)
    {
        var d = new string(s.Where(char.IsAsciiDigit).ToArray());
        return d.StartsWith("880") && d.Length == 13 ? "0" + d[3..] : d;
    }
}
