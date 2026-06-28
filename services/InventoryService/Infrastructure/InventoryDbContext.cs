using InventoryService.Domain;
using Microsoft.EntityFrameworkCore;

namespace InventoryService.Infrastructure;

public class InventoryDbContext(DbContextOptions<InventoryDbContext> options) : DbContext(options)
{
    public DbSet<StockItem> StockItems => Set<StockItem>();
    public DbSet<StockMovement> StockMovements => Set<StockMovement>();
    public DbSet<StockAlert> StockAlerts => Set<StockAlert>();
    public DbSet<Domain.Warehouse> Warehouses => Set<Domain.Warehouse>();

    protected override void OnModelCreating(ModelBuilder m)
    {
        m.HasDefaultSchema("inventory");

        m.Entity<Domain.Warehouse>(e =>
        {
            e.ToTable("warehouses");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.Name).HasColumnName("name").HasMaxLength(100);
            e.Property(x => x.Address).HasColumnName("address");
            e.Property(x => x.IsActive).HasColumnName("is_active");
            e.Property(x => x.CreatedAt).HasColumnName("created_at");
        });

        m.Entity<StockItem>(e =>
        {
            e.ToTable("stock_items");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.ProductId).HasColumnName("product_id");
            e.Property(x => x.ProductSku).HasColumnName("product_sku").HasMaxLength(50);
            e.Property(x => x.ProductName).HasColumnName("product_name").HasMaxLength(200);
            e.Property(x => x.WarehouseId).HasColumnName("warehouse_id");
            e.Property(x => x.Quantity).HasColumnName("quantity");
            e.Property(x => x.ReservedQty).HasColumnName("reserved_qty");
            e.Property(x => x.MinThreshold).HasColumnName("min_threshold");
            e.Property(x => x.MaxThreshold).HasColumnName("max_threshold");
            e.Property(x => x.LocationCode).HasColumnName("location_code").HasMaxLength(20);
            e.Property(x => x.IsActive).HasColumnName("is_active");
            e.Property(x => x.UpdatedAt).HasColumnName("updated_at");
            e.Ignore(x => x.AvailableQty);
            e.Ignore(x => x.IsLow);
            e.HasIndex(x => new { x.ProductId, x.WarehouseId }).IsUnique();
            e.HasOne(x => x.Warehouse).WithMany(w => w.StockItems).HasForeignKey(x => x.WarehouseId);
        });

        m.Entity<StockMovement>(e =>
        {
            e.ToTable("stock_movements");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.ProductId).HasColumnName("product_id");
            e.Property(x => x.ProductSku).HasColumnName("product_sku").HasMaxLength(50);
            e.Property(x => x.ProductName).HasColumnName("product_name").HasMaxLength(200);
            e.Property(x => x.WarehouseId).HasColumnName("warehouse_id");
            e.Property(x => x.MovementType).HasColumnName("movement_type").HasConversion<string>();
            e.Property(x => x.Quantity).HasColumnName("quantity");
            e.Property(x => x.ReferenceId).HasColumnName("reference_id");
            e.Property(x => x.ReferenceType).HasColumnName("reference_type").HasMaxLength(50);
            e.Property(x => x.Note).HasColumnName("note");
            e.Property(x => x.CreatedBy).HasColumnName("created_by").HasMaxLength(100);
            e.Property(x => x.CreatedAt).HasColumnName("created_at");
            e.HasOne(x => x.Warehouse).WithMany().HasForeignKey(x => x.WarehouseId).OnDelete(DeleteBehavior.Restrict);
        });

        m.Entity<StockAlert>(e =>
        {
            e.ToTable("stock_alerts");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.ProductId).HasColumnName("product_id");
            e.Property(x => x.ProductSku).HasColumnName("product_sku").HasMaxLength(50);
            e.Property(x => x.ProductName).HasColumnName("product_name").HasMaxLength(200);
            e.Property(x => x.WarehouseId).HasColumnName("warehouse_id");
            e.Property(x => x.Quantity).HasColumnName("quantity");
            e.Property(x => x.MinThreshold).HasColumnName("min_threshold");
            e.Property(x => x.Ignored).HasColumnName("ignored");
            e.Property(x => x.OccurredAt).HasColumnName("occurred_at");
            e.HasOne(x => x.Warehouse).WithMany().HasForeignKey(x => x.WarehouseId).OnDelete(DeleteBehavior.Restrict);
        });
    }
}
