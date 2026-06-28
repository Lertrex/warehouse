using MassTransit;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Distributed;
using ProductService.Application.Dtos;
using ProductService.Domain;
using ProductService.Infrastructure;
using System.Net.Http.Json;
using System.Text.Json;
using Warehouse.Shared.Contracts;

namespace ProductService.Controllers;

[ApiController]
[Route("api/[controller]")]
[Produces("application/json")]
public class ProductsController(
    ProductDbContext db,
    IDistributedCache cache,
    IPublishEndpoint publisher,
    IHttpClientFactory httpClientFactory,
    ILogger<ProductsController> logger) : ControllerBase
{
    private static readonly DistributedCacheEntryOptions _cacheOpts = new()
    {
        AbsoluteExpirationRelativeToNow = TimeSpan.FromMinutes(5)
    };

    private string Username =>
        User?.Identity?.IsAuthenticated == true
            ? (User.Identity.Name ?? "system")
            : Request.Headers["X-User-Name"].FirstOrDefault() ?? "system";

    private string UserRole =>
        User?.FindFirst(System.Security.Claims.ClaimTypes.Role)?.Value
        ?? Request.Headers["X-User-Role"].FirstOrDefault()
        ?? "System";

    private string GetClientIp()
    {
        var forwarded = Request.Headers["X-Forwarded-For"].FirstOrDefault();
        if (!string.IsNullOrEmpty(forwarded))
            return forwarded.Split(',')[0].Trim();
        var realIp = Request.Headers["X-Real-IP"].FirstOrDefault();
        if (!string.IsNullOrEmpty(realIp))
            return realIp.Trim();
        var addr = HttpContext.Connection.RemoteIpAddress;
        if (addr == null) return "unknown";
        if (addr.IsIPv4MappedToIPv6) addr = addr.MapToIPv4();
        return addr.ToString();
    }

    private async Task WriteAudit(string action, string entityId, string details)
    {
        try
        {
            var client = httpClientFactory.CreateClient("auth");
            await client.PostAsJsonAsync("/api/audit/internal", new
            {
                Action = action,
                EntityType = "Product",
                EntityId = entityId,
                Details = details,
                Username = Username,
                UserRole = UserRole,
                IpAddress = GetClientIp()
            });
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Не удалось записать аудит для {Action}", action);
        }
    }

    // GET /api/products?page=1&pageSize=20&search=...&categoryId=...&activeOnly=true
    [HttpGet]
    [ProducesResponseType(typeof(PagedResult<ProductDto>), 200)]
    public async Task<IActionResult> GetAll(
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 20,
        [FromQuery] string? search = null,
        [FromQuery] Guid? categoryId = null,
        [FromQuery] bool activeOnly = true,
        CancellationToken ct = default)
    {
        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, 100);

        var query = db.Products
            .Include(p => p.Category)
            .AsNoTracking();

        if (activeOnly) query = query.Where(p => p.IsActive);
        if (categoryId.HasValue) query = query.Where(p => p.CategoryId == categoryId);
        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.ToLower();
            query = query.Where(p =>
                p.Name.ToLower().Contains(term) ||
                p.Sku.ToLower().Contains(term));
        }

        var total = await query.CountAsync(ct);
        var items = await query
            .OrderBy(p => p.Name)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .Select(p => MapToDto(p))
            .ToListAsync(ct);

        return Ok(new PagedResult<ProductDto>(items, total, page, pageSize,
            (int)Math.Ceiling(total / (double)pageSize)));
    }

    // GET /api/products/{id}
    [HttpGet("{id:guid}")]
    [ProducesResponseType(typeof(ProductDto), 200)]
    [ProducesResponseType(404)]
    public async Task<IActionResult> GetById(Guid id, CancellationToken ct)
    {
        var cacheKey = $"product:{id}";
        var cached = await cache.GetStringAsync(cacheKey, ct);
        if (cached is not null)
            return Ok(JsonSerializer.Deserialize<ProductDto>(cached));

        var product = await db.Products
            .Include(p => p.Category)
            .AsNoTracking()
            .FirstOrDefaultAsync(p => p.Id == id, ct);

        if (product is null) return NotFound(new { message = $"Товар {id} не найден" });

        var dto = MapToDto(product);
        await cache.SetStringAsync(cacheKey, JsonSerializer.Serialize(dto), _cacheOpts, ct);
        return Ok(dto);
    }

    // GET /api/products/sku/{sku}
    [HttpGet("sku/{sku}")]
    [ProducesResponseType(typeof(ProductDto), 200)]
    [ProducesResponseType(404)]
    public async Task<IActionResult> GetBySku(string sku, CancellationToken ct)
    {
        var product = await db.Products
            .Include(p => p.Category)
            .AsNoTracking()
            .FirstOrDefaultAsync(p => p.Sku == sku.ToUpper(), ct);

        if (product is null) return NotFound(new { message = $"Товар с артикулом '{sku}' не найден" });
        return Ok(MapToDto(product));
    }

    // POST /api/products
    [HttpPost]
    [ProducesResponseType(typeof(ProductDto), 201)]
    [ProducesResponseType(typeof(ValidationProblemDetails), 400)]
    [ProducesResponseType(409)]
    public async Task<IActionResult> Create(
        [FromBody] CreateProductRequest req,
        CancellationToken ct)
    {
        var exists = await db.Products.AnyAsync(p => p.Sku == req.Sku.ToUpper(), ct);
        if (exists)
            return Conflict(new { message = $"Товар с артикулом '{req.Sku}' уже существует" });

        var product = new Product
        {
            Sku = req.Sku.ToUpper(),
            Name = req.Name,
            Description = req.Description,
            CategoryId = req.CategoryId,
            UnitPrice = req.UnitPrice,
            UnitOfMeasure = req.UnitOfMeasure,
            WeightKg = req.WeightKg,
            IsActive = req.IsActive
        };

        db.Products.Add(product);
        await db.SaveChangesAsync(ct);

        await publisher.Publish(new ProductCreatedEvent(
            product.Id, product.Sku, product.Name, DateTime.UtcNow), ct);

        await WriteAudit("PRODUCT_CREATE", product.Id.ToString(),
            $"Создан товар: SKU={product.Sku}, Name={product.Name}, Price={product.UnitPrice}");

        logger.LogInformation("Создан товар {Sku} ({Id}) пользователем {User}",
            product.Sku, product.Id, Username);

        return CreatedAtAction(nameof(GetById), new { id = product.Id }, MapToDto(product));
    }

    // PUT /api/products/{id}
    [HttpPut("{id:guid}")]
    [ProducesResponseType(typeof(ProductDto), 200)]
    [ProducesResponseType(404)]
    public async Task<IActionResult> Update(
        Guid id,
        [FromBody] UpdateProductRequest req,
        CancellationToken ct)
    {
        var product = await db.Products.FindAsync(new object[] { id }, ct);
        if (product is null) return NotFound(new { message = $"Товар {id} не найден" });

        var changes = new List<string>();
        if (product.Name != req.Name) changes.Add($"Name: {product.Name} \u2192 {req.Name}");
        if (product.UnitPrice != req.UnitPrice) changes.Add($"Price: {product.UnitPrice} \u2192 {req.UnitPrice}");
        if (product.IsActive != req.IsActive) changes.Add($"IsActive: {product.IsActive} \u2192 {req.IsActive}");
        if (product.CategoryId != req.CategoryId) changes.Add($"Category: {product.CategoryId} \u2192 {req.CategoryId}");
        if (product.WeightKg != req.WeightKg) changes.Add($"Weight: {product.WeightKg} \u2192 {req.WeightKg}");
        if (product.Description != req.Description) changes.Add($"Description: {product.Description} \u2192 {req.Description}");
        if (product.UnitOfMeasure != req.UnitOfMeasure) changes.Add($"UnitOfMeasure: {product.UnitOfMeasure} \u2192 {req.UnitOfMeasure}");

        var wasActive = product.IsActive;

        product.Name = req.Name;
        product.Description = req.Description;
        product.CategoryId = req.CategoryId;
        product.UnitPrice = req.UnitPrice;
        product.UnitOfMeasure = req.UnitOfMeasure;
        product.WeightKg = req.WeightKg;
        product.IsActive = req.IsActive;
        product.UpdatedAt = DateTime.UtcNow;

        await db.SaveChangesAsync(ct);
        await cache.RemoveAsync($"product:{id}", ct);

        if (wasActive && !req.IsActive)
            await publisher.Publish(
                new ProductDeactivatedEvent(product.Id, product.Sku, DateTime.UtcNow), ct);

        var details = changes.Count > 0
            ? $"{product.Sku}: {string.Join("; ", changes)}"
            : $"{product.Sku}: изменений нет";

        await WriteAudit("PRODUCT_UPDATE", id.ToString(), details);
        logger.LogInformation("Обновлён товар {Id} пользователем {User}. Изменения: {Changes}",
            id, Username, details);

        return Ok(MapToDto(product));
    }

    // DELETE /api/products/{id}
    [HttpDelete("{id:guid}")]
    [ProducesResponseType(204)]
    [ProducesResponseType(404)]
    public async Task<IActionResult> Delete(Guid id, CancellationToken ct)
    {
        var product = await db.Products.FindAsync(new object[] { id }, ct);
        if (product is null) return NotFound();

        var sku  = product.Sku;
        var name = product.Name;

        db.Products.Remove(product);
        await db.SaveChangesAsync(ct);

        await cache.RemoveAsync($"product:{id}", ct);

        await publisher.Publish(new ProductDeletedEvent(id, sku, DateTime.UtcNow), ct);

        await WriteAudit("PRODUCT_DELETE", id.ToString(),
            $"Физически удалён товар: SKU={sku}, Name={name}. История движений и заказов сохранена.");

        logger.LogInformation("Удалён товар {Sku} ({Id}) пользователем {User}", sku, id, Username);

        return NoContent();
    }

    private static ProductDto MapToDto(Product p) => new(
        p.Id, p.Sku, p.Name, p.Description,
        p.CategoryId, p.Category?.Name,
        p.UnitPrice, p.UnitOfMeasure, p.WeightKg,
        p.IsActive, p.CreatedAt, p.UpdatedAt);
}

// Categories Controller

[ApiController]
[Route("api/[controller]")]
[Produces("application/json")]
public class CategoriesController(ProductDbContext db) : ControllerBase
{
    // GET /api/categories
    [HttpGet]
    public async Task<IActionResult> GetAll(CancellationToken ct)
    {
        var cats = await db.Categories
            .Include(c => c.Products)
            .AsNoTracking()
            .OrderBy(c => c.Name)
            .Select(c => new CategoryDto(c.Id, c.Name, c.Description,
                c.Products.Count(p => p.IsActive), c.CreatedAt))
            .ToListAsync(ct);
        return Ok(cats);
    }

    // GET /api/categories/{id}
    [HttpGet("{id:guid}")]
    public async Task<IActionResult> GetById(Guid id, CancellationToken ct)
    {
        var cat = await db.Categories
            .Include(c => c.Products)
            .AsNoTracking()
            .FirstOrDefaultAsync(c => c.Id == id, ct);
        if (cat is null) return NotFound();
        return Ok(new CategoryDto(cat.Id, cat.Name, cat.Description,
            cat.Products.Count(p => p.IsActive), cat.CreatedAt));
    }

    // POST /api/categories
    [HttpPost]
    public async Task<IActionResult> Create([FromBody] CreateCategoryRequest req, CancellationToken ct)
    {
        var cat = new Category { Name = req.Name, Description = req.Description };
        db.Categories.Add(cat);
        await db.SaveChangesAsync(ct);
        return CreatedAtAction(nameof(GetById), new { id = cat.Id },
            new CategoryDto(cat.Id, cat.Name, cat.Description, 0, cat.CreatedAt));
    }

    // DELETE /api/categories/{id}
    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Delete(Guid id, CancellationToken ct)
    {
        var cat = await db.Categories.FindAsync(new object[] { id }, ct);
        if (cat is null) return NotFound();
        var hasProducts = await db.Products.AnyAsync(p => p.CategoryId == id && p.IsActive, ct);
        if (hasProducts)
            return Conflict(new { message = "Нельзя удалить категорию с активными товарами" });
        db.Categories.Remove(cat);
        await db.SaveChangesAsync(ct);
        return NoContent();
    }
}
