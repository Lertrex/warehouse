using MassTransit;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using System.Net.Http.Json;
using Warehouse.Shared.Contracts;

// ─── Domain ───────────────────────────────────────────────────────────────────

namespace OrderService.Domain
{
    public enum OrderStatus { DRAFT, CONFIRMED, PROCESSING, SHIPPED, DELIVERED, CANCELLED }
    public enum OrderType   { INCOMING, OUTGOING, TRANSFER }

    public class Order
    {
        public Guid Id { get; set; } = Guid.NewGuid();
        public string OrderNumber { get; set; } = string.Empty;
        public string? UpdatedBy { get; set; }
        public OrderType OrderType { get; set; }
        public OrderStatus Status { get; set; } = OrderStatus.DRAFT;
        public string? SupplierName { get; set; }
        public string? CustomerName { get; set; }
        public Guid WarehouseId { get; set; }
        public decimal TotalAmount { get; set; }
        public string? Note { get; set; }
        public string? CreatedBy { get; set; }
        public DateTime? ConfirmedAt { get; set; }
        public DateTime? ShippedAt { get; set; }
        public DateTime? DeliveredAt { get; set; }
        public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
        public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
        public ICollection<OrderItem> Items { get; set; } = new List<OrderItem>();
    }

    public class OrderItem
    {
        public Guid Id { get; set; } = Guid.NewGuid();
        public Guid OrderId { get; set; }
        public Order Order { get; set; } = null!;
        public Guid ProductId { get; set; }
        public string? ProductSku { get; set; }
        public string? ProductName { get; set; }
        public int Quantity { get; set; }
        public decimal UnitPrice { get; set; }
        public decimal TotalPrice => Quantity * UnitPrice;
    }
}

// ─── Infrastructure ───────────────────────────────────────────────────────────

namespace OrderService.Infrastructure
{
    using OrderService.Domain;

    public class OrderDbContext(DbContextOptions<OrderDbContext> options) : DbContext(options)
    {
        public DbSet<Order> Orders => Set<Order>();
        public DbSet<OrderItem> OrderItems => Set<OrderItem>();

        protected override void OnModelCreating(ModelBuilder m)
        {
            m.HasDefaultSchema("orders");
            m.Entity<Order>(e =>
            {
                e.ToTable("orders");
                e.HasKey(x => x.Id);
                e.Property(x => x.Id).HasColumnName("id");
                e.Property(x => x.OrderNumber).HasColumnName("order_number").HasMaxLength(20);
                e.Property(x => x.OrderType).HasColumnName("order_type").HasConversion<string>();
                e.Property(x => x.Status).HasColumnName("status").HasConversion<string>();
                e.Property(x => x.SupplierName).HasColumnName("supplier_name").HasMaxLength(200);
                e.Property(x => x.CustomerName).HasColumnName("customer_name").HasMaxLength(200);
                e.Property(x => x.WarehouseId).HasColumnName("warehouse_id");
                e.Property(x => x.TotalAmount).HasColumnName("total_amount").HasPrecision(14, 2);
                e.Property(x => x.Note).HasColumnName("note");
                e.Property(x => x.CreatedBy).HasColumnName("created_by").HasMaxLength(100);
                e.Property(x => x.UpdatedBy).HasColumnName("updated_by").HasMaxLength(100);
                e.Property(x => x.ConfirmedAt).HasColumnName("confirmed_at");
                e.Property(x => x.ShippedAt).HasColumnName("shipped_at");
                e.Property(x => x.DeliveredAt).HasColumnName("delivered_at");
                e.Property(x => x.CreatedAt).HasColumnName("created_at");
                e.Property(x => x.UpdatedAt).HasColumnName("updated_at");
                e.HasMany(x => x.Items).WithOne(i => i.Order).HasForeignKey(i => i.OrderId);
            });

            m.Entity<OrderItem>(e =>
            {
                e.ToTable("order_items");
                e.HasKey(x => x.Id);
                e.Property(x => x.Id).HasColumnName("id");
                e.Property(x => x.OrderId).HasColumnName("order_id");
                e.Property(x => x.ProductId).HasColumnName("product_id");
                e.Property(x => x.ProductSku).HasColumnName("product_sku").HasMaxLength(50);
                e.Property(x => x.ProductName).HasColumnName("product_name").HasMaxLength(200);
                e.Property(x => x.Quantity).HasColumnName("quantity");
                e.Property(x => x.UnitPrice).HasColumnName("unit_price").HasPrecision(12, 2);
                e.Ignore(x => x.TotalPrice);
            });
        }
    }
}

// ─── DTOs ─────────────────────────────────────────────────────────────────────

namespace OrderService.Application
{
    public record CreateOrderRequest(
        string OrderType,
        string? SupplierName,
        string? CustomerName,
        Guid WarehouseId,
        string? Note,
        string? CreatedBy,
        List<CreateOrderItemRequest> Items);

    public record CreateOrderItemRequest(
        Guid? ProductId,
        string? ProductSku,
        string? ProductName,
        int Quantity,
        decimal UnitPrice);

    public record UpdateStatusRequest(string Status, string? Note);

    public record OrderDto(
        Guid Id, string OrderNumber,
        string OrderType, string Status,
        string? SupplierName, string? CustomerName,
        Guid WarehouseId, decimal TotalAmount,
        string? Note, string? CreatedBy, string? UpdatedBy,
        DateTime? ConfirmedAt, DateTime? ShippedAt, DateTime? DeliveredAt,
        DateTime CreatedAt, DateTime UpdatedAt,
        IReadOnlyList<OrderItemDto> Items);

    public record OrderItemDto(
        Guid Id, Guid ProductId,
        string? ProductSku, string? ProductName,
        int Quantity, decimal UnitPrice, decimal TotalPrice);
}

// ─── Controller ───────────────────────────────────────────────────────────────

namespace OrderService.Controllers
{
    using OrderService.Application;
    using OrderService.Domain;
    using OrderService.Infrastructure;

    [ApiController]
    [Route("api/[controller]")]
    [Produces("application/json")]
    public class OrdersController(
        OrderDbContext db,
        IPublishEndpoint publisher,
        IHttpClientFactory httpClientFactory,
        ILogger<OrdersController> logger) : ControllerBase
    {
        [HttpGet]
        public async Task<IActionResult> GetAll(
            [FromQuery] string? status,
            [FromQuery] string? orderType,
            [FromQuery] Guid? warehouseId,
            [FromQuery] int page = 1,
            [FromQuery] int pageSize = 20,
            CancellationToken ct = default)
        {
            var q = db.Orders.Include(o => o.Items).AsNoTracking();
            if (!string.IsNullOrEmpty(status) && Enum.TryParse<OrderStatus>(status, out var s))
                q = q.Where(o => o.Status == s);
            if (!string.IsNullOrEmpty(orderType) && Enum.TryParse<OrderType>(orderType, out var t))
                q = q.Where(o => o.OrderType == t);
            if (warehouseId.HasValue)
                q = q.Where(o => o.WarehouseId == warehouseId);

            var total = await q.CountAsync(ct);
            var items = await q
                .OrderByDescending(o => o.CreatedAt)
                .Skip((page - 1) * pageSize)
                .Take(pageSize)
                .Select(o => Map(o))
                .ToListAsync(ct);

            return Ok(new { Items = items, TotalCount = total, Page = page, PageSize = pageSize });
        }

        [HttpGet("{id:guid}")]
        public async Task<IActionResult> GetById(Guid id, CancellationToken ct)
        {
            var order = await db.Orders.Include(o => o.Items)
                .AsNoTracking()
                .FirstOrDefaultAsync(o => o.Id == id, ct);
            if (order is null) return NotFound();
            return Ok(Map(order));
        }

        [HttpPost]
        public async Task<IActionResult> Create([FromBody] CreateOrderRequest req, CancellationToken ct)
        {
            if (!Enum.TryParse<OrderType>(req.OrderType, true, out var type))
                return BadRequest(new { message = "Неверный тип заказа" });

            // Генерируем уникальный номер заказа
            var prefix = type switch {
                OrderType.INCOMING => "INC",
                OrderType.OUTGOING => "OUT",
                OrderType.TRANSFER => "TRF",
                _ => "ORD"
            };
            string orderNumber;
            int attempt = 0;
            do {
                orderNumber = $"{prefix}-{DateTime.UtcNow:yyMMdd}-{Guid.NewGuid().ToString("N")[..6].ToUpper()}";
                attempt++;
            } while (await db.Orders.AnyAsync(o => o.OrderNumber == orderNumber, ct) && attempt < 10);

            var order = new Order
            {
                OrderNumber = orderNumber,
                OrderType = type,
                SupplierName = req.SupplierName,
                CustomerName = req.CustomerName,
                WarehouseId = req.WarehouseId,
                Note = req.Note,
                CreatedBy = req.CreatedBy,
                Items = req.Items.Select(i => new OrderItem
                {
                    ProductId = i.ProductId ?? Guid.NewGuid(),
                    ProductSku = i.ProductSku,
                    ProductName = i.ProductName,
                    Quantity = i.Quantity,
                    UnitPrice = i.UnitPrice
                }).ToList()
            };
            order.TotalAmount = order.Items.Sum(i => i.TotalPrice);

            db.Orders.Add(order);
            await db.SaveChangesAsync(ct);
            logger.LogInformation("Создан заказ {OrderNumber}", order.OrderNumber);
            return CreatedAtAction(nameof(GetById), new { id = order.Id }, Map(order));
        }

        [HttpPost("{id:guid}/confirm")]
        public async Task<IActionResult> Confirm(Guid id, [FromQuery] string? updatedBy, CancellationToken ct)
        {
            var order = await db.Orders.Include(o => o.Items)
                .FirstOrDefaultAsync(o => o.Id == id, ct);
            if (order is null) return NotFound();
            if (order.Status != OrderStatus.DRAFT)
                return Conflict(new { message = $"Нельзя подтвердить заказ в статусе {order.Status}" });

            // Прямой HTTP-вызов в InventoryService — надёжнее RabbitMQ consumer
            var invClient = httpClientFactory.CreateClient("inventory");
            var invPayload = new
            {
                OrderId = order.Id,
                OrderNumber = order.OrderNumber,
                OrderType = order.OrderType.ToString(),
                WarehouseId = order.WarehouseId,
                Items = order.Items.Select(i => new
                {
                    ProductId = i.ProductId,
                    ProductSku = i.ProductSku ?? "",
                    Quantity = i.Quantity
                }).ToList()
            };
            var invResp = await invClient.PostAsJsonAsync("/api/stock/order-confirm", invPayload, ct);
            if (!invResp.IsSuccessStatusCode)
            {
                var err = await invResp.Content.ReadAsStringAsync(ct);
                logger.LogError("InventoryService вернул ошибку: {E}", err);
                return StatusCode((int)invResp.StatusCode, System.Text.Json.JsonSerializer.Deserialize<object>(err));
            }

            order.Status = OrderStatus.CONFIRMED;
            order.ConfirmedAt = DateTime.UtcNow;
            order.UpdatedAt = DateTime.UtcNow;
            order.UpdatedBy = updatedBy;
            await db.SaveChangesAsync(ct);

            // RabbitMQ для уведомлений — некритично если упадёт
            try {
                await publisher.Publish(new OrderConfirmedEvent(
                    order.Id, order.OrderNumber, order.OrderType.ToString(), order.WarehouseId,
                    order.Items.Select(i => new Warehouse.Shared.Contracts.OrderItemDto(
                        i.ProductId, i.ProductSku ?? "", i.ProductName ?? "",
                        i.Quantity, i.UnitPrice)).ToList(),
                    DateTime.UtcNow), ct);
            } catch (Exception ex) { logger.LogWarning(ex, "RabbitMQ publish failed (некритично)"); }

            logger.LogInformation("Заказ {OrderNumber} подтверждён", order.OrderNumber);
            return Ok(Map(order));
        }

        [HttpPost("{id:guid}/cancel")]
        public async Task<IActionResult> Cancel(
            Guid id, [FromQuery] string? updatedBy, CancellationToken ct)
        {
            var order = await db.Orders.Include(o => o.Items)
                .FirstOrDefaultAsync(o => o.Id == id, ct);
            if (order is null) return NotFound();
            if (order.Status is OrderStatus.DELIVERED or OrderStatus.CANCELLED)
                return Conflict(new { message = "Нельзя отменить заказ в данном статусе" });

            order.Status = OrderStatus.CANCELLED;
            order.UpdatedAt = DateTime.UtcNow;
            order.UpdatedBy = updatedBy;
            await db.SaveChangesAsync(ct);

            await publisher.Publish(new OrderCancelledEvent(
                order.Id, order.OrderNumber,
                order.WarehouseId,
                order.Items.Select(i => new Warehouse.Shared.Contracts.OrderItemDto(
                    i.ProductId, i.ProductSku ?? "", i.ProductName ?? "",
                    i.Quantity, i.UnitPrice)).ToList(),
                DateTime.UtcNow), ct);

            return Ok(Map(order));
        }

        [HttpPost("{id:guid}/deliver")]
        public async Task<IActionResult> Deliver(Guid id, [FromQuery] string? updatedBy, CancellationToken ct)
        {
            var order = await db.Orders.Include(o => o.Items)
                .FirstOrDefaultAsync(o => o.Id == id, ct);
            if (order is null) return NotFound();
            if (order.Status is not (OrderStatus.CONFIRMED or OrderStatus.PROCESSING or OrderStatus.SHIPPED))
                return Conflict(new { message = "Заказ не готов к закрытию" });

            order.Status = OrderStatus.DELIVERED;
            order.DeliveredAt = DateTime.UtcNow;
            order.UpdatedAt = DateTime.UtcNow;
            order.UpdatedBy = updatedBy;
            await db.SaveChangesAsync(ct);

            await publisher.Publish(new OrderDeliveredEvent(
                order.Id, order.OrderNumber, order.TotalAmount, DateTime.UtcNow), ct);

            return Ok(Map(order));
        }

        private static OrderDto Map(Order o) => new(
            o.Id, o.OrderNumber,
            o.OrderType.ToString(), o.Status.ToString(),
            o.SupplierName, o.CustomerName,
            o.WarehouseId, o.TotalAmount,
            o.Note, o.CreatedBy, o.UpdatedBy,
            o.ConfirmedAt, o.ShippedAt, o.DeliveredAt,
            o.CreatedAt, o.UpdatedAt,
            o.Items.Select(i => new OrderItemDto(
                i.Id, i.ProductId, i.ProductSku, i.ProductName,
                i.Quantity, i.UnitPrice, i.TotalPrice)).ToList());
    }
}
