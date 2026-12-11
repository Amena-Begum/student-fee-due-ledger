using System.Reflection;
using System.Text.Json;
using Dapper;
using Npgsql;
using StackExchange.Redis;

namespace Ledger.Api;

public class Database(NpgsqlDataSource ds)
{
    public NpgsqlDataSource Source => ds;
    public async Task<NpgsqlConnection> OpenAsync() => await ds.OpenConnectionAsync();

    /// <summary>Applies schema.sql under an advisory lock so several instances can start together.</summary>
    public async Task MigrateAsync()
    {
        var sql = await new StreamReader(Assembly.GetExecutingAssembly()
            .GetManifestResourceStream(Assembly.GetExecutingAssembly().GetManifestResourceNames().First(n => n.EndsWith("schema.sql")))!).ReadToEndAsync();
        await using var c = await OpenAsync();
        await using var tx = await c.BeginTransactionAsync();
        await c.ExecuteAsync("SELECT pg_advisory_xact_lock(727001)", transaction: tx);
        await c.ExecuteAsync(sql, transaction: tx);
        await tx.CommitAsync();
    }
}

/// <summary>
/// Redis is only ever a cache: every call swallows failures so the API keeps working (just slower) if Redis is down.
/// Entries are keyed with a version counter that writers INCR, so stale data is never read after a write.
/// </summary>
public class Cache(ILogger<Cache> log, string? connection)
{
    readonly Lazy<ConnectionMultiplexer?> mux = new(() =>
    {
        if (string.IsNullOrWhiteSpace(connection)) return null;
        try
        {
            var o = ConfigurationOptions.Parse(connection);
            o.AbortOnConnectFail = false; o.ConnectTimeout = 1000; o.SyncTimeout = 300; o.AsyncTimeout = 300; o.ConnectRetry = 1;
            return ConnectionMultiplexer.Connect(o);
        }
        catch (Exception e) { log.LogWarning(e, "Redis unavailable, running without cache"); return null; }
    });

    IDatabase? Db => mux.Value is { IsConnected: true } m ? m.GetDatabase() : null;

    public async Task<long> VersionAsync(string scope)
    {
        try { var db = Db; if (db is null) return -1; var v = await db.StringGetAsync("ver:" + scope); return v.HasValue ? (long)v : 0; }
        catch (Exception e) { log.LogWarning(e, "cache version read failed"); return -1; }
    }

    public async Task BumpAsync(string scope)
    {
        for (int attempt = 0; attempt < 2; attempt++)
        {
            try { var db = Db; if (db is null) return; await db.StringIncrementAsync("ver:" + scope); return; }
            catch (Exception e) { log.LogWarning(e, "cache bump failed (attempt {Attempt})", attempt + 1); }
        }
    }

    public async Task<T> GetOrCreateAsync<T>(string scope, string key, TimeSpan ttl, Func<Task<T>> factory)
    {
        long ver = await VersionAsync(scope);
        if (ver < 0) return await factory();
        var full = $"c:{scope}:{ver}:{key}";
        try
        {
            var hit = await Db!.StringGetAsync(full);
            if (hit.HasValue) return JsonSerializer.Deserialize<T>((string)hit!, JsonOpts)!;
        }
        catch (Exception e) { log.LogWarning(e, "cache read failed"); }
        var value = await factory();
        try { await Db!.StringSetAsync(full, JsonSerializer.Serialize(value, JsonOpts), ttl); }
        catch (Exception e) { log.LogWarning(e, "cache write failed"); }
        return value;
    }

    static readonly JsonSerializerOptions JsonOpts = new(JsonSerializerDefaults.Web);
}
