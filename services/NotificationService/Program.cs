using MassTransit;
using NotificationService.Consumers;
using NotificationService.Hubs;
using Serilog;

Log.Logger = new LoggerConfiguration().WriteTo.Console().CreateLogger();
var builder = WebApplication.CreateBuilder(args);
builder.Host.UseSerilog();

builder.Services.AddSignalR();

builder.Services.AddMassTransit(cfg =>
{
    cfg.AddConsumer<StockLowNotificationConsumer>();
    cfg.AddConsumer<StockUpdatedConsumer>();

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

builder.Services.AddCors(o => o.AddDefaultPolicy(p =>
    p.AllowAnyOrigin().AllowAnyMethod().AllowAnyHeader()));
builder.Services.AddHealthChecks();

var app = builder.Build();

app.UseSerilogRequestLogging();
app.UseCors();
app.MapHub<NotificationHub>("/hubs/notifications");
app.MapHealthChecks("/health");

Log.Information("Notification Service запущен на порту 8085");
app.Run();
