using FluentValidation;
using FluentValidation.AspNetCore;
using MassTransit;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using ProductService.Application.Dtos;
using ProductService.Infrastructure;
using Serilog;
using System.Text;

Log.Logger = new LoggerConfiguration()
    .WriteTo.Console(outputTemplate: "[{Timestamp:HH:mm:ss} {Level:u3}] [{SourceContext}] {Message:lj}{NewLine}{Exception}")
    .CreateLogger();

var builder = WebApplication.CreateBuilder(args);
builder.Host.UseSerilog();

builder.Services.AddDbContext<ProductDbContext>(opt =>
    opt.UseNpgsql(builder.Configuration.GetConnectionString("Postgres"),
        o => o.EnableRetryOnFailure(5, TimeSpan.FromSeconds(10), null)));

builder.Services.AddStackExchangeRedisCache(opt =>
{
    opt.Configuration = builder.Configuration.GetConnectionString("Redis");
    opt.InstanceName = "products:";
});

builder.Services.AddHttpClient("auth", c =>
{
    var url = builder.Configuration["AuthServiceUrl"] ?? "http://auth-service:8086";
    c.BaseAddress = new Uri(url);
    c.Timeout = TimeSpan.FromSeconds(5);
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

builder.Services.AddFluentValidationAutoValidation();
builder.Services.AddValidatorsFromAssemblyContaining<CreateProductValidator>();

builder.Services.AddControllers();
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen(c =>
    c.SwaggerDoc("v1", new() { Title = "Product Service API", Version = "v1" }));
builder.Services.AddCors(o => o.AddDefaultPolicy(
    p => p.AllowAnyOrigin().AllowAnyMethod().AllowAnyHeader()));
builder.Services.AddHealthChecks();

var app = builder.Build();

using (var scope = app.Services.CreateScope())
{
    var ctx = scope.ServiceProvider.GetRequiredService<ProductDbContext>();
    await ctx.Database.EnsureCreatedAsync();
}

app.UseSerilogRequestLogging();
app.UseCors();
app.UseAuthentication();
app.UseAuthorization();
app.UseSwagger();
app.UseSwaggerUI(c => c.SwaggerEndpoint("/swagger/v1/swagger.json", "Product Service v1"));
app.MapControllers();
app.MapHealthChecks("/health");

Log.Information("Product Service запущен на порту 8081");
app.Run();
