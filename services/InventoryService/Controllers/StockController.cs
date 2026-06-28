using InventoryService.Domain;
using WarehouseEntity = InventoryService.Domain.Warehouse;
using InventoryService.Infrastructure;
using MassTransit;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using System.Net.Http.Json;
using Warehouse.Shared.Contracts;

namespace InventoryService.Controllers;

public record StockItemDto(
    Guid Id, Guid ProductId, string? ProductSku, string? ProductName,
    Guid WarehouseId, string WarehouseName,
    int Quantity, int ReservedQty, int AvailableQty,
    int MinThreshold, int MaxThreshold,
    bool IsLow, string? LocationCode, DateTime UpdatedAt);

public record StockMovementDto(
    Guid Id, Guid ProductId, string? ProductSku, string? ProductName,
    Guid WarehouseId,
    string WarehouseName, string MovementType, int Quantity,
    Guid? ReferenceId, string? ReferenceType,
    string? Note, string? CreatedBy, DateTime CreatedAt);

public record AdjustStockRequest(
    Guid WarehouseId, int Quantity, string? Note, string? CreatedBy,
    string? ProductSku, string? ProductName);

public record TransferStockRequest(
    Guid FromWarehouseId, Guid ToWarehouseId,
    int Quantity, string? Note, string? CreatedBy);

public record SetThresholdsRequest(int MinThreshold, int MaxThreshold);

// Stock Controller

[ApiController]
[Route("api/[controller]")]
[Produces("application/json")]
public class StockController(
    InventoryDbContext db,
    IPublishEndpoint publisher,
    ILogger<StockController> logger) : ControllerBase
{
    // GET /api/stock?warehouseId=...&productId=...&lowOnly=true
    [HttpGet]
    public async Task<IActionResult> GetAll(
        [FromQuery] Guid? warehouseId,
        [FromQuery] Guid? productId,
        [FromQuery] bool lowOnly = false,
        CancellationToken ct = default)
    {
        var q = db.StockItems.Include(s => s.Warehouse).AsNoTracking();
        if (warehouseId.HasValue) q = q.Where(s => s.WarehouseId == warehouseId);
        if (productId.HasValue) q = q.Where(s => s.ProductId == productId);
        if (lowOnly) q = q.Where(s => s.Quantity <= s.MinThreshold);

        var items = await q.OrderBy(s => s.Quantity).Select(s => Map(s)).ToListAsync(ct);
        return Ok(items);
    }

    // GET /api/stock/{productId}/summary — сводка по всем складам
    [HttpGet("{productId:guid}/summary")]
    public async Task<IActionResult> GetProductSummary(Guid productId, CancellationToken ct)
    {
        var items = await db.StockItems
            .Include(s => s.Warehouse)
            .Where(s => s.ProductId == productId)
            .AsNoTracking()
            .ToListAsync(ct);

        if (!items.Any()) return NotFound();

        return Ok(new
        {
            ProductId = productId,
            TotalQuantity = items.Sum(s => s.Quantity),
            TotalReserved = items.Sum(s => s.ReservedQty),
            TotalAvailable = items.Sum(s => s.AvailableQty),
            HasLowStock = items.Any(s => s.IsLow),
            ByWarehouse = items.Select(Map)
        });
    }

    // POST /api/stock/{productId}/adjust — ручная корректировка остатка
    [HttpPost("{productId:guid}/adjust")]
    public async Task<IActionResult> AdjustStock(
        Guid productId,
        [FromBody] AdjustStockRequest req,
        CancellationToken ct)
    {
        var stock = await db.StockItems.FirstOrDefaultAsync(
            s => s.ProductId == productId && s.WarehouseId == req.WarehouseId, ct);

        if (stock is null) return NotFound(new { message = "Остаток не найден" });
        if (stock.Quantity + req.Quantity < 0)
            return BadRequest(new { message = "Остаток не может быть отрицательным" });

        var oldQty = stock.Quantity;
        stock.Quantity += req.Quantity;
        stock.UpdatedAt = DateTime.UtcNow;

        db.StockMovements.Add(new StockMovement
        {
            ProductId = productId,
            WarehouseId = req.WarehouseId,
            ProductSku  = req.ProductSku  ?? stock.ProductSku,
            ProductName = req.ProductName ?? stock.ProductName,
            MovementType = MovementType.ADJUSTMENT,
            Quantity = req.Quantity,
            Note = req.Note ?? $"Корректировка",
            CreatedBy = req.CreatedBy
        });

        await db.SaveChangesAsync(ct);

        await publisher.Publish(new StockUpdatedEvent(
            productId, req.WarehouseId, oldQty, stock.Quantity,
            "ADJUSTMENT", null, DateTime.UtcNow), ct);

        if (stock.IsLow)
            await publisher.Publish(new StockLowEvent(
                productId, req.WarehouseId,
                stock.Quantity, stock.MinThreshold, DateTime.UtcNow), ct);

        logger.LogInformation("Корректировка остатка: Product={P} Warehouse={W} Delta={D}",
            productId, req.WarehouseId, req.Quantity);

        return Ok(Map(stock));
    }

    // POST /api/stock/{productId}/transfer — перемещение между складами
    [HttpPost("{productId:guid}/transfer")]
    public async Task<IActionResult> Transfer(
        Guid productId,
        [FromBody] TransferStockRequest req,
        CancellationToken ct)
    {
        if (req.FromWarehouseId == req.ToWarehouseId)
            return BadRequest(new { message = "Нельзя переместить товар в тот же склад" });
        
        if (req.Quantity <= 0)
            return BadRequest(new { message = "Количество должно быть больше нуля" });

        await using var tx = await db.Database.BeginTransactionAsync(ct);
        
        try
        {
            var from = await db.StockItems
                .AsNoTracking()
                .FirstOrDefaultAsync(
                    s => s.ProductId == productId && s.WarehouseId == req.FromWarehouseId, 
                    ct);
                    
            var to = await db.StockItems
                .AsNoTracking()
                .FirstOrDefaultAsync(
                    s => s.ProductId == productId && s.WarehouseId == req.ToWarehouseId, 
                    ct);

            if (from is null || to is null)
                return NotFound(new { message = "Остаток не найден на одном из складов" });
                
            var availableFrom = from.Quantity - from.ReservedQty;
            if (availableFrom < req.Quantity)
                return BadRequest(new { message = $"Недостаточно свободного остатка. Доступно: {availableFrom}" });

            var fromTracked = await db.StockItems.FindAsync(new object[] { from.Id }, ct);
            var toTracked = await db.StockItems.FindAsync(new object[] { to.Id }, ct);
            
            if (fromTracked is null || toTracked is null)
                return NotFound(new { message = "Ошибка загрузки записей для обновления" });

            fromTracked.Quantity -= req.Quantity;
            fromTracked.UpdatedAt = DateTime.UtcNow;
            
            toTracked.Quantity += req.Quantity;
            toTracked.UpdatedAt = DateTime.UtcNow;

            var fromWh = await db.Warehouses.FindAsync(new object[] { req.FromWarehouseId }, ct);
            var toWh   = await db.Warehouses.FindAsync(new object[] { req.ToWarehouseId },   ct);
            var fromName = fromWh?.Name ?? req.FromWarehouseId.ToString();
            var toName   = toWh?.Name   ?? req.ToWarehouseId.ToString();

            var movId = Guid.NewGuid();
            var movSku  = fromTracked.ProductSku  ?? toTracked.ProductSku;
            var movName = fromTracked.ProductName ?? toTracked.ProductName;
            db.StockMovements.Add(new StockMovement
            {
                Id = movId,
                ProductId = productId,
                ProductSku  = movSku,
                ProductName = movName,
                WarehouseId = req.FromWarehouseId,
                MovementType = MovementType.TRANSFER,
                Quantity = -req.Quantity,
                Note = req.Note != null ? $"{req.Note} (на склад «{toName}»)" : $"Перемещение на склад «{toName}»",
                CreatedBy = req.CreatedBy
            });

            db.StockMovements.Add(new StockMovement
            {
                ProductId = productId,
                ProductSku  = movSku,
                ProductName = movName,
                WarehouseId = req.ToWarehouseId,
                MovementType = MovementType.TRANSFER,
                Quantity = req.Quantity,
                ReferenceId = movId,
                Note = req.Note != null ? $"{req.Note} (со склада «{fromName}»)" : $"Перемещение со склада «{fromName}»",
                CreatedBy = req.CreatedBy
            });

            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);

            var fromResult = await db.StockItems
                .Include(s => s.Warehouse)
                .FirstOrDefaultAsync(s => s.Id == fromTracked.Id, ct);
            var toResult = await db.StockItems
                .Include(s => s.Warehouse)
                .FirstOrDefaultAsync(s => s.Id == toTracked.Id, ct);

            return Ok(new 
            { 
                From = fromResult is not null ? Map(fromResult) : null, 
                To = toResult is not null ? Map(toResult) : null 
            });
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "Ошибка при перемещении товара {ProductId}", productId);
            await tx.RollbackAsync(ct);
            return StatusCode(500, new { message = "Внутренняя ошибка сервера" });
        }
    }

    // PUT /api/stock/{productId}/thresholds — настройка порогов
    [HttpPut("{productId:guid}/thresholds")]
    public async Task<IActionResult> SetThresholds(
        Guid productId, [FromQuery] Guid warehouseId,
        [FromBody] SetThresholdsRequest req, CancellationToken ct)
    {
        var stock = await db.StockItems.FirstOrDefaultAsync(
            s => s.ProductId == productId && s.WarehouseId == warehouseId, ct);
        if (stock is null) return NotFound();
        if (req.MinThreshold >= req.MaxThreshold)
            return BadRequest(new { message = "Минимальный порог должен быть меньше максимального" });

        stock.MinThreshold = req.MinThreshold;
        stock.MaxThreshold = req.MaxThreshold;
        stock.UpdatedAt = DateTime.UtcNow;
        await db.SaveChangesAsync(ct);
        return Ok(Map(stock));
    }

    // GET /api/stock/movements?productId=...&warehouseId=...&limit=50
    [HttpGet("movements")]
    public async Task<IActionResult> GetMovements(
        [FromQuery] Guid? productId,
        [FromQuery] Guid? warehouseId,
        [FromQuery] int limit = 50,
        CancellationToken ct = default)
    {
        var q = db.StockMovements.Include(m => m.Warehouse).AsNoTracking();
        if (productId.HasValue) q = q.Where(m => m.ProductId == productId);
        if (warehouseId.HasValue) q = q.Where(m => m.WarehouseId == warehouseId);

        var items = await q
            .OrderByDescending(m => m.CreatedAt)
            .Take(Math.Min(limit, 500))
            .Select(m => new StockMovementDto(
                m.Id, m.ProductId, m.ProductSku, m.ProductName,
                m.WarehouseId,
                m.Warehouse != null ? m.Warehouse.Name : m.WarehouseId.ToString(),
                m.MovementType.ToString(), m.Quantity,
                m.ReferenceId, m.ReferenceType,
                m.Note, m.CreatedBy, m.CreatedAt))
            .ToListAsync(ct);

        return Ok(items);
    }


    // POST /api/stock/sync — создаёт отсутствующие stock_items для всех productId × warehouseId
    [HttpPost("sync")]
    public async Task<IActionResult> Sync(CancellationToken ct)
    {
        var activeProductIds = await db.StockItems
            .Where(s => s.IsActive)
            .Select(s => s.ProductId)
            .Distinct()
            .ToListAsync(ct);

        var warehouses = await db.Warehouses
            .Where(w => w.IsActive)
            .ToListAsync(ct);

        int created = 0;

        foreach (var productId in activeProductIds)
        {
            // Берём имя/sku из любой существующей записи этого товара,
            // чтобы новые stock_items не были «безымянными».
            var template = await db.StockItems
                .Where(s => s.ProductId == productId)
                .Select(s => new { s.ProductSku, s.ProductName })
                .FirstOrDefaultAsync(ct);

            foreach (var wh in warehouses)
            {
                var exists = await db.StockItems.AnyAsync(
                    s => s.ProductId == productId && s.WarehouseId == wh.Id, ct);

                if (!exists)
                {
                    db.StockItems.Add(new StockItem
                    {
                        ProductId   = productId,
                        WarehouseId = wh.Id,
                        ProductSku  = template?.ProductSku,
                        ProductName = template?.ProductName,
                        Quantity    = 0,
                        ReservedQty = 0,
                        IsActive    = true
                    });
                    created++;
                }
            }
        }

        if (created > 0) await db.SaveChangesAsync(ct);
        return Ok(new { synced = created });
    }


    // POST /api/stock/order-confirm — вызывается OrderService напрямую по HTTP

    [HttpPost("order-confirm")]
    public async Task<IActionResult> OrderConfirm(
        [FromBody] OrderConfirmRequest req, CancellationToken ct)
    {
        logger.LogInformation("OrderConfirm HTTP: [{Type}] {Num} Warehouse={W} Items={C}",
            req.OrderType, req.OrderNumber, req.WarehouseId, req.Items.Count);

        foreach (var item in req.Items)
        {
            var stock = await db.StockItems.FirstOrDefaultAsync(
                s => s.ProductId == item.ProductId && s.WarehouseId == req.WarehouseId, ct);

            if (stock is null)
            {
                logger.LogWarning(
                    "StockItem не найден для Product={P} Warehouse={W}. Позиция пропущена (товар, возможно, удалён).",
                    item.ProductId, req.WarehouseId);
                continue;
            }

            var before = stock.Quantity;

            if (req.OrderType == "OUTGOING")
            {
                if (stock.Quantity < item.Quantity)
                    return BadRequest(new { message = $"Недостаточно товара «{item.ProductSku}»: нужно {item.Quantity}, есть {stock.Quantity}" });
                stock.Quantity -= item.Quantity;
                stock.ReservedQty = Math.Max(0, stock.ReservedQty - item.Quantity);
                db.StockMovements.Add(new StockMovement
                {
                    ProductId = item.ProductId, WarehouseId = req.WarehouseId,
                    ProductSku = item.ProductSku,
                    MovementType = MovementType.ISSUE, Quantity = -item.Quantity,
                    ReferenceId = req.OrderId, ReferenceType = "ORDER",
                    Note = $"Расход по заказу {req.OrderNumber}"
                });
                logger.LogInformation("OUTGOING «{S}»: {B} -> {A}", item.ProductSku, before, stock.Quantity);
            }
            else if (req.OrderType == "INCOMING")
            {
                stock.Quantity += item.Quantity;
                db.StockMovements.Add(new StockMovement
                {
                    ProductId = item.ProductId, WarehouseId = req.WarehouseId,
                    ProductSku = item.ProductSku,
                    MovementType = MovementType.RECEIPT, Quantity = item.Quantity,
                    ReferenceId = req.OrderId, ReferenceType = "ORDER",
                    Note = $"Приход по заказу {req.OrderNumber}"
                });
                logger.LogInformation("INCOMING «{S}»: {B} -> {A}", item.ProductSku, before, stock.Quantity);
            }

            stock.UpdatedAt = DateTime.UtcNow;
        }

        var saved = await db.SaveChangesAsync(ct);
        logger.LogInformation("OrderConfirm сохранено {N} записей", saved);
        return Ok(new { saved });
    }

    public record OrderConfirmRequest(
        Guid OrderId, string OrderNumber, string OrderType, Guid WarehouseId,
        List<OrderConfirmItem> Items);
    public record OrderConfirmItem(Guid ProductId, string ProductSku, int Quantity);

    // GET /api/stock/warehouses
    [HttpGet("warehouses")]
    public async Task<IActionResult> GetWarehouses(CancellationToken ct)
    {
        var whs = await db.Warehouses
            .Where(w => w.IsActive)
            .AsNoTracking()
            .Select(w => new { w.Id, w.Name, w.Address })
            .ToListAsync(ct);
        return Ok(whs);
    }

    private static StockItemDto Map(StockItem s) => new(
        s.Id, s.ProductId, s.ProductSku, s.ProductName,
        s.WarehouseId,
        s.Warehouse?.Name ?? string.Empty,
        s.Quantity, s.ReservedQty, s.AvailableQty,
        s.MinThreshold, s.MaxThreshold,
        s.IsLow, s.LocationCode, s.UpdatedAt);
}

// Warehouse CRUD

[ApiController]
[Route("api/warehouses")]
public class WarehousesController(InventoryDbContext db) : ControllerBase
{
    public record CreateWarehouseRequest(string Name, string? Address);

    [HttpGet]
    public async Task<IActionResult> GetAll(CancellationToken ct)
    {
        var list = await db.Warehouses.AsNoTracking()
            .Select(w => new { w.Id, w.Name, w.Address, w.IsActive, w.CreatedAt })
            .OrderBy(w => w.Name).ToListAsync(ct);
        return Ok(list);
    }

    [HttpPost]
    public async Task<IActionResult> Create([FromBody] CreateWarehouseRequest req, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(req.Name))
            return BadRequest(new { message = "Название склада обязательно" });
        var w = new WarehouseEntity { Name = req.Name.Trim(), Address = req.Address?.Trim() };
        db.Warehouses.Add(w);
        await db.SaveChangesAsync(ct);
        return Ok(new { w.Id, w.Name, w.Address, w.IsActive, w.CreatedAt });
    }

    [HttpPut("{id:guid}")]
    public async Task<IActionResult> Update(Guid id, [FromBody] CreateWarehouseRequest req, CancellationToken ct)
    {
        var w = await db.Warehouses.FirstOrDefaultAsync(x => x.Id == id, ct);
        if (w is null) return NotFound();
        w.Name = req.Name.Trim();
        w.Address = req.Address?.Trim();
        await db.SaveChangesAsync(ct);
        return Ok(new { w.Id, w.Name, w.Address, w.IsActive, w.CreatedAt });
    }

    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Delete(Guid id, CancellationToken ct)
    {
        var w = await db.Warehouses.FirstOrDefaultAsync(x => x.Id == id, ct);
        if (w is null) return NotFound();
        var hasStock = await db.StockItems.AnyAsync(s => s.WarehouseId == id && s.Quantity > 0, ct);
        if (hasStock) return Conflict(new { message = "На складе есть остатки. Сначала обнулите их." });
        w.IsActive = false;
        await db.SaveChangesAsync(ct);
        return NoContent();
    }
}

// Stock Alerts CRUD

[ApiController]
[Route("api/stock/alerts")]
public class StockAlertsController(
    InventoryDbContext db,
    IHttpClientFactory httpClientFactory,
    ILogger<StockAlertsController> log) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> GetAll([FromQuery] bool includeIgnored = true, CancellationToken ct = default)
    {
        var q = db.StockAlerts.Include(a => a.Warehouse).AsNoTracking();
        if (!includeIgnored) q = q.Where(a => !a.Ignored);
        var list = await q.OrderByDescending(a => a.OccurredAt)
        .Select(a => new {
            a.Id, a.ProductId, a.ProductSku, a.ProductName,
            a.WarehouseId,
            WarehouseName = a.Warehouse != null ? a.Warehouse.Name : "",
            a.Quantity, a.MinThreshold, a.Ignored, a.OccurredAt
        }).ToListAsync(ct);
        return Ok(list);
    }

    [HttpPut("{id:guid}/ignore")]
    public async Task<IActionResult> Ignore(Guid id, [FromQuery] string? username, CancellationToken ct)
    {
        var alert = await db.StockAlerts.FindAsync(new object[] { id }, ct);
        if (alert is null) return NotFound();
        alert.Ignored = true;
        await db.SaveChangesAsync(ct);
        log.LogInformation("ALERT_IGNORED | User={U} | Product={P} | Warehouse={W} | Qty={Q}/{Min}",
            username ?? "unknown", alert.ProductId, alert.WarehouseId, alert.Quantity, alert.MinThreshold);
        await WriteAudit(username, "ALERT_IGNORE", "StockAlert", id.ToString(),
            $"Скрыто уведомление о критическом остатке: product={alert.ProductId} warehouse={alert.WarehouseId} qty={alert.Quantity}/{alert.MinThreshold}", ct);
        return Ok();
    }

    [HttpPut("{id:guid}/unignore")]
    public async Task<IActionResult> Unignore(Guid id, [FromQuery] string? username, CancellationToken ct)
    {
        var alert = await db.StockAlerts.FindAsync(new object[] { id }, ct);
        if (alert is null) return NotFound();
        alert.Ignored = false;
        await db.SaveChangesAsync(ct);
        log.LogInformation("ALERT_ENABLED | User={U} | Product={P} | Warehouse={W}",
            username ?? "unknown", alert.ProductId, alert.WarehouseId);
        await WriteAudit(username, "ALERT_ENABLE", "StockAlert", id.ToString(),
            $"Включено уведомление о критическом остатке: product={alert.ProductId} warehouse={alert.WarehouseId}", ct);
        return Ok();
    }

    private async Task WriteAudit(string? username, string action, string entityType,
        string entityId, string details, CancellationToken ct)
    {
        try
        {
            var authClient = httpClientFactory.CreateClient("auth");
            await authClient.PostAsJsonAsync("/api/audit/internal", new
            {
                Action = action,
                EntityType = entityType,
                EntityId = entityId,
                Details = details,
                Username = username ?? "unknown",
                UserRole = "Admin"
            }, ct);
        }
        catch (Exception ex)
        {
            log.LogWarning(ex, "Не удалось записать аудит в AuthService");
        }
    }
}
