using Ledger.Api;
using Xunit;

namespace Ledger.Tests;

public class UnitTests
{
    [Theory]
    [InlineData(175, 50, 88)]      // 87.5 -> 88 (exactly .5 rounds up)
    [InlineData(100, 0, 0)]
    [InlineData(100, 100, 100)]
    [InlineData(25001, 15, 3750)]  // 3750.15
    [InlineData(10, 12.5, 1)]      // 1.25 -> 1
    [InlineData(1, 50, 1)]         // 0.5 -> 1
    public void Total_discount_rounds_half_up(long fee, decimal pct, long expected)
        => Assert.Equal(expected, Money.Discount(new[] { fee }, pct).total);

    [Fact]
    public void Per_course_discounts_always_add_up_to_the_total()
    {
        var fees = new long[] { 101, 101, 101 };
        var (total, parts) = Money.Discount(fees, 50m); // 151.5 -> 152
        Assert.Equal(152, total);
        Assert.Equal(total, parts.Sum());
        Assert.All(parts.Zip(fees), x => Assert.InRange(x.First, 0, x.Second));
    }

    [Fact]
    public void Dhaka_day_is_utc_plus_six()
    {
        var (s, e) = Dhaka.DayRange(new DateOnly(2026, 12, 12));
        Assert.Equal(new DateTime(2026, 12, 11, 18, 0, 0, DateTimeKind.Utc), s);
        Assert.Equal(new DateTime(2026, 12, 12, 18, 0, 0, DateTimeKind.Utc), e);
        Assert.Equal(new DateOnly(2026, 12, 12), Dhaka.Today(new DateTimeOffset(2026, 12, 11, 19, 0, 0, TimeSpan.Zero)));
    }

    [Fact]
    public void Timestamp_without_zone_is_read_as_Bangladesh_time()
    {
        Assert.True(Dhaka.TryParseInstant("2026-12-12T10:00:00", out var utc));
        Assert.Equal(new DateTime(2026, 12, 12, 4, 0, 0, DateTimeKind.Utc), utc);
        Assert.True(Dhaka.TryParseInstant("2026-12-12T10:00:00Z", out utc));
        Assert.Equal(10, utc.Hour);
        Assert.False(Dhaka.TryParseInstant("garbage", out _));
    }

    [Fact]
    public void Receipt_has_ten_digits_with_branch_prefix()
    {
        Assert.Equal("1000000001", Receipt.Format(100, 1));
        Assert.Equal("1239999999", Receipt.Format(123, 9_999_999));
        Assert.Throws<ApiException>(() => Receipt.Format(100, 10_000_000));
    }

    [Fact]
    public void Mobile_digits_normalise_880_prefix()
        => Assert.Equal("01712345678", Mobile.Digits("+880 1712-345678"));
}
