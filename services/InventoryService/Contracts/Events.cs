namespace Warehouse.Shared.Contracts;

// Stock Events (Inventory => Others)

// Публикуется когда количество товара падает ниже минимального порога.
public record StockLowEvent(
    Guid ProductId,
    Guid WarehouseId,
    int CurrentQuantity,
    int MinThreshold,
    DateTime OccurredAt
);

// Публикуется после любого изменения остатка на складе.
public record StockUpdatedEvent(
    Guid ProductId,
    Guid WarehouseId,
    int OldQuantity,
    int NewQuantity,
    string MovementType,
    Guid? ReferenceId,
    DateTime OccurredAt
);

// Order Events (Order => Inventory / Report)

// Публикуется когда заказ переходит в статус CONFIRMED.
public record OrderConfirmedEvent(
    Guid OrderId,
    string OrderNumber,
    string OrderType,
    Guid WarehouseId,
    IReadOnlyList<OrderItemDto> Items,
    DateTime OccurredAt
);

// Публикуется когда заказ отменён.
public record OrderCancelledEvent(
    Guid OrderId,
    string OrderNumber,
    Guid WarehouseId,
    IReadOnlyList<OrderItemDto> Items,
    DateTime OccurredAt
);

// Публикуется когда заказ доставлен / закрыт.
public record OrderDeliveredEvent(
    Guid OrderId,
    string OrderNumber,
    decimal TotalAmount,
    DateTime OccurredAt
);

// Product Events (Product => Inventory)

// Публикуется после создания нового товара.
public record ProductCreatedEvent(
    Guid ProductId,
    string Sku,
    string Name,
    DateTime OccurredAt
);

// Публикуется после деактивации товара.
public record ProductDeactivatedEvent(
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

public record ProductDeletedEvent(
    Guid ProductId,
    string Sku,
    DateTime OccurredAt
);
