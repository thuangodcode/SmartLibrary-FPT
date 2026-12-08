using Microsoft.EntityFrameworkCore;
using SmartLibrary.Domain.Enums;

namespace SmartLibrary.IntegrationTests;

public sealed partial class CopyLifecycleTests
{
    [BookCodePostgresFact]
    public async Task RequestThenRejectPreservesShelfAndRestoresAvailability()
    {
        await using var fixture = await Fixture.CreateAsync();
        await using var db = fixture.Context();
        var copy = await db.BookCopies.Include(x => x.Book).SingleAsync();
        copy.Condition = BookCondition.Good;
        copy.Location = fixture.ShelfA;
        copy.IsAvailable = true;
        copy.Book.AvailableCopies = 1;
        await db.SaveChangesAsync();
        var readerId = await db.BorrowRecords.Select(x => x.ReaderId).SingleAsync();
        var service = Service(db);
        var slot = (await service.GetPickupScheduleAsync(readerId)).Slots.First();
        var requested = await service.RequestBorrowBookAsync(readerId, copy.BookId, slot.PickupAt);
        Assert.True(requested.IsSuccess, requested.Error);
        db.ChangeTracker.Clear();
        var held = await db.BookCopies.Include(x => x.Book).SingleAsync();
        Assert.Equal(fixture.ShelfA, held.Location);
        Assert.False(held.IsAvailable);
        Assert.Equal(0, held.Book.AvailableCopies);

        Assert.True((await Service(db).RejectAsync(requested.Data!.Id)).IsSuccess);
        db.ChangeTracker.Clear();
        var released = await db.BookCopies.Include(x => x.Book).SingleAsync();
        Assert.Equal(fixture.ShelfA, released.Location);
        Assert.True(released.IsAvailable);
        Assert.Equal(1, released.Book.AvailableCopies);
        Assert.False((await Service(db).RejectAsync(requested.Data.Id)).IsSuccess);
    }

    [BookCodePostgresFact]
    public async Task RejectApprovedRequestReadiesWaitingReservationWithoutMovingCopy()
    {
        await using var fixture = await Fixture.CreateAsync();
        await using var db = fixture.Context();
        var loan = await db.BorrowRecords.Include(x => x.BookCopy).SingleAsync();
        loan.Status = BorrowStatus.Approved;
        loan.BookCopy.Condition = BookCondition.Good;
        loan.BookCopy.Location = fixture.ShelfA;
        loan.BookCopy.IsAvailable = false;
        await db.SaveChangesAsync();
        Assert.True((await Service(db).RejectAsync(loan.Id)).IsSuccess);
        db.ChangeTracker.Clear();
        Assert.Equal(fixture.ShelfA, (await db.BookCopies.SingleAsync()).Location);
        Assert.True((await db.BookCopies.SingleAsync()).IsAvailable);
        Assert.Equal("ready", (await db.Reservations.SingleAsync()).Status);
    }
}
