using InventoryService.Domain;
using InventoryService.Infrastructure;
using MassTransit;
using Microsoft.EntityFrameworkCore;
using Warehouse.Shared.Contracts;

namespace InventoryService.Consumers;

public class ProductCreatedConsumer(InventoryDbContext db, ILogger<ProductCreatedConsumer> log)
    : IConsumer<ProductCreatedEvent>
{
    public async Task Consume(ConsumeContext<ProductCreatedEvent> context)
    {
        var evt = context.Message;
        var warehouses = await db.Warehouses.Where(w => w.IsActive).ToListAsync(context.CancellationToken);
        foreach (var wh in warehouses)
        {
            var exists = await db.StockItems.AnyAsync(
                s => s.ProductId == evt.ProductId && s.WarehouseId == wh.Id,
                context.CancellationToken);
            if (!exists)
                db.StockItems.Add(new StockItem
                {
                    ProductId = evt.ProductId, WarehouseId = wh.Id,
                    ProductSku = evt.Sku, ProductName = evt.Name,
                    Quantity = 0, ReservedQty = 0, IsActive = true
                });
        }
        await db.SaveChangesAsync(context.CancellationToken);
        log.LogInformation("stock_items созданы для {Sku} на {N} складах", evt.Sku, warehouses.Count);
    }
}

public class ProductDeactivatedConsumer(InventoryDbContext db, ILogger<ProductDeactivatedConsumer> log)
    : IConsumer<ProductDeactivatedEvent>
{
    public async Task Consume(ConsumeContext<ProductDeactivatedEvent> context)
    {
        var items = await db.StockItems
            .Where(s => s.ProductId == context.Message.ProductId)
            .ToListAsync(context.CancellationToken);
        foreach (var s in items) s.IsActive = false;
        await db.SaveChangesAsync(context.CancellationToken);
        log.LogInformation("Помечено неактивными {N} stock_items для {Sku}",
            items.Count, context.Message.Sku);
    }
}

public class OrderConfirmedConsumer(
    IServiceScopeFactory scopeFactory,
    ILogger<OrderConfirmedConsumer> log)
    : IConsumer<OrderConfirmedEvent>
{
    public async Task Consume(ConsumeContext<OrderConfirmedEvent> context)
    {
        var evt = context.Message;
        log.LogInformation("=== OrderConfirmed [{Type}] {Num} склад={W} позиций={C} ===",
            evt.OrderType, evt.OrderNumber, evt.WarehouseId, evt.Items.Count);

        using var scope = scopeFactory.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<InventoryDbContext>();

        foreach (var item in evt.Items)
        {
            var stock = await db.StockItems.FirstOrDefaultAsync(
                s => s.ProductId == item.ProductId && s.WarehouseId == evt.WarehouseId,
                context.CancellationToken);

            if (stock is null)
            {
                log.LogWarning(
                    "StockItem не найден для Product={P} Warehouse={W}. Позиция пропущена (товар, возможно, удалён).",
                    item.ProductId, evt.WarehouseId);
                continue;
            }

            var before = stock.Quantity;

            if (evt.OrderType == "OUTGOING")
            {
                stock.Quantity -= item.Quantity;
                stock.ReservedQty = Math.Max(0, stock.ReservedQty - item.Quantity);
                db.StockMovements.Add(new StockMovement
                {
                    ProductId = item.ProductId, WarehouseId = evt.WarehouseId,
                    ProductSku = item.ProductSku, ProductName = item.ProductName,
                    MovementType = MovementType.ISSUE, Quantity = -item.Quantity,
                    ReferenceId = evt.OrderId, ReferenceType = "ORDER",
                    Note = $"Расход по заказу {evt.OrderNumber}"
                });
                log.LogInformation("OUTGOING «{S}»: {B} → {A}", item.ProductSku, before, stock.Quantity);
            }
            else if (evt.OrderType == "INCOMING")
            {
                stock.Quantity += item.Quantity;
                db.StockMovements.Add(new StockMovement
                {
                    ProductId = item.ProductId, WarehouseId = evt.WarehouseId,
                    ProductSku = item.ProductSku, ProductName = item.ProductName,
                    MovementType = MovementType.RECEIPT, Quantity = item.Quantity,
                    ReferenceId = evt.OrderId, ReferenceType = "ORDER",
                    Note = $"Приход по заказу {evt.OrderNumber}"
                });
                log.LogInformation("INCOMING «{S}»: {B} → {A}", item.ProductSku, before, stock.Quantity);
            }
            else
            {
                log.LogWarning("Неизвестный тип заказа: {T}", evt.OrderType);
                continue;
            }

            stock.UpdatedAt = DateTime.UtcNow;
        }

        var saved = await db.SaveChangesAsync(context.CancellationToken);
        log.LogInformation("=== SaveChanges: сохранено {N} записей для [{Type}] {Num} ===",
            saved, evt.OrderType, evt.OrderNumber);
    }
}

public class OrderCancelledConsumer(
    InventoryDbContext db,
    ILogger<OrderCancelledConsumer> log)
    : IConsumer<OrderCancelledEvent>
{
    public async Task Consume(ConsumeContext<OrderCancelledEvent> context)
    {
        var evt = context.Message;
        log.LogInformation("OrderCancelled: {Num}", evt.OrderNumber);
        foreach (var item in evt.Items)
        {
            var wasIssued = await db.StockMovements.AnyAsync(
                m => m.ReferenceId == evt.OrderId &&
                     m.MovementType == MovementType.ISSUE &&
                     m.ProductId == item.ProductId,
                context.CancellationToken);
            if (!wasIssued) continue;

            var stock = await db.StockItems.FirstOrDefaultAsync(
                s => s.ProductId == item.ProductId && s.WarehouseId == evt.WarehouseId,
                context.CancellationToken);
            if (stock is null) continue;

            stock.Quantity += item.Quantity;
            stock.UpdatedAt = DateTime.UtcNow;
            db.StockMovements.Add(new StockMovement
            {
                ProductId = item.ProductId, WarehouseId = evt.WarehouseId,
                MovementType = MovementType.RETURN, Quantity = item.Quantity,
                ReferenceId = evt.OrderId, ReferenceType = "ORDER_CANCEL",
                Note = $"Возврат по отменённому заказу {evt.OrderNumber}"
            });
            await db.SaveChangesAsync(context.CancellationToken);
            log.LogInformation("Возврат {Q} «{S}», новый остаток: {R}",
                item.Quantity, item.ProductSku, stock.Quantity);
        }
    }
}


public class ProductDeletedConsumer(InventoryDbContext db, ILogger<ProductDeletedConsumer> log)
    : IConsumer<ProductDeletedEvent>
{
    public async Task Consume(ConsumeContext<ProductDeletedEvent> context)
    {
        var productId = context.Message.ProductId;
        var ct = context.CancellationToken;

        var items = await db.StockItems
            .Where(s => s.ProductId == productId)
            .ToListAsync(ct);
        db.StockItems.RemoveRange(items);

        var alerts = await db.StockAlerts
            .Where(a => a.ProductId == productId)
            .ToListAsync(ct);
        db.StockAlerts.RemoveRange(alerts);

        await db.SaveChangesAsync(ct);

        log.LogInformation(
            "Product DELETED {Sku}: удалено {N} stock_items, {A} алертов",
            context.Message.Sku, items.Count, alerts.Count);
    }
}