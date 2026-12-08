using Microsoft.EntityFrameworkCore;

namespace SmartLibrary.IntegrationTests;

public sealed partial class CopyLifecycleTests
{
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task PickupCountsIncludePendingRequestsForRequestedTimes(bool useArray)
    {
        if (string.IsNullOrEmpty(Environment.GetEnvironmentVariable("SMARTLIBRARY_TEST_POSTGRES"))) return;
        await using var fixture = await Fixture.CreateAsync();
        await using var db = fixture.Context();
        var pickup = DateTime.UtcNow.Date.AddDays(1).AddHours(1);
        var loan = await db.BorrowRecords.SingleAsync();
        loan.Status = SmartLibrary.Domain.Enums.BorrowStatus.Pending;
        loan.PickupAt = pickup;
        await db.SaveChangesAsync();
        IReadOnlyList<DateTime> times = useArray ? new[] { pickup } : new List<DateTime> { pickup };
        var counts = await new SmartLibrary.Infrastructure.Persistence.Repositories.CirculationRepository(db)
            .GetPickupRequestCountsAsync(times, default);
        Assert.Equal(1, counts[pickup]);
        Assert.Empty(await new SmartLibrary.Infrastructure.Persistence.Repositories.CirculationRepository(db)
            .GetPickupRequestCountsAsync(new[] { pickup.AddDays(1) }, default));
    }
    [BookCodePostgresFact]
    public async Task BorrowEligibilityCanCheckUnpaidFinesWithoutExcludedLoan()
    {
        await using var fixture = await Fixture.CreateAsync();
        await using var db = fixture.Context();
        var readerId = await db.BorrowRecords.Select(x => x.ReaderId).SingleAsync();
        Assert.False(await new SmartLibrary.Infrastructure.Persistence.Repositories.CirculationRepository(db)
            .HasUnpaidFinesAsync(readerId, default));
    }
    [BookCodePostgresFact]
    public async Task ReaderCanLoadPickupSlots()
    {
        await using var fixture = await Fixture.CreateAsync();
        await using var db = fixture.Context();
        var readerId = await db.BorrowRecords.Select(x => x.ReaderId).SingleAsync();
        var loan = await db.BorrowRecords.SingleAsync();
        loan.Status = SmartLibrary.Domain.Enums.BorrowStatus.Pending;
        loan.PickupAt = DateTime.UtcNow.AddDays(-2);
        await db.SaveChangesAsync();
        var slots = (await Service(db).GetPickupScheduleAsync(readerId)).Slots;
        Assert.NotEmpty(slots);
    }
}
