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
builder.Services.AddCors(o => o.AddDefaultPolicy(p =>
{
    var origins = builder.Configuration["CORS_ORIGINS"];
    if (string.IsNullOrWhiteSpace(origins) || origins == "*") p.AllowAnyOrigin();
    else p.WithOrigins(origins.Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries));
    p.AllowAnyHeader().AllowAnyMethod().WithExposedHeaders("Idempotent-Replay");
}));

var app = builder.Build();
app.UseCors();

// Every failure becomes { code, message } with a sensible status, never an HTML/stack-trace page.
app.Use(async (ctx, next) =>
{
    try { await next(); }
    catch (ApiException e) { await Write(ctx, e.Status, e.Code, e.Message); }
    catch (Exception e) when (e is BadHttpRequestException or JsonException or FormatException)
    { await Write(ctx, 400, "invalid_request", "The request body is not valid JSON or has a wrong field type."); }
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
