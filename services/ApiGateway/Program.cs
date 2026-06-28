using Ocelot.DependencyInjection;
using Ocelot.Middleware;
using Serilog;

Log.Logger = new LoggerConfiguration().WriteTo.Console().CreateLogger();

var builder = WebApplication.CreateBuilder(args);
builder.Host.UseSerilog();

builder.Configuration.AddJsonFile("ocelot.json", optional: false, reloadOnChange: true);

builder.Services.AddOcelot();
builder.Services.AddHealthChecks();
builder.Services.AddCors(o => o.AddDefaultPolicy(
    p => p.AllowAnyOrigin().AllowAnyMethod().AllowAnyHeader()));

builder.Services.AddEndpointsApiExplorer();

var app = builder.Build();

app.UseCors();

app.Use(async (context, next) =>
{
    var forwarded = context.Request.Headers["X-Forwarded-For"].FirstOrDefault();
    var clientIp  = forwarded?.Split(',').FirstOrDefault()?.Trim()
                    ?? context.Connection.RemoteIpAddress?.ToString()
                    ?? "unknown";
    // Убираем IPv4-mapped IPv6 (напр. ::ffff:1.2.3.4)
    if (clientIp.StartsWith("::ffff:")) clientIp = clientIp[7..];
    context.Request.Headers["X-Real-IP"] = clientIp;
    await next();
});

app.MapHealthChecks("/health");

await app.UseOcelot();

Log.Information("API started at port: 8080");
app.Run();
