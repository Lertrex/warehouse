using AuthService.Application;
using AuthService.Domain;
using AuthService.Infrastructure;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using System.Security.Claims;
using System.Text.Json;

namespace AuthService.Controllers;

public record LoginRequest(string Username, string Password);

public record LoginResponse(
    string Token, string Username, string FullName,
    string Role, DateTime ExpiresAt);

public record CreateUserRequest(
    string Username, string Password, string FullName,
    string? Email, string Role);

public record UpdateUserRequest(
    string FullName, string? Email, string Role, bool IsActive);

public record ChangePasswordRequest(string OldPassword, string NewPassword);

public record UserDto(
    Guid Id, string Username, string FullName, string? Email,
    string Role, bool IsActive, DateTime CreatedAt, DateTime? LastLoginAt);

public record AuditLogDto(
    Guid Id, string Username, string UserRole, string Action,
    string EntityType, string? EntityId, string? Details,
    string? IpAddress, bool Success, DateTime CreatedAt);


[ApiController]
[Route("api/auth")]
[Produces("application/json")]
public class AuthController(
    AuthDbContext db,
    JwtService jwt,
    AuditService audit) : ControllerBase
{
    // POST /api/auth/login
    [HttpPost("login")]
    [AllowAnonymous]
    public async Task<IActionResult> Login(
        [FromBody] LoginRequest req, CancellationToken ct)
    {
        var user = await db.Users.FirstOrDefaultAsync(
            u => u.Username == req.Username.ToLower() && u.IsActive, ct);

        var ip = HttpContext.GetIp();

        if (user is null || !BCrypt.Net.BCrypt.Verify(req.Password, user.PasswordHash))
        {
            await audit.LogAsync("LOGIN_FAIL", "Auth", null,
                $"Неудачная попытка входа: {req.Username}",
                null, req.Username, "Unknown", ip, false, ct);
            return Unauthorized(new { message = "Неверный логин или пароль" });
        }

        user.LastLoginAt = DateTime.UtcNow;
        await db.SaveChangesAsync(ct);

        var token = jwt.GenerateToken(user);
        var expiry = DateTime.UtcNow.AddMinutes(480);

        await audit.LogAsync("LOGIN", "Auth", user.Id.ToString(),
            "Успешный вход в систему",
            user.Id, user.Username, user.Role.ToString(), ip, true, ct);

        return Ok(new LoginResponse(token, user.Username, user.FullName,
            user.Role.ToString(), expiry));
    }

    // GET /api/auth/me
    [HttpGet("me")]
    [Authorize]
    public async Task<IActionResult> Me(CancellationToken ct)
    {
        var id = Guid.Parse(User.FindFirst(ClaimTypes.NameIdentifier)!.Value);
        var user = await db.Users.FindAsync(new object[] { id }, ct);
        if (user is null) return NotFound();
        return Ok(new UserDto(user.Id, user.Username, user.FullName, user.Email,
            user.Role.ToString(), user.IsActive, user.CreatedAt, user.LastLoginAt));
    }

    // POST /api/auth/change-password
    [HttpPost("change-password")]
    [Authorize]
    public async Task<IActionResult> ChangePassword(
        [FromBody] ChangePasswordRequest req, CancellationToken ct)
    {
        var id = Guid.Parse(User.FindFirst(ClaimTypes.NameIdentifier)!.Value);
        var user = await db.Users.FindAsync(new object[] { id }, ct);
        if (user is null) return NotFound();

        if (!BCrypt.Net.BCrypt.Verify(req.OldPassword, user.PasswordHash))
            return BadRequest(new { message = "Неверный текущий пароль" });

        if (req.NewPassword.Length < 6)
            return BadRequest(new { message = "Пароль должен быть не короче 6 символов" });

        user.PasswordHash = BCrypt.Net.BCrypt.HashPassword(req.NewPassword);
        user.UpdatedAt = DateTime.UtcNow;
        await db.SaveChangesAsync(ct);

        await audit.LogAsync("CHANGE_PASSWORD", "User", user.Id.ToString(),
            null, user.Id, user.Username, user.Role.ToString(),
            HttpContext.GetIp(), true, ct);

        return Ok(new { message = "Пароль изменён" });
    }
}

[ApiController]
[Route("api/users")]
[Produces("application/json")]
[Authorize(Roles = "Admin")]
public class UsersController(
    AuthDbContext db,
    AuditService audit) : ControllerBase
{
    private string CurrentUser => User.FindFirst(ClaimTypes.Name)?.Value ?? "system";
    private string CurrentRole => User.FindFirst("role")?.Value ?? "Admin";
    private Guid CurrentUserId => Guid.Parse(
        User.FindFirst(ClaimTypes.NameIdentifier)?.Value ?? Guid.Empty.ToString());

    [HttpGet]
    public async Task<IActionResult> GetAll(CancellationToken ct)
    {
        var users = await db.Users
            .OrderBy(u => u.Username)
            .AsNoTracking()
            .Select(u => new UserDto(u.Id, u.Username, u.FullName, u.Email,
                u.Role.ToString(), u.IsActive, u.CreatedAt, u.LastLoginAt))
            .ToListAsync(ct);
        return Ok(users);
    }

    [HttpGet("{id:guid}")]
    public async Task<IActionResult> GetById(Guid id, CancellationToken ct)
    {
        var u = await db.Users.FindAsync(new object[] { id }, ct);
        if (u is null) return NotFound();
        return Ok(new UserDto(u.Id, u.Username, u.FullName, u.Email,
            u.Role.ToString(), u.IsActive, u.CreatedAt, u.LastLoginAt));
    }

    [HttpPost]
    public async Task<IActionResult> Create(
        [FromBody] CreateUserRequest req, CancellationToken ct)
    {
        if (await db.Users.AnyAsync(u => u.Username == req.Username.ToLower(), ct))
            return Conflict(new { message = $"Пользователь «{req.Username}» уже существует" });

        if (!Enum.TryParse<UserRole>(req.Role, out var role))
            return BadRequest(new { message = "Неверная роль" });

        if (req.Password.Length < 6)
            return BadRequest(new { message = "Пароль не короче 6 символов" });

        var user = new User
        {
            Username = req.Username.ToLower(),
            PasswordHash = BCrypt.Net.BCrypt.HashPassword(req.Password),
            FullName = req.FullName,
            Email = req.Email,
            Role = role
        };
        db.Users.Add(user);
        await db.SaveChangesAsync(ct);

        await audit.LogAsync("CREATE", "User", user.Id.ToString(),
            $"Создан пользователь {user.Username} с ролью {role}",
            CurrentUserId, CurrentUser, CurrentRole,
            HttpContext.GetIp(), true, ct);

        return CreatedAtAction(nameof(GetById), new { id = user.Id },
            new UserDto(user.Id, user.Username, user.FullName, user.Email,
                user.Role.ToString(), user.IsActive, user.CreatedAt, user.LastLoginAt));
    }

    [HttpPut("{id:guid}")]
    public async Task<IActionResult> Update(
        Guid id, [FromBody] UpdateUserRequest req, CancellationToken ct)
    {
        var user = await db.Users.FindAsync(new object[] { id }, ct);
        if (user is null) return NotFound();

        if (!Enum.TryParse<UserRole>(req.Role, out var role))
            return BadRequest(new { message = "Неверная роль" });

        var oldRole = user.Role.ToString();
        user.FullName = req.FullName;
        user.Email = req.Email;
        user.Role = role;
        user.IsActive = req.IsActive;
        user.UpdatedAt = DateTime.UtcNow;
        await db.SaveChangesAsync(ct);

        await audit.LogAsync("UPDATE", "User", user.Id.ToString(),
            $"Обновлён: роль {oldRole}\u2192{role}, активен={req.IsActive}",
            CurrentUserId, CurrentUser, CurrentRole,
            HttpContext.GetIp(), true, ct);

        return Ok(new UserDto(user.Id, user.Username, user.FullName, user.Email,
            user.Role.ToString(), user.IsActive, user.CreatedAt, user.LastLoginAt));
    }

    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Delete(Guid id, CancellationToken ct)
    {
        if (id == CurrentUserId)
            return BadRequest(new { message = "Нельзя удалить свой аккаунт" });

        var user = await db.Users.FindAsync(new object[] { id }, ct);
        if (user is null) return NotFound();

        user.IsActive = false;
        user.UpdatedAt = DateTime.UtcNow;
        await db.SaveChangesAsync(ct);

        await audit.LogAsync("DELETE", "User", user.Id.ToString(),
            $"Деактивирован пользователь {user.Username}",
            CurrentUserId, CurrentUser, CurrentRole,
            HttpContext.GetIp(), true, ct);

        return NoContent();
    }

    // POST /api/users/{id}/reset-password
    [HttpPost("{id:guid}/reset-password")]
    public async Task<IActionResult> ResetPassword(
        Guid id, [FromBody] JsonElement body, CancellationToken ct)
    {
        var newPassword = body.GetProperty("newPassword").GetString() ?? "";
        if (newPassword.Length < 6)
            return BadRequest(new { message = "Пароль не короче 6 символов" });

        var user = await db.Users.FindAsync(new object[] { id }, ct);
        if (user is null) return NotFound();

        user.PasswordHash = BCrypt.Net.BCrypt.HashPassword(newPassword);
        user.UpdatedAt = DateTime.UtcNow;
        await db.SaveChangesAsync(ct);

        await audit.LogAsync("RESET_PASSWORD", "User", user.Id.ToString(),
            $"Сброс пароля пользователя {user.Username}",
            CurrentUserId, CurrentUser, CurrentRole,
            HttpContext.GetIp(), true, ct);

        return Ok(new { message = "Пароль сброшен" });
    }
}

[ApiController]
[Route("api/audit")]
[Produces("application/json")]
[Authorize(Roles = "Admin")]
public class AuditController(AuthDbContext db) : ControllerBase
{
    [HttpGet]
    public async Task<IActionResult> GetLogs(
        [FromQuery] string? username,
        [FromQuery] string? action,
        [FromQuery] string? entityType,
        [FromQuery] DateTime? from,
        [FromQuery] DateTime? to,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 50,
        CancellationToken ct = default)
    {
        var q = db.AuditLogs.AsNoTracking();

        if (!string.IsNullOrEmpty(username))
            q = q.Where(l => l.Username.Contains(username));
        if (!string.IsNullOrEmpty(action))
            q = q.Where(l => l.Action == action);
        if (!string.IsNullOrEmpty(entityType))
            q = q.Where(l => l.EntityType == entityType);
        if (from.HasValue)
            q = q.Where(l => l.CreatedAt >= from.Value);
        if (to.HasValue)
            q = q.Where(l => l.CreatedAt <= to.Value);

        var total = await q.CountAsync(ct);
        var items = await q
            .OrderByDescending(l => l.CreatedAt)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .Select(l => new AuditLogDto(
                l.Id, l.Username, l.UserRole, l.Action,
                l.EntityType, l.EntityId, l.Details,
                l.IpAddress, l.Success, l.CreatedAt))
            .ToListAsync(ct);

        return Ok(new { Items = items, TotalCount = total, Page = page, PageSize = pageSize });
    }

    [HttpGet("stats")]
    public async Task<IActionResult> GetStats(CancellationToken ct)
    {
        var since = DateTime.UtcNow.AddDays(-7);
        var logs = await db.AuditLogs
            .Where(l => l.CreatedAt >= since)
            .AsNoTracking()
            .ToListAsync(ct);

        return Ok(new
        {
            TotalActions = logs.Count,
            FailedLogins = logs.Count(l => l.Action == "LOGIN_FAIL"),
            UniqueUsers = logs.Select(l => l.Username).Distinct().Count(),
            ByAction = logs.GroupBy(l => l.Action)
                .Select(g => new { Action = g.Key, Count = g.Count() })
                .OrderByDescending(x => x.Count),
            ByUser = logs.GroupBy(l => l.Username)
                .Select(g => new { User = g.Key, Count = g.Count() })
                .OrderByDescending(x => x.Count)
                .Take(10)
        });
    }
}

[ApiController]
[Route("api/settings")]
public class SettingsController(AuthDbContext db) : ControllerBase
{
    public record SettingDto(string Key, string Value);

    [HttpGet]
    public async Task<IActionResult> GetAll(CancellationToken ct)
    {
        var list = await db.Settings.AsNoTracking()
            .Select(s => new SettingDto(s.Key, s.Value))
            .ToListAsync(ct);
        return Ok(list);
    }

    [HttpGet("{key}")]
    public async Task<IActionResult> Get(string key, CancellationToken ct)
    {
        var s = await db.Settings.FirstOrDefaultAsync(x => x.Key == key, ct);
        if (s is null) return Ok(new SettingDto(key, ""));
        return Ok(new SettingDto(s.Key, s.Value));
    }

    [HttpPut("{key}")]
    public async Task<IActionResult> Set(string key, [FromBody] SettingDto dto, CancellationToken ct)
    {
        var s = await db.Settings.FirstOrDefaultAsync(x => x.Key == key, ct);
        if (s is null)
        {
            s = new AppSetting { Key = key, Value = dto.Value };
            db.Settings.Add(s);
        }
        else s.Value = dto.Value;
        await db.SaveChangesAsync(ct);
        return Ok(new SettingDto(s.Key, s.Value));
    }
}

[ApiController]
[Route("api/audit/internal")]
public class InternalAuditController(AuditService audit) : ControllerBase
{
    public record InternalAuditRequest(
        string Action,
        string EntityType,
        string? EntityId,
        string? Details,
        string? Username,
        string? UserRole,
        string? IpAddress);

    [HttpPost]
    public async Task<IActionResult> Log([FromBody] InternalAuditRequest req, CancellationToken ct)
    {
        var username = req.Username
                      ?? User.FindFirst(System.Security.Claims.ClaimTypes.Name)?.Value
                      ?? "system";

        var role = req.UserRole
                  ?? User.FindFirst(System.Security.Claims.ClaimTypes.Role)?.Value
                  ?? "System";

        var userIdClaim = User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value;
        var userId = Guid.TryParse(userIdClaim, out var parsed) ? parsed : (Guid?)null;

        var ipAddress = req.IpAddress ?? HttpContext.GetIp();

        await audit.LogAsync(
            action: req.Action,
            entityType: req.EntityType,
            entityId: req.EntityId,
            details: req.Details,
            userId: userId,
            username: username,
            userRole: role,
            ipAddress: ipAddress,
            ct: ct);

        return Ok();
    }
}
