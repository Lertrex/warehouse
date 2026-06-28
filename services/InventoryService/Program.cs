using InventoryService.Consumers;
using InventoryService.Infrastructure;
using InventoryService.Domain;
using MassTransit;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using Serilog;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;

Log.Logger = new LoggerConfiguration().WriteTo.Console().CreateLogger();
var builder = WebApplication.CreateBuilder(args);
builder.Host.UseSerilog();

builder.Services.AddDbContext<InventoryDbContext>(opt =>
    opt.UseNpgsql(builder.Configuration.GetConnectionString("Postgres")));

builder.Services.AddStackExchangeRedisCache(opt =>
{
    opt.Configuration = builder.Configuration.GetConnectionString("Redis");
    opt.InstanceName = "inventory:";
});

builder.Services.AddMassTransit(cfg =>
{
    cfg.AddConsumer<ProductCreatedConsumer>();
    cfg.AddConsumer<ProductDeactivatedConsumer>();
    cfg.AddConsumer<ProductDeletedConsumer>();
    cfg.AddConsumer<OrderConfirmedConsumer>();
    cfg.AddConsumer<OrderCancelledConsumer>();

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

builder.Services.AddHttpClient("products", c =>
{
    var url = builder.Configuration["ProductServiceUrl"] ?? "http://product-service:8081";
    c.BaseAddress = new Uri(url);
    c.Timeout = TimeSpan.FromSeconds(10);
});

builder.Services.AddHttpClient("auth", c =>
{
    var url = builder.Configuration["AuthServiceUrl"] ?? "http://auth-service:8086";
    c.BaseAddress = new Uri(url);
    c.Timeout = TimeSpan.FromSeconds(5);
});

var jwtSecret = builder.Configuration["Jwt:Secret"] ?? "WarehouseMS_SuperSecret_Key_32chars!";
builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(opt =>
    {
        opt.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuerSigningKey = true,
            IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtSecret)),
            ValidateIssuer   = true,  ValidIssuer   = "WarehouseMS",
            ValidateAudience = true,  ValidAudience = "WarehouseMS",
            ValidateLifetime = true,
            ClockSkew        = TimeSpan.Zero
        };
        opt.Events = new JwtBearerEvents
        {
            OnChallenge = ctx => { ctx.HandleResponse(); return Task.CompletedTask; }
        };
    });
builder.Services.AddAuthorization();

builder.Services.AddHostedService<StockAlertScanner>();

builder.Services.AddControllers();
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen(c =>
    c.SwaggerDoc("v1", new() { Title = "Inventory Service API", Version = "v1" }));
builder.Services.AddCors(o => o.AddDefaultPolicy(
    p => p.AllowAnyOrigin().AllowAnyMethod().AllowAnyHeader()));
builder.Services.AddHealthChecks();

var app = builder.Build();

using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<InventoryDbContext>();
    await db.Database.EnsureCreatedAsync();

    var conn = db.Database.GetDbConnection();
    await conn.OpenAsync();
    using var cmd = conn.CreateCommand();
    cmd.CommandText = """
        ALTER TABLE inventory.stock_movements
            ADD COLUMN IF NOT EXISTS product_sku  VARCHAR(50),
            ADD COLUMN IF NOT EXISTS product_name VARCHAR(200);
        ALTER TABLE inventory.stock_alerts
            ADD COLUMN IF NOT EXISTS product_sku  VARCHAR(50),
            ADD COLUMN IF NOT EXISTS product_name VARCHAR(200);
        ALTER TABLE inventory.stock_items
            ADD COLUMN IF NOT EXISTS product_sku  VARCHAR(50),
            ADD COLUMN IF NOT EXISTS product_name VARCHAR(200);
    """;
    await cmd.ExecuteNonQueryAsync();
    await conn.CloseAsync();
}

app.UseSerilogRequestLogging();
app.UseCors();
app.UseAuthentication();
app.UseAuthorization();
app.UseSwagger();
app.UseSwaggerUI(c => c.SwaggerEndpoint("/swagger/v1/swagger.json", "Inventory Service v1"));
app.MapControllers();
app.MapHealthChecks("/health");

Log.Information("Inventory Service запущен на порту 8082");

try
{
    using var scope2 = app.Services.CreateScope();
    var fillDb  = scope2.ServiceProvider.GetRequiredService<InventoryDbContext>();
    var fillHttp = scope2.ServiceProvider.GetRequiredService<IHttpClientFactory>()
                         .CreateClient("products");
    var fillLog = scope2.ServiceProvider.GetRequiredService<ILogger<Program>>();

    var itemsToFill = await fillDb.StockItems
        .Where(s => s.ProductSku == null)
        .Select(s => s.ProductId).Distinct().ToListAsync();

    if (itemsToFill.Any())
    {
        fillLog.LogInformation("Бэкфилл: найдено {N} stock_items без product_sku", itemsToFill.Count);
        var resp = await fillHttp.GetAsync("/api/products?pageSize=9999&activeOnly=false");
        if (resp.IsSuccessStatusCode)
        {
            var body = await resp.Content.ReadFromJsonAsync<JsonElement>();
            var products = body.GetProperty("items").EnumerateArray()
                .Select(p => new {
                    Id   = p.GetProperty("id").GetString()!,
                    Sku  = p.GetProperty("sku").GetString(),
                    Name = p.GetProperty("name").GetString()
                }).ToDictionary(p => Guid.TryParse(p.Id, out var g) ? g : Guid.Empty);

            var rows = await fillDb.StockItems.Where(s => s.ProductSku == null).ToListAsync();
            int updated = 0;
            foreach (var row in rows)
            {
                if (products.TryGetValue(row.ProductId, out var prod))
                {
                    row.ProductSku  = prod.Sku;
                    row.ProductName = prod.Name;
                    updated++;
                }
            }
            if (updated > 0) await fillDb.SaveChangesAsync();
            fillLog.LogInformation("Бэкфилл завершён: обновлено {N} записей", updated);
        }
    }
}
catch (Exception ex)
{
    app.Logger.LogWarning(ex, "Бэкфилл product_name не выполнен");
}

app.Run();

public class StockAlertScanner(IServiceScopeFactory scopeFactory, ILogger<StockAlertScanner> log)
    : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await Task.Delay(TimeSpan.FromSeconds(30), stoppingToken);

        while (!stoppingToken.IsCancellationRequested)
        {
            try { await ScanAsync(stoppingToken); }
            catch (Exception ex) when (!stoppingToken.IsCancellationRequested)
            { log.LogError(ex, "Ошибка сканирования алертов"); }

            await Task.Delay(TimeSpan.FromMinutes(2), stoppingToken);
        }
    }

    private async Task ScanAsync(CancellationToken ct)
    {
        using var scope = scopeFactory.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<InventoryDbContext>();

        var lowItems = await db.StockItems
            .Where(s => s.IsActive && s.Quantity <= s.MinThreshold)
            .ToListAsync(ct);

        var okPairs = await db.StockItems
            .Where(s => s.IsActive && s.Quantity > s.MinThreshold)
            .Select(s => new { s.ProductId, s.WarehouseId })
            .ToListAsync(ct);

        int created = 0, removed = 0;

        foreach (var item in lowItems)
        {
            var existing = await db.StockAlerts.FirstOrDefaultAsync(
                a => a.ProductId == item.ProductId && a.WarehouseId == item.WarehouseId, ct);

            if (existing is null)
            {
                db.StockAlerts.Add(new StockAlert
                {
                    ProductId = item.ProductId, ProductSku = item.ProductSku,
                    ProductName = item.ProductName, WarehouseId = item.WarehouseId,
                    Quantity = item.Quantity, MinThreshold = item.MinThreshold
                });
                created++;
                log.LogWarning("Новый алерт: Product={P} Warehouse={W} Qty={Q}/{Min}",
                    item.ProductId, item.WarehouseId, item.Quantity, item.MinThreshold);
            }
            else
            {
                existing.Quantity = item.Quantity;
                existing.MinThreshold = item.MinThreshold;
                existing.OccurredAt = DateTime.UtcNow;
            }
        }

        foreach (var ok in okPairs)
        {
            var stale = await db.StockAlerts.FirstOrDefaultAsync(
                a => a.ProductId == ok.ProductId && a.WarehouseId == ok.WarehouseId, ct);
            if (stale is not null)
            {
                db.StockAlerts.Remove(stale);
                removed++;
                log.LogInformation("Алерт снят: Product={P} Warehouse={W}", ok.ProductId, ok.WarehouseId);
            }
        }

        if (created > 0 || removed > 0)
            await db.SaveChangesAsync(ct);

        log.LogInformation("Сканирование: создано={C} снято={R}", created, removed);
    }
}
