using System.Text.Json;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using SmartLibrary.Api.Controllers;
using SmartLibrary.Application.Common;
using SmartLibrary.Domain.Entities;

namespace SmartLibrary.IntegrationTests;

public sealed partial class CopyLifecycleTests
{
    [BookCodePostgresFact]
    public async Task WarehouseBookDetailsResolveCategoryShelfSuggestions()
    {
        await using var fixture = await Fixture.CreateAsync();
        await using var db = fixture.Context();
        var book = await db.Books.Include(x => x.Categories).SingleAsync();
        var category = new Category { Name = "Warehouse test", Code = "WH" };
        db.Add(category);
        book.Categories.Add(category);
        await db.SaveChangesAsync();
        var shelf = await db.StorageShelves.SingleAsync(x => x.Name == fixture.ShelfA);
        db.Add(new StorageShelfCategory { ShelfId = shelf.Id, CategoryId = category.Id });
        await db.SaveChangesAsync();
        var result = Assert.IsType<OkObjectResult>(await new BookCopiesController(db).GetBookSortingDetails(book.Id));
        var payload = JsonSerializer.SerializeToElement(Assert.IsType<ApiResponse<object>>(result.Value).Data);
        Assert.Equal(fixture.ShelfA, payload.GetProperty("suggestedLocations")[0].GetString());
    }

    [BookCodePostgresFact]
    public async Task WarehouseShelvesCanBeCreatedAndUpdatedWithCategoryAssignments()
    {
        await using var fixture = await Fixture.CreateAsync();
        await using var db = fixture.Context();
        var category = new Category { Name = "Warehouse test", Code = "WH" };
        db.Add(category); await db.SaveChangesAsync();
        var controller = new BookCopiesController(db);
        Assert.IsType<OkObjectResult>(await controller.CreateLocation(new("Tầng 2 · Kệ Test", 10, [category.Id])));
        var shelf = await db.StorageShelves.SingleAsync(x => x.Name == "Tầng 2 · Kệ Test");
        Assert.IsType<OkObjectResult>(await controller.UpdateLocation(shelf.Id, new("Tầng 2 · Kệ Updated", 20, [category.Id])));
        db.ChangeTracker.Clear();
        Assert.Equal(category.Id, (await db.StorageShelfCategories.SingleAsync(x => x.ShelfId == shelf.Id)).CategoryId);
        Assert.Equal(20, (await db.StorageShelves.SingleAsync(x => x.Id == shelf.Id)).Capacity);
    }
}
