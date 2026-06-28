using MassTransit;
using Microsoft.EntityFrameworkCore;
using ReportService.Application;
using ReportService.Consumers;
using ReportService.Infrastructure;
using Serilog;

Log.Logger = new LoggerConfiguration().WriteTo.Console().CreateLogger();
var builder = WebApplication.CreateBuilder(args);
builder.Host.UseSerilog();

builder.Services.AddDbContext<ReportDbContext>(opt =>
    opt.UseNpgsql(builder.Configuration.GetConnectionString("Postgres"),
        o => o.EnableRetryOnFailure(5, TimeSpan.FromSeconds(10), null)));

builder.Services.AddStackExchangeRedisCache(opt =>
{
    opt.Configuration = builder.Configuration.GetConnectionString("Redis");
    opt.InstanceName = "reports:";
});

builder.Services.AddSingleton<MetricsAggregator>();
builder.Services.AddHostedService<SnapshotBackgroundService>();

builder.Services.AddMassTransit(cfg =>
{
    cfg.AddConsumer<OrderDeliveredConsumer>();
    cfg.AddConsumer<OrderCancelledConsumer>();
    cfg.AddConsumer<OrderConfirmedConsumer>();
    cfg.AddConsumer<StockLowConsumer>();

    cfg.UsingRabbitMq((ctx, rmq) =>
    {
        var rb = builder.Configuration.GetSection("RabbitMQ");
        rmq.Host(rb["Host"], rb["VirtualHost"], h =>
        {
            h.Username(rb["Username"]!);
            h.Password(rb["Password"]!);
        });
        rmq.ConfigureEndpoints(ctx);
    });
});

builder.Services.AddControllers();
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen(c =>
    c.SwaggerDoc("v1", new() { Title = "Report Service API", Version = "v1" }));
builder.Services.AddCors(o => o.AddDefaultPolicy(
    p => p.AllowAnyOrigin().AllowAnyMethod().AllowAnyHeader()));
builder.Services.AddHealthChecks();

var app = builder.Build();

using (var scope = app.Services.CreateScope())
    await scope.ServiceProvider.GetRequiredService<ReportDbContext>().Database.EnsureCreatedAsync();

app.UseSerilogRequestLogging();
app.UseCors();
app.UseSwagger();
app.UseSwaggerUI(c => c.SwaggerEndpoint("/swagger/v1/swagger.json", "Report Service v1"));
app.MapControllers();
app.MapHealthChecks("/health");


Log.Information("Report Service запущен на порту 8084");
app.Run();

// auto screen every 30 minutes, keep 48 hours of history (96 records)
public class SnapshotBackgroundService(IServiceScopeFactory scopeFactory, ILogger<SnapshotBackgroundService> log)
    : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        // First screenshot after 5 minutes, then every 30 minutes
        await Task.Delay(TimeSpan.FromMinutes(5), stoppingToken);
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                using var scope = scopeFactory.CreateScope();
                var agg = scope.ServiceProvider.GetRequiredService<MetricsAggregator>();
                var db  = scope.ServiceProvider.GetRequiredService<ReportDbContext>();
                var data = agg.GetDashboard();
                db.Snapshots.Add(new ReportService.Domain.ReportSnapshot
                {
                    ReportType  = "DASHBOARD",
                    PeriodStart = DateOnly.FromDateTime(DateTime.UtcNow.AddDays(-30)),
                    PeriodEnd   = DateOnly.FromDateTime(DateTime.UtcNow),
                    Data        = System.Text.Json.JsonSerializer.Serialize(data)
                });
                await db.SaveChangesAsync(stoppingToken);
                log.LogInformation("Автоснимок сохранён в {Time}", DateTime.UtcNow);
            }
            catch (Exception ex) when (!stoppingToken.IsCancellationRequested)
            {
                log.LogError(ex, "Ошибка автоснимка");
            }
            await Task.Delay(TimeSpan.FromMinutes(30), stoppingToken);
        }
    }
}