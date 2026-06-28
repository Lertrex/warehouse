namespace Warehouse.Shared.Contracts;

// Stock Events

public record StockLowEvent(
    Guid ProductId,
    Guid WarehouseId,
    int CurrentQuantity,
    int MinThreshold,
    DateTime OccurredAt
);

public record StockUpdatedEvent(
    Guid ProductId,
    Guid WarehouseId,
    int OldQuantity,
    int NewQuantity,
    string MovementType,
    Guid? ReferenceId,
    DateTime OccurredAt
);

// Order Events

public record OrderConfirmedEvent(
    Guid OrderId,
    string OrderNumber,
    string OrderType,
    Guid WarehouseId,
    IReadOnlyList<OrderItemDto> Items,
    DateTime OccurredAt
);

public record OrderCancelledEvent(
    Guid OrderId,
    string OrderNumber,
    Guid WarehouseId,
    IReadOnlyList<OrderItemDto> Items,
    DateTime OccurredAt
);

public record OrderDeliveredEvent(
    Guid OrderId,
    string OrderNumber,
    decimal TotalAmount,
    DateTime OccurredAt
);

// Product Events

public record ProductCreatedEvent(
    Guid ProductId,
    string Sku,
    string Name,
    DateTime OccurredAt
);

// Логическая деактивация (IsActive=false)
public record ProductDeactivatedEvent(
    Guid ProductId,
    string Sku,
    DateTime OccurredAt
);

// Физическое удаление товара
public record ProductDeletedEvent(
    Guid ProductId,
    string Sku,
    DateTime OccurredAt
);

public record OrderItemDto(
    Guid ProductId,
    string ProductSku,
    string ProductName,
    int Quantity,
    decimal UnitPrice
);