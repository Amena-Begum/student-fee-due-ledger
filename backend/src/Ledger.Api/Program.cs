using System.Text.Json;
using Dapper;
using Ledger.Api;
using Npgsql;

DefaultTypeMap.MatchNamesWithUnderscores = true;

var builder = WebApplication.CreateBuilder(args);
if (Environment.GetEnvironmentVariable("ASPNETCORE_URLS") is null && builder.Configuration["urls"] is null)
    builder.WebHost.UseUrls("http://0.0.0.0:8080");

var pg = builder.Configuration["POSTGRES_CONNECTION"]
         ?? "Host=localhost;Port=5432;Database=ledger;Username=ledger;Password=ledger;Maximum Pool Size=50";
var redis = builder.Configuration["REDIS_CONNECTION"] ?? "localhost:6379";

builder.Services.AddSingleton(NpgsqlDataSource.Create(pg));
builder.Services.AddSingleton<Database>();
builder.Services.AddSingleton(sp => new Cache(sp.GetRequiredService<ILogger<Cache>>(), redis));
builder.Services.ConfigureHttpJsonOptions(o => o.SerializerOptions.PropertyNameCaseInsensitive = true);
builder.Services.Configure<Microsoft.AspNetCore.Routing.RouteHandlerOptions>(o => o.ThrowOnBadRequest = true);
builder.Services.AddCors(o => o.AddDefaultPolicy(p =>
{
    var origins = builder.Configuration["CORS_ORIGINS"];
    if (string.IsNullOrWhiteSpace(origins) || origins == "*") p.AllowAnyOrigin();
    else p.WithOrigins(origins.Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries));
    p.AllowAnyHeader().AllowAnyMethod().WithExposedHeaders("Idempotent-Replayed");
}));

var app = builder.Build();
app.UseCors();
// 404 / 405 / 415 etc. that have no body of their own still answer with JSON
app.UseStatusCodePages(async ctx =>
{
    var s = ctx.HttpContext.Response.StatusCode;
    await ctx.HttpContext.Response.WriteAsJsonAsync(new { code = s == 404 ? "not_found" : s == 405 ? "method_not_allowed" : "http_" + s, message = s == 404 ? "No such endpoint or record." : "The request could not be processed." });
});

// Every failure becomes { code, message } with a sensible status, never an HTML/stack-trace page.
app.Use(async (ctx, next) =>
{
    try { await next(); }
    catch (ApiException e) { await Write(ctx, e.Status, e.Code, e.Message); }
    catch (BadHttpRequestException e)
    { await Write(ctx, e.StatusCode, e.StatusCode == 415 ? "unsupported_media_type" : "invalid_request", e.StatusCode == 415 ? "Send the body as application/json." : "The request is not valid: malformed JSON, a wrong field type or a bad id."); }
    catch (Exception e) when (e is JsonException or FormatException)
    { await Write(ctx, 400, "invalid_request", "The request body is not valid JSON or has a wrong field type."); }
    catch (PostgresException e)
    {
        app.Logger.LogWarning(e, "postgres error {State}", e.SqlState);
        if (e.SqlState == PostgresErrorCodes.UniqueViolation) await Write(ctx, 409, "conflict", "This conflicts with an existing record.");
        else if (e.SqlState.StartsWith("22")) await Write(ctx, 400, "validation", "A value is not acceptable (bad characters or out of range).");
        else await Write(ctx, 500, "server_error", "Something went wrong on the server.");
    }
    catch (NpgsqlException e)
    {
        app.Logger.LogError(e, "database error");
        await Write(ctx, 503, "database_unavailable", "The database is not reachable right now. Please try again.");
    }
    catch (Exception e)
    {
        app.Logger.LogError(e, "unhandled");
        await Write(ctx, 500, "server_error", "Something went wrong on the server.");
    }
});
static Task Write(HttpContext ctx, int status, string code, string message)
{
    if (ctx.Response.HasStarted) return Task.CompletedTask;
    ctx.Response.Clear();
    ctx.Response.StatusCode = status;
    return ctx.Response.WriteAsJsonAsync(new { code, message });
}

await app.Services.GetRequiredService<Database>().MigrateAsync();
app.MapGet("/health", () => Results.Ok(new { status = "ok" }));
Endpoints.Map(app);
app.Run();

public partial class Program;
