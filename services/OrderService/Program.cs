using MassTransit;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using OrderService.Infrastructure;
using Serilog;
using System.Text;

Log.Logger = new LoggerConfiguration().WriteTo.Console().CreateLogger();
var builder = WebApplication.CreateBuilder(args);
builder.Host.UseSerilog();

builder.Services.AddDbContext<OrderDbContext>(opt =>
    opt.UseNpgsql(builder.Configuration.GetConnectionString("Postgres"),
        o => o.EnableRetryOnFailure(5, TimeSpan.FromSeconds(10), null)));

builder.Services.AddMassTransit(cfg =>
{
    cfg.UsingRabbitMq((ctx, rmq) =>
    {
        var rb = builder.Configuration.GetSection("RabbitMQ");
        rmq.Host(rb["Host"], rb["VirtualHost"], h =>
        {
            h.Username(rb["Username"]!);
            h.Password(rb["Password"]!);
        });
        rmq.ConfigureEndpoints(ctx);
    });
});

builder.Services.AddHttpClient("inventory", c =>
{
    var url = builder.Configuration["InventoryServiceUrl"] ?? "http://inventory-service:8082";
    c.BaseAddress = new Uri(url);
    c.Timeout = TimeSpan.FromSeconds(10);
});

var jwtSecret = builder.Configuration["Jwt:Secret"] ?? "WarehouseMS_SuperSecret_Key_32chars!";
builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(opt =>
    {
        opt.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuerSigningKey = true,
            IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtSecret)),
            ValidateIssuer   = true,  ValidIssuer   = "WarehouseMS",
            ValidateAudience = true,  ValidAudience = "WarehouseMS",
            ValidateLifetime = true,
            ClockSkew        = TimeSpan.Zero
        };
        opt.Events = new JwtBearerEvents
        {
            OnChallenge = ctx => { ctx.HandleResponse(); return Task.CompletedTask; }
        };
    });
builder.Services.AddAuthorization();

builder.Services.AddControllers();
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen(c =>
    c.SwaggerDoc("v1", new() { Title = "Order Service API", Version = "v1" }));
builder.Services.AddCors(o => o.AddDefaultPolicy(
    p => p.AllowAnyOrigin().AllowAnyMethod().AllowAnyHeader()));
builder.Services.AddHealthChecks();

var app = builder.Build();

using (var scope = app.Services.CreateScope())
    await scope.ServiceProvider.GetRequiredService<OrderDbContext>().Database.EnsureCreatedAsync();

app.UseSerilogRequestLogging();
app.UseCors();
app.UseAuthentication();
app.UseAuthorization();
app.UseSwagger();
app.UseSwaggerUI(c => c.SwaggerEndpoint("/swagger/v1/swagger.json", "Order Service v1"));
app.MapControllers();
app.MapHealthChecks("/health");

Log.Information("Order Service запущен на порту 8083");
app.Run();
