using MassTransit;
using Microsoft.AspNetCore.SignalR;
using Warehouse.Shared.Contracts;

namespace NotificationService.Hubs
{
    /// <summary>SignalR-хаб для real-time уведомлений на фронтенд.</summary>
    public class NotificationHub : Hub
    {
        public async Task Subscribe(string group)
        {
            await Groups.AddToGroupAsync(Context.ConnectionId, group);
        }
    }
}

namespace NotificationService.Consumers
{
    using NotificationService.Hubs;

    public class StockLowNotificationConsumer(
        IHubContext<NotificationHub> hub,
        ILogger<StockLowNotificationConsumer> log)
        : IConsumer<StockLowEvent>
    {
        public async Task Consume(ConsumeContext<StockLowEvent> ctx)
        {
            var evt = ctx.Message;
            log.LogWarning("[ALERT] Низкий остаток Product={P} Qty={Q} Min={M}",
                evt.ProductId, evt.CurrentQuantity, evt.MinThreshold);

            await hub.Clients.Group("alerts").SendAsync("StockLow", new
            {
                evt.ProductId,
                evt.WarehouseId,
                evt.CurrentQuantity,
                evt.MinThreshold,
                evt.OccurredAt,
                Message = $"Критически низкий остаток: {evt.CurrentQuantity} шт (мин. {evt.MinThreshold})"
            });
        }
    }

    public class StockUpdatedConsumer(IHubContext<NotificationHub> hub)
        : IConsumer<StockUpdatedEvent>
    {
        public async Task Consume(ConsumeContext<StockUpdatedEvent> ctx)
        {
            var evt = ctx.Message;
            await hub.Clients.Group("stock").SendAsync("StockUpdated", new
            {
                evt.ProductId,
                evt.WarehouseId,
                evt.OldQuantity,
                evt.NewQuantity,
                evt.MovementType,
                evt.OccurredAt
            });
        }
    }
}
