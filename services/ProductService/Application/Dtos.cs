using FluentValidation;

namespace ProductService.Application.Dtos;

// Request DTOs

public record CreateProductRequest(
    string Sku,
    string Name,
    string? Description,
    Guid? CategoryId,
    decimal UnitPrice,
    string UnitOfMeasure,
    decimal? WeightKg,
    bool IsActive = true
);

public record UpdateProductRequest(
    string Name,
    string? Description,
    Guid? CategoryId,
    decimal UnitPrice,
    string UnitOfMeasure,
    decimal? WeightKg,
    bool IsActive
);

public record CreateCategoryRequest(string Name, string? Description);

// Response DTOs

public record ProductDto(
    Guid Id,
    string Sku,
    string Name,
    string? Description,
    Guid? CategoryId,
    string? CategoryName,
    decimal UnitPrice,
    string UnitOfMeasure,
    decimal? WeightKg,
    bool IsActive,
    DateTime CreatedAt,
    DateTime UpdatedAt
);

public record CategoryDto(
    Guid Id,
    string Name,
    string? Description,
    int ProductCount,
    DateTime CreatedAt
);

public record PagedResult<T>(
    IReadOnlyList<T> Items,
    int TotalCount,
    int Page,
    int PageSize,
    int TotalPages
);

// Validators

public class CreateProductValidator : AbstractValidator<CreateProductRequest>
{
    public CreateProductValidator()
    {
        RuleFor(x => x.Sku)
            .NotEmpty().WithMessage("Артикул обязателен")
            .MaximumLength(50).WithMessage("Артикул не более 50 символов")
            .Matches(@"^[A-Za-z0-9\-_]+$").WithMessage("Артикул: только буквы, цифры, дефис, подчёркивание");

        RuleFor(x => x.Name)
            .NotEmpty().WithMessage("Название обязательно")
            .MaximumLength(200);

        RuleFor(x => x.UnitPrice)
            .GreaterThanOrEqualTo(0).WithMessage("Цена не может быть отрицательной");

        RuleFor(x => x.UnitOfMeasure)
            .NotEmpty().MaximumLength(20);

        RuleFor(x => x.WeightKg)
            .GreaterThan(0).When(x => x.WeightKg.HasValue)
            .WithMessage("Вес должен быть положительным");
    }
}

public class UpdateProductValidator : AbstractValidator<UpdateProductRequest>
{
    public UpdateProductValidator()
    {
        RuleFor(x => x.Name).NotEmpty().MaximumLength(200);
        RuleFor(x => x.UnitPrice).GreaterThanOrEqualTo(0);
        RuleFor(x => x.UnitOfMeasure).NotEmpty().MaximumLength(20);
    }
}
