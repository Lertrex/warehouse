using MassTransit;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Distributed;
using System.Text.Json;
using Warehouse.Shared.Contracts;

// Domain

namespace ReportService.Domain
{
    public class ReportSnapshot
    {
        public Guid Id { get; set; } = Guid.NewGuid();
        public string ReportType { get; set; } = string.Empty;
        public DateOnly PeriodStart { get; set; }
        public DateOnly PeriodEnd { get; set; }
        public string Data { get; set; } = "{}";
        public DateTime GeneratedAt { get; set; } = DateTime.UtcNow;
    }
}

// Infrastructure

namespace ReportService.Infrastructure
{
    using ReportService.Domain;

    public class ReportDbContext(DbContextOptions<ReportDbContext> options) : DbContext(options)
    {
        public DbSet<ReportSnapshot> Snapshots => Set<ReportSnapshot>();

        protected override void OnModelCreating(ModelBuilder m)
        {
            m.HasDefaultSchema("reports");
            m.Entity<ReportSnapshot>(e =>
            {
                e.ToTable("report_snapshots");
                e.HasKey(x => x.Id);
                e.Property(x => x.Id).HasColumnName("id");
                e.Property(x => x.ReportType).HasColumnName("report_type").HasMaxLength(50);
                e.Property(x => x.PeriodStart).HasColumnName("period_start");
                e.Property(x => x.PeriodEnd).HasColumnName("period_end");
                e.Property(x => x.Data).HasColumnName("data").HasColumnType("jsonb");
                e.Property(x => x.GeneratedAt).HasColumnName("generated_at");
            });
        }
    }
}

// Application

namespace ReportService.Application
{
    public class MetricsAggregator
    {
        private readonly object _lock = new();
        private int _totalOrders;
        private int _deliveredOrders;
        private int _cancelledOrders;
        private decimal _totalRevenue;
        private readonly Dictionary<Guid, int> _productMovements = new();
        private readonly List<StockAlertRecord> _alerts = new();

        public void RecordOrderDelivered(OrderDeliveredEvent evt)
        {
            lock (_lock) { _totalOrders++; _deliveredOrders++; _totalRevenue += evt.TotalAmount; }
        }

        public void RecordOrderCancelled(OrderCancelledEvent evt)
        {
            lock (_lock) { _totalOrders++; _cancelledOrders++; }
        }

        public void RecordOrderConfirmed(OrderConfirmedEvent evt)
        {
            lock (_lock)
            {
                foreach (var item in evt.Items)
                {
                    _productMovements.TryGetValue(item.ProductId, out var curr);
                    _productMovements[item.ProductId] = curr + item.Quantity;
                }
            }
        }

        public void RecordStockLow(StockLowEvent evt)
        {
            lock (_lock)
            {
                _alerts.Add(new StockAlertRecord(
                    evt.ProductId, evt.WarehouseId,
                    evt.CurrentQuantity, evt.MinThreshold, evt.OccurredAt));
                if (_alerts.Count > 200) _alerts.RemoveAt(0);
            }
        }

        public DashboardMetrics GetDashboard()
        {
            lock (_lock)
            {
                var topProducts = _productMovements
                    .OrderByDescending(x => x.Value)
                    .Take(10)
                    .Select(x => new TopProductDto(x.Key, x.Value))
                    .ToList();

                return new DashboardMetrics(
                    _totalOrders, _deliveredOrders, _cancelledOrders,
                    _totalRevenue, topProducts,
                    _alerts.TakeLast(20).ToList());
            }
        }

        public List<StockAlertRecord> GetAlerts(int limit = 50)
        {
            lock (_lock) { return _alerts.TakeLast(limit).Reverse().ToList(); }
        }
    }

    public record DashboardMetrics(
        int TotalOrders, int DeliveredOrders, int CancelledOrders,
        decimal TotalRevenue,
        List<TopProductDto> TopProducts,
        List<StockAlertRecord> RecentAlerts);

    public record TopProductDto(Guid ProductId, int TotalQuantity);
    public record StockAlertRecord(
        Guid ProductId, Guid WarehouseId,
        int CurrentQuantity, int MinThreshold, DateTime OccurredAt);
}

// Consumers

namespace ReportService.Consumers
{
    using ReportService.Application;

    public class OrderDeliveredConsumer(MetricsAggregator agg)
        : IConsumer<OrderDeliveredEvent>
    {
        public Task Consume(ConsumeContext<OrderDeliveredEvent> ctx)
        {
            agg.RecordOrderDelivered(ctx.Message);
            return Task.CompletedTask;
        }
    }

    public class OrderCancelledConsumer(MetricsAggregator agg)
        : IConsumer<OrderCancelledEvent>
    {
        public Task Consume(ConsumeContext<OrderCancelledEvent> ctx)
        {
            agg.RecordOrderCancelled(ctx.Message);
            return Task.CompletedTask;
        }
    }

    public class OrderConfirmedConsumer(MetricsAggregator agg)
        : IConsumer<OrderConfirmedEvent>
    {
        public Task Consume(ConsumeContext<OrderConfirmedEvent> ctx)
        {
            agg.RecordOrderConfirmed(ctx.Message);
            return Task.CompletedTask;
        }
    }

    public class StockLowConsumer(MetricsAggregator agg, ILogger<StockLowConsumer> log)
        : IConsumer<StockLowEvent>
    {
        public Task Consume(ConsumeContext<StockLowEvent> ctx)
        {
            log.LogWarning("Низкий остаток: Product={P} Qty={Q} Min={M}",
                ctx.Message.ProductId, ctx.Message.CurrentQuantity, ctx.Message.MinThreshold);
            agg.RecordStockLow(ctx.Message);
            return Task.CompletedTask;
        }
    }
}

// Controller

namespace ReportService.Controllers
{
    using ReportService.Application;
    using ReportService.Infrastructure;

    [ApiController]
    [Route("api/[controller]")]
    [Produces("application/json")]
    public class ReportsController(
        MetricsAggregator agg,
        ReportDbContext db,
        IDistributedCache cache) : ControllerBase
    {
        [HttpGet("dashboard")]
        public IActionResult GetDashboard() => Ok(agg.GetDashboard());

        [HttpGet("alerts")]
        public IActionResult GetAlerts([FromQuery] int limit = 50)
            => Ok(agg.GetAlerts(Math.Min(limit, 200)));

        [HttpPost("snapshots")]
        public async Task<IActionResult> SaveSnapshot(CancellationToken ct)
        {
            var data = agg.GetDashboard();
            var snapshot = new ReportService.Domain.ReportSnapshot
            {
                ReportType = "DASHBOARD",
                PeriodStart = DateOnly.FromDateTime(DateTime.UtcNow.AddDays(-30)),
                PeriodEnd = DateOnly.FromDateTime(DateTime.UtcNow),
                Data = JsonSerializer.Serialize(data)
            };
            db.Snapshots.Add(snapshot);
            await db.SaveChangesAsync(ct);
            return Ok(new { snapshot.Id, snapshot.GeneratedAt });
        }

        [HttpGet("snapshots")]
        public async Task<IActionResult> GetSnapshots(
            [FromQuery] string? type = "DASHBOARD",
            [FromQuery] int limit = 20,
            CancellationToken ct = default)
        {
            var snaps = await db.Snapshots
                .Where(s => type == null || s.ReportType == type)
                .OrderByDescending(s => s.GeneratedAt)
                .Take(limit)
                .AsNoTracking()
                .ToListAsync(ct);

            return Ok(snaps.Select(s => new
            {
                s.Id, s.ReportType, s.PeriodStart, s.PeriodEnd, s.GeneratedAt,
                Data = JsonDocument.Parse(s.Data)
            }));
        }

        [HttpGet("snapshots/{id:guid}")]
        public async Task<IActionResult> GetSnapshot(Guid id, CancellationToken ct)
        {
            var cacheKey = $"snapshot:{id}";
            var cached = await cache.GetStringAsync(cacheKey, ct);
            if (cached is not null)
                return Content(cached, "application/json");

            var snap = await db.Snapshots.FindAsync(new object[] { id }, ct);
            if (snap is null) return NotFound();

            var json = JsonSerializer.Serialize(new
            {
                snap.Id, snap.ReportType,
                snap.PeriodStart, snap.PeriodEnd, snap.GeneratedAt,
                Data = JsonDocument.Parse(snap.Data)
            });
            await cache.SetStringAsync(cacheKey, json,
                new DistributedCacheEntryOptions
                {
                    AbsoluteExpirationRelativeToNow = TimeSpan.FromHours(1)
                }, ct);
            return Content(json, "application/json");
        }
    }
}
