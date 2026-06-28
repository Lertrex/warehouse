using AuthService.Domain;
using AuthService.Infrastructure;

namespace AuthService.Application;

public class AuditService(AuthDbContext db, ILogger<AuditService> log)
{
    public async Task LogAsync(
        string action,
        string entityType,
        string? entityId = null,
        string? details = null,
        Guid? userId = null,
        string username = "system",
        string userRole = "System",
        string? ipAddress = null,
        bool success = true,
        CancellationToken ct = default)
    {
        var entry = new AuditLog
        {
            UserId = userId,
            Username = username,
            UserRole = userRole,
            Action = action,
            EntityType = entityType,
            EntityId = entityId,
            Details = details,
            IpAddress = ipAddress,
            Success = success
        };

        db.AuditLogs.Add(entry);
        await db.SaveChangesAsync(ct);

        log.LogInformation("[AUDIT] {Action} {EntityType} {EntityId} by {User} ({Role})",
            action, entityType, entityId ?? "-", username, userRole);
    }
}


public static class AuditExtensions
{
    public static string GetIp(this HttpContext ctx)
    {
        var forwarded = ctx.Request.Headers["X-Forwarded-For"].FirstOrDefault();
        if (!string.IsNullOrEmpty(forwarded))
            return forwarded.Split(',')[0].Trim();

        var realIp = ctx.Request.Headers["X-Real-IP"].FirstOrDefault();
        if (!string.IsNullOrEmpty(realIp))
            return realIp.Trim();

        var addr = ctx.Connection.RemoteIpAddress;
        if (addr == null) return "unknown";
        if (addr.IsIPv4MappedToIPv6) addr = addr.MapToIPv4();
        return addr.ToString();
    }
}
