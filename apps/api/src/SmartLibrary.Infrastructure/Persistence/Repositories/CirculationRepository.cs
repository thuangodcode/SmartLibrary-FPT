using System.Data;
using System.Globalization;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using SmartLibrary.Application.Features.Circulation;
using SmartLibrary.Application.Features.Circulation.DTOs;
using SmartLibrary.Domain.Entities;
using SmartLibrary.Domain.Enums;
using SmartLibrary.Infrastructure.Text;

namespace SmartLibrary.Infrastructure.Persistence.Repositories;

public class CirculationRepository : ICirculationRepository
{
    private readonly AppDbContext _db;

    public CirculationRepository(AppDbContext db)
    {
        _db = db;
    }

    public async Task<IReadOnlyList<CirculationReminderDto>> MarkOverdueAsync(CancellationToken ct)
    {
        var cutoff = DateTime.UtcNow;
        var newlyOverdue = await _db.BorrowRecords.AsNoTracking()
            .Where(x => x.Status == BorrowStatus.Borrowed && x.DueDate != null && x.DueDate < cutoff)
            .Select(x => new CirculationReminderDto(
                x.ReaderId, x.Id, x.BookCopy.BookId, x.BookCopy.Book.Title, x.DueDate))
            .ToListAsync(ct);
        if (newlyOverdue.Count == 0)
            return newlyOverdue;
        await _db.BorrowRecords
            .Where(x => x.Status == BorrowStatus.Borrowed && x.DueDate != null && x.DueDate < cutoff)
            .ExecuteUpdateAsync(set => set.SetProperty(x => x.Status, BorrowStatus.Overdue), ct);
        return newlyOverdue;
    }

    public async Task<CirculationStatsDto> GetStatsAsync(int finePerDay, CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        var overdueCutoff = now;
        var weekStart = CirculationRules.StartOfLibraryWeekUtc(now);
        var lastWeekStart = weekStart.AddDays(-7);
        var dueSoonLimit = now.AddDays(3);

        var loans = await _db.BorrowRecords.AsNoTracking()
            .GroupBy(_ => 1)
            .Select(group => new
            {
                Borrowed = group.Count(x => x.Status == BorrowStatus.Borrowed || x.Status == BorrowStatus.Overdue),
                Returned = group.Count(x => x.Status == BorrowStatus.Returned),
                Overdue = group.Count(x =>
                    x.Status == BorrowStatus.Overdue
                    || (x.Status == BorrowStatus.Borrowed && x.DueDate != null && x.DueDate < overdueCutoff)),
                DueSoon = group.Count(x =>
                    x.Status == BorrowStatus.Borrowed && x.DueDate != null &&
                    x.DueDate >= now && x.DueDate <= dueSoonLimit),
                BorrowedThis = group.Count(x => x.BorrowDate >= weekStart && x.BorrowDate < weekStart.AddDays(7)),
                BorrowedLast = group.Count(x => x.BorrowDate >= lastWeekStart && x.BorrowDate < weekStart),
                ReturnedThis = group.Count(x => x.ReturnDate >= weekStart && x.ReturnDate < weekStart.AddDays(7)),
                ReturnedLast = group.Count(x => x.ReturnDate >= lastWeekStart && x.ReturnDate < weekStart),
                OverdueThis = group.Count(x =>
                    (x.Status == BorrowStatus.Overdue
                     || (x.Status == BorrowStatus.Borrowed && x.DueDate != null && x.DueDate < overdueCutoff))
                    && x.DueDate >= weekStart && x.DueDate < weekStart.AddDays(7)),
                OverdueLast = group.Count(x =>
                    x.DueDate >= lastWeekStart && x.DueDate < weekStart
                    && (x.Status == BorrowStatus.Overdue
                        || (x.Status == BorrowStatus.Borrowed && x.DueDate < overdueCutoff)))
            })
            .SingleOrDefaultAsync(ct);

        // Group mapped statuses first; avoid conditional enum aggregates on PostgreSQL.
        var feeGroups = await _db.Fines.AsNoTracking()
            .GroupBy(x => new { x.Status, IsServiceFee = x.Reason == CirculationRules.BorrowServiceFeeReason
                || x.Reason == CirculationRules.RenewalServiceFeeReason })
            .Select(group => new { group.Key.Status, group.Key.IsServiceFee, Amount = group.Sum(x => x.Amount) })
            .ToListAsync(ct);
        FeeTotalsDto Totals(bool service) => new(
            feeGroups.Where(x => x.IsServiceFee == service && x.Status == FineStatus.Paid).Sum(x => x.Amount),
            feeGroups.Where(x => x.IsServiceFee == service && x.Status == FineStatus.Pending).Sum(x => x.Amount),
            feeGroups.Where(x => x.IsServiceFee == service && x.Status == FineStatus.Waived).Sum(x => x.Amount));
        var pendingFines = _db.Fines.AsNoTracking().Where(x => x.Status == FineStatus.Pending);
        var unpaidThisWeek = await pendingFines.Where(x => x.CreatedAt >= weekStart && x.CreatedAt < weekStart.AddDays(7))
            .SumAsync(x => (decimal?)x.Amount, ct) ?? 0m;
        var unpaidLastWeek = await pendingFines.Where(x => x.CreatedAt >= lastWeekStart && x.CreatedAt < weekStart)
            .SumAsync(x => (decimal?)x.Amount, ct) ?? 0m;

        // Track money actually collected. Keep these as filtered SUM queries so enum
        // conversion and conditional aggregate translation cannot turn paid amounts into zero.
        var paidFines = _db.Fines.AsNoTracking().Where(x => x.Status == FineStatus.Paid);
        var totalPaidFines = await paidFines.SumAsync(x => (decimal?)x.Amount, ct) ?? 0m;
        var totalPaidThisWeek = await paidFines
            .Where(x => x.PaidAt.HasValue && x.PaidAt.Value >= weekStart && x.PaidAt.Value < weekStart.AddDays(7))
            .SumAsync(x => (decimal?)x.Amount, ct) ?? 0m;
        var totalPaidLastWeek = await paidFines
            .Where(x => x.PaidAt.HasValue && x.PaidAt.Value >= lastWeekStart && x.PaidAt.Value < weekStart)
            .SumAsync(x => (decimal?)x.Amount, ct) ?? 0m;

        return new CirculationStatsDto
        {
            Pending = await _db.BorrowRecords.CountAsync(item => item.Status == BorrowStatus.Pending, ct),
            Approved = await _db.BorrowRecords.CountAsync(item => item.Status == BorrowStatus.Approved, ct),
            PendingIncidents = await _db.BookIncidents.CountAsync(item => item.Status == BookIncidentStatus.PendingReview, ct),
            Borrowed = loans?.Borrowed ?? 0,
            BorrowedDelta = (loans?.BorrowedThis ?? 0) - (loans?.BorrowedLast ?? 0),
            Returned = loans?.Returned ?? 0,
            ReturnedDelta = (loans?.ReturnedThis ?? 0) - (loans?.ReturnedLast ?? 0),
            Overdue = loans?.Overdue ?? 0,
            OverdueDelta = (loans?.OverdueThis ?? 0) - (loans?.OverdueLast ?? 0),
            UnpaidFines = feeGroups.Where(x => x.Status == FineStatus.Pending).Sum(x => x.Amount),
            UnpaidFinesDelta = unpaidThisWeek - unpaidLastWeek,
            Penalties = Totals(false),
            ServiceFees = Totals(true),
            TotalFines = totalPaidFines,
            TotalFinesDelta = totalPaidThisWeek - totalPaidLastWeek,
            DueSoon = loans?.DueSoon ?? 0,
            SuggestedFinePerDay = finePerDay
        };
    }

    public async Task<(IReadOnlyList<CirculationLoanDto> Items, int Total)> GetLoansAsync(
        string? search, string? status, DateTime? borrowedFromUtc, DateTime? borrowedBeforeUtc,
        int page, int pageSize, int finePerDay, CancellationToken ct)
    {
        var query = LoanQuery();
        query = ApplyLoanSearch(query, search);
        query = ApplyLoanStatus(query, status);
        if (borrowedFromUtc.HasValue)
            query = query.Where(x => x.BorrowDate >= borrowedFromUtc.Value);
        if (borrowedBeforeUtc.HasValue)
            query = query.Where(x => x.BorrowDate < borrowedBeforeUtc.Value);
        var total = await query.CountAsync(ct);
        var rows = await query
            .OrderBy(x => x.Status == BorrowStatus.Returned ? 1 : 0)
            .ThenByDescending(x => x.Status == BorrowStatus.Rejected ? x.UpdatedAt : x.ReturnDate ?? x.BorrowDate ?? x.CreatedAt)
            .ThenByDescending(x => x.Id)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync(ct);
        return (await MapStaffLoansAsync(rows, finePerDay, ct), total);
    }

    public async Task<CirculationLoanDto?> GetLoanAsync(Guid id, int finePerDay, CancellationToken ct)
    {
        var row = await LoanQuery().FirstOrDefaultAsync(x => x.Id == id, ct);
        if (row is null) return null;
        var mapped = await MapStaffLoansAsync([row], finePerDay, ct);
        return mapped[0];
    }

    public async Task<UserProfile?> FindReaderAsync(string key, CancellationToken ct)
    {
        var trimmed = key.Trim();
        if (Guid.TryParse(trimmed, out var id))
            return await _db.UserProfiles.FirstOrDefaultAsync(x => x.Id == id, ct);

        var lower = trimmed.ToLower();
        return await _db.UserProfiles.FirstOrDefaultAsync(x =>
            x.Email.ToLower() == lower ||
            (x.StudentId != null && x.StudentId.ToLower() == lower) ||
            x.FullName.ToLower() == lower, ct);
    }

    public Task<UserProfile?> FindReaderAccountAsync(Guid readerId, CancellationToken ct)
        => _db.UserProfiles
            .Include(x => x.Role)
            .FirstOrDefaultAsync(x => x.Id == readerId && !x.IsDeleted && x.Role.Name == "Reader", ct);

    public async Task<IReadOnlyList<CirculationReaderOptionDto>> SearchReaderOptionsAsync(
        string search, int limit, CancellationToken ct)
    {
        var query = VietnameseText.Fold(search);
        if (string.IsNullOrWhiteSpace(query)) return [];
        return await _db.UserProfiles.AsNoTracking()
            .Where(x => !x.IsDeleted && x.Role.Name == "Reader"
                && (AppDbContext.Unaccent(x.FullName.ToLower()).Contains(query)
                    || (x.StudentId != null && AppDbContext.Unaccent(x.StudentId.ToLower()).Contains(query))
                    || AppDbContext.Unaccent(x.Email.ToLower()).Contains(query)))
            .OrderBy(x => x.FullName)
            .Take(Math.Clamp(limit, 1, 15))
            .Select(x => new CirculationReaderOptionDto(x.Id, x.FullName, x.StudentId, x.Email))
            .ToListAsync(ct);
    }

    public async Task<IReadOnlyList<CirculationBookOptionDto>> SearchBookOptionsAsync(
        string search, int limit, CancellationToken ct)
    {
        var query = VietnameseText.Fold(search);
        if (string.IsNullOrWhiteSpace(query)) return [];
        var lower = search.Trim().ToLowerInvariant();
        return await _db.Books.AsNoTracking()
            .Where(x => !x.IsDeleted
                && (AppDbContext.Unaccent(x.Title.ToLower()).Contains(query)
                    || x.Code.ToLower().Contains(query)
                    || (x.Isbn != null && x.Isbn.ToLower().Contains(query))
                    || x.Copies.Any(copy => !copy.IsDeleted && copy.Barcode.ToLower().Contains(lower))))
            .OrderBy(x => x.Title)
            .Take(Math.Clamp(limit, 1, 15))
            .Select(x => new CirculationBookOptionDto(
                x.Id,
                x.Title,
                x.Code,
                x.Copies.Count(c =>
                    !c.IsDeleted
                    && c.Location != null
                    && c.IsAvailable
                    && c.Condition != BookCondition.Damaged
                    && c.Condition != BookCondition.Lost),
                x.Copies.Where(c =>
                        !c.IsDeleted
                        && c.Location != null
                        && c.IsAvailable
                        && c.Condition != BookCondition.Damaged
                        && c.Condition != BookCondition.Lost)
                    .Select(c => c.Barcode)
                    .FirstOrDefault(),
                x.CoverImageUrl,
                x.Copies.Count(c =>
                    !c.IsDeleted
                    && c.Location != null
                    && c.IsAvailable
                    && c.Condition != BookCondition.Damaged
                    && c.Condition != BookCondition.Lost) == 0
                && x.Copies.Any(c =>
                    !c.IsDeleted
                    && c.Condition != BookCondition.Damaged
                    && c.Condition != BookCondition.Lost
                    && (c.Location != null
                        || _db.BorrowRecords.Any(loan =>
                            loan.BookCopyId == c.Id
                            && (loan.Status == BorrowStatus.Pending
                                || loan.Status == BorrowStatus.Approved
                                || loan.Status == BorrowStatus.Borrowed
                                || loan.Status == BorrowStatus.Overdue))))))
            .ToListAsync(ct);
    }

    public Task<BookCopy?> FindCopyByBarcodeAsync(string barcode, CancellationToken ct)
        => _db.BookCopies
            .Include(x => x.Book).ThenInclude(x => x.Categories)
            .FirstOrDefaultAsync(x => x.Barcode == barcode, ct);

    public Task<BookCopy?> FindAvailableCopyForBookAsync(Guid bookId, CancellationToken ct)
        => _db.BookCopies
            .Include(copy => copy.Book).ThenInclude(book => book.Categories)
            .Where(copy => copy.BookId == bookId
                && copy.Book != null
                && !copy.Book.IsDeleted
                && copy.IsAvailable
                && copy.Location != null
                && copy.Condition != BookCondition.Damaged
                && copy.Condition != BookCondition.Lost
                && !_db.BorrowRecords.Any(loan =>
                    loan.BookCopyId == copy.Id
                    && (loan.Status == BorrowStatus.Approved
                        || loan.Status == BorrowStatus.Borrowed
                        || loan.Status == BorrowStatus.Overdue)))
            .OrderBy(copy => copy.Barcode)
            .FirstOrDefaultAsync(ct);

    public Task<bool> HasActiveLoanAsync(Guid copyId, Guid? exceptLoanId, CancellationToken ct)
    {
        var query = _db.BorrowRecords.Where(x =>
            x.BookCopyId == copyId &&
            (x.Status == BorrowStatus.Borrowed
             || x.Status == BorrowStatus.Overdue
             || x.Status == BorrowStatus.Approved));
        if (exceptLoanId.HasValue)
            query = query.Where(x => x.Id != exceptLoanId.Value);
        return query.AnyAsync(ct);
    }

    public Task<int> CountActiveLoansAsync(Guid readerId, Guid? exceptLoanId, CancellationToken ct)
    {
        var query = _db.BorrowRecords.Where(x =>
            x.ReaderId == readerId &&
            (x.Status == BorrowStatus.Borrowed
             || x.Status == BorrowStatus.Overdue
             || x.Status == BorrowStatus.Approved
             || x.Status == BorrowStatus.Pending));
        if (exceptLoanId.HasValue)
            query = query.Where(x => x.Id != exceptLoanId.Value);
        return query.CountAsync(ct);
    }

    public Task<bool> HasOverdueLoansAsync(Guid readerId, DateTime asOfUtc, CancellationToken ct)
    {
        var overdueStart = asOfUtc;
        return _db.BorrowRecords.AnyAsync(x =>
            x.ReaderId == readerId &&
            (x.Status == BorrowStatus.Overdue
             || (x.Status == BorrowStatus.Borrowed && x.DueDate.HasValue && x.DueDate.Value < overdueStart)), ct);
    }

    public Task LockBorrowReaderAsync(Guid readerId, CancellationToken ct)
        => _db.Database.ExecuteSqlInterpolatedAsync(
            $"SELECT pg_advisory_xact_lock(hashtext({readerId.ToString()})::bigint)", ct);

    public Task LockPickupSlotAsync(DateTime pickupAtUtc, CancellationToken ct)
        => _db.Database.ExecuteSqlInterpolatedAsync(
            $"SELECT pg_advisory_xact_lock(hashtext({"pickup:" + pickupAtUtc.ToUniversalTime().ToString("O")})::bigint)", ct);

    public Task<int> CountPickupRequestsAsync(DateTime pickupAtUtc, CancellationToken ct)
        => _db.BorrowRecords.CountAsync(x => x.PickupAt == pickupAtUtc
            && (x.Status == BorrowStatus.Pending || x.Status == BorrowStatus.Approved), ct);

    public async Task<IReadOnlyDictionary<DateTime, int>> GetPickupRequestCountsAsync(
        IReadOnlyList<DateTime> pickupTimesUtc, CancellationToken ct)
    {
        // Use the instance List.Contains method for stable EF parameter extraction.
        var times = pickupTimesUtc.Distinct().ToList();
        if (times.Count == 0) return new Dictionary<DateTime, int>();

        var counts = new Dictionary<DateTime, int>();
        foreach (var pickupAtUtc in times)
        {
            var count = await _db.BorrowRecords.AsNoTracking()
                .CountAsync(x => x.PickupAt == pickupAtUtc
                    && (x.Status == BorrowStatus.Pending || x.Status == BorrowStatus.Approved), ct);
            counts[pickupAtUtc] = count;
        }

        return counts;
    }

    public Task LockReservationBookAsync(Guid bookId, CancellationToken ct)
        => _db.Database.ExecuteSqlInterpolatedAsync(
            $"SELECT pg_advisory_xact_lock(hashtext({"reservation:" + bookId})::bigint)", ct);

    public Task<string?> GetBookTitleAsync(Guid bookId, CancellationToken ct)
        => _db.Books.Where(x => x.Id == bookId).Select(x => x.Title).FirstOrDefaultAsync(ct);

    public Task<bool> HasActiveLoanForBookAsync(Guid readerId, Guid bookId, CancellationToken ct)
        => _db.BorrowRecords.AnyAsync(x =>
            x.ReaderId == readerId &&
            x.BookCopy.BookId == bookId &&
            (x.Status == BorrowStatus.Pending || x.Status == BorrowStatus.Approved
             || x.Status == BorrowStatus.Borrowed || x.Status == BorrowStatus.Overdue), ct);

    public Task<bool> HasOtherBorrowRequestAsync(Guid copyId, Guid exceptLoanId, CancellationToken ct)
        => _db.BorrowRecords.AnyAsync(x =>
            x.BookCopyId == copyId && x.Id != exceptLoanId &&
            (x.Status == BorrowStatus.Pending || x.Status == BorrowStatus.Approved), ct);

    public async Task<IReadOnlyList<Guid>> GetExpiredPickupRequestIdsAsync(
        DateTime expiredBeforeUtc, int limit, CancellationToken ct)
    {
        if (limit <= 0) return Array.Empty<Guid>();

        var zone = TimeZoneInfo.FindSystemTimeZoneById(
            OperatingSystem.IsWindows() ? "SE Asia Standard Time" : "Asia/Ho_Chi_Minh");
        var utcCutoff = new DateTimeOffset(DateTime.SpecifyKind(expiredBeforeUtc, DateTimeKind.Utc));
        var localCutoff = TimeZoneInfo.ConvertTime(utcCutoff, zone).DateTime.AddMinutes(-30);
        var date = localCutoff.Date;
        var latestExpiredPickupAtLocal = localCutoff.TimeOfDay >= TimeSpan.FromHours(17)
            ? date.AddHours(13)
            : localCutoff.TimeOfDay >= TimeSpan.FromHours(12)
                ? date.AddHours(8)
                : date.AddDays(-1).AddHours(13);
        var latestExpiredPickupAt = TimeZoneInfo.ConvertTimeToUtc(latestExpiredPickupAtLocal, zone);

        return await _db.BorrowRecords.AsNoTracking()
            .Where(x => x.PickupAt.HasValue && x.PickupAt.Value <= latestExpiredPickupAt
                && (x.Status == BorrowStatus.Pending || x.Status == BorrowStatus.Approved))
            .OrderBy(x => x.PickupAt)
            .Select(x => x.Id)
            .Take(limit)
            .ToListAsync(ct);
    }

    public Task LockBorrowRequestAsync(Guid loanId, CancellationToken ct)
        => _db.Database.ExecuteSqlInterpolatedAsync(
            $"SELECT id FROM borrow_records WHERE id = {loanId} FOR UPDATE", ct);

    public async Task ReloadTrackedLoanAsync(Guid loanId, CancellationToken ct)
    {
        var loan = await _db.BorrowRecords.FirstOrDefaultAsync(x => x.Id == loanId, ct);
        if (loan is not null)
            await _db.Entry(loan).ReloadAsync(ct);
    }

    public Task<bool> HasUnpaidFinesAsync(Guid readerId, CancellationToken ct, Guid? exceptBorrowRecordId = null)
        => _db.Fines.AnyAsync(x => x.ReaderId == readerId && x.Status == FineStatus.Pending
            && (!exceptBorrowRecordId.HasValue || x.BorrowRecordId != exceptBorrowRecordId.Value), ct);

    public async Task AddLoanAsync(BorrowRecord loan, CancellationToken ct)
        => await _db.BorrowRecords.AddAsync(loan, ct);

    public Task<BorrowRecord?> GetTrackedLoanAsync(Guid id, CancellationToken ct)
        => _db.BorrowRecords
            .Include(x => x.BookCopy).ThenInclude(x => x.Book).ThenInclude(x => x.Categories)
            .FirstOrDefaultAsync(x => x.Id == id, ct);

    public Task<BorrowRecord?> FindActiveLoanByBarcodeAsync(string barcode, CancellationToken ct)
        => _db.BorrowRecords
            .Include(x => x.BookCopy).ThenInclude(x => x.Book).ThenInclude(x => x.Categories)
            .Where(x => x.BookCopy.Barcode == barcode &&
                        (x.Status == BorrowStatus.Borrowed || x.Status == BorrowStatus.Overdue))
            .OrderByDescending(x => x.BorrowDate)
            .FirstOrDefaultAsync(ct);

    public async Task NotifyShelfRestockIfNeededAsync(Guid bookId, string? title, CancellationToken ct)
    {
        await _db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtext({"shelf-restock:" + bookId})::bigint)", ct);
        var onShelf = await _db.BookCopies.CountAsync(copy => copy.BookId == bookId && !copy.IsDeleted && copy.IsAvailable
            && copy.Location != null && copy.Condition != BookCondition.Damaged && copy.Condition != BookCondition.Lost, ct);
        if (onShelf > 0) return;
        var inWarehouse = await _db.BookCopies.CountAsync(copy => copy.BookId == bookId && !copy.IsDeleted && copy.IsAvailable
            && copy.Location == null && copy.Condition != BookCondition.Damaged && copy.Condition != BookCondition.Lost, ct);
        if (inWarehouse == 0) return;
        var now = DateTime.UtcNow;
        var key = System.Text.Json.JsonSerializer.Serialize(new { bookId });
        if (await _db.Notifications.AnyAsync(notification => notification.Type == "shelf_restock"
            && notification.CreatedAt >= now.AddHours(-24) && notification.Metadata != null && EF.Functions.JsonContains(notification.Metadata, key), ct)) return;
        var librarianIds = await _db.UserProfiles.Where(user => !user.IsDeleted && user.IsActive && user.Role.Name == "Librarian")
            .Select(user => user.Id).ToListAsync(ct);
        foreach (var librarianId in librarianIds)
            _db.Notifications.Add(new Notification
            {
                UserId = librarianId,
                Title = "Cần bổ sung sách lên kệ",
                Message = $"Kệ hiện không còn bản sẵn sàng của “{title ?? "đầu sách"}”; kho còn {inWarehouse} bản sao. Hãy điều chuyển lên kệ.",
                Type = "shelf_restock",
                Metadata = System.Text.Json.JsonSerializer.Serialize(new { bookId, warehouseCopies = inWarehouse })
            });
    }

    public async Task<IReadOnlyList<CirculationLoanDto>> GetOverdueAsync(int finePerDay, CancellationToken ct)
    {
        var cutoff = DateTime.UtcNow;
        var rows = await LoanQuery()
            .Where(x => x.Status == BorrowStatus.Overdue
                        || (x.Status == BorrowStatus.Borrowed && x.DueDate != null && x.DueDate < cutoff))
            .OrderBy(x => x.DueDate)
            .ToListAsync(ct);
        return await MapStaffLoansAsync(rows, finePerDay, ct);
    }

    public async Task<IReadOnlyList<CirculationFineDto>> GetFinesAsync(string? search, string? status, CancellationToken ct, DateTime? from = null, DateTime? to = null, string? feeType = null)
    {
        var query = _db.Fines.AsNoTracking()
            .Include(x => x.Reader)
            .Include(x => x.Payments)
            .Include(x => x.BorrowRecord).ThenInclude(x => x.BookCopy).ThenInclude(x => x.Book)
            .AsQueryable();

        if (feeType == "ServiceFee")
            query = query.Where(x => x.Reason == CirculationRules.BorrowServiceFeeReason || x.Reason == CirculationRules.RenewalServiceFeeReason);
        else if (feeType == "Penalty")
            query = query.Where(x => x.Reason != CirculationRules.BorrowServiceFeeReason && x.Reason != CirculationRules.RenewalServiceFeeReason);

        if (!string.IsNullOrWhiteSpace(search))
        {
            var q = VietnameseText.Fold(search);
            query = query.Where(x =>
                AppDbContext.Unaccent(x.Reader.FullName.ToLower()).Contains(q) ||
                x.BorrowRecord.BookCopy.Barcode.ToLower().Contains(q) ||
                AppDbContext.Unaccent(x.BorrowRecord.BookCopy.Book.Title.ToLower()).Contains(q));
        }

        if (!string.IsNullOrWhiteSpace(status) && Enum.TryParse<FineStatus>(status, true, out var parsed))
        {
            query = parsed switch
            {
                FineStatus.Pending => query.Where(x => x.Status == FineStatus.Pending),
                FineStatus.Paid => query.Where(x => x.Status == FineStatus.Paid),
                FineStatus.Waived => query.Where(x => x.Status == FineStatus.Waived),
                _ => query
            };
        }

        if (from.HasValue)
        {
            var start = CirculationRules.StartOfLibraryDateUtc(DateOnly.FromDateTime(from.Value));
            query = query.Where(x => (x.PaidAt ?? x.CreatedAt) >= start);
        }
        if (to.HasValue)
        {
            var endExclusive = CirculationRules.StartOfLibraryDateUtc(DateOnly.FromDateTime(to.Value).AddDays(1));
            query = query.Where(x => (x.PaidAt ?? x.CreatedAt) < endExclusive);
        }

        var rows = await query.OrderByDescending(x => x.CreatedAt).Take(100).ToListAsync(ct);
        return rows.Select(MapFine).ToList();
    }

    public Task<bool> HasOpenFineAsync(Guid borrowRecordId, CancellationToken ct)
        => _db.Fines.AnyAsync(x => x.BorrowRecordId == borrowRecordId && x.Status == FineStatus.Pending, ct);

    public Task<bool> HasOverdueFineAsync(Guid borrowRecordId, CancellationToken ct)
        => _db.Fines.AnyAsync(x =>
            x.BorrowRecordId == borrowRecordId &&
            x.Reason.StartsWith(CirculationRules.OverdueReasonPrefix), ct);

    public Task<Fine?> GetOverdueFineAsync(Guid borrowRecordId, CancellationToken ct)
        => _db.Fines.Where(x => x.BorrowRecordId == borrowRecordId && x.Reason.StartsWith(CirculationRules.OverdueReasonPrefix))
            .OrderBy(x => x.CreatedAt).FirstOrDefaultAsync(ct);

    public Task<bool> HasCompensationFineAsync(Guid borrowRecordId, CancellationToken ct)
        => _db.Fines.AnyAsync(x =>
            x.BorrowRecordId == borrowRecordId &&
            (x.Reason.StartsWith(CirculationRules.CompensationLostPrefix)
             || x.Reason.StartsWith(CirculationRules.CompensationDamagePrefix)), ct);

    public Task<bool> HasOpenIncidentAsync(Guid borrowRecordId, CancellationToken ct)
        => _db.BookIncidents.AnyAsync(x =>
            x.BorrowRecordId == borrowRecordId &&
            (x.Status == BookIncidentStatus.PendingReview
             || x.Status == BookIncidentStatus.CompensationPending), ct);

    public Task<Guid?> GetOpenIncidentIdAsync(Guid borrowRecordId, CancellationToken ct)
        => _db.BookIncidents
            .Where(x => x.BorrowRecordId == borrowRecordId &&
                (x.Status == BookIncidentStatus.PendingReview || x.Status == BookIncidentStatus.CompensationPending))
            .Select(x => (Guid?)x.Id)
            .FirstOrDefaultAsync(ct);

    public async Task AddIncidentAsync(BookIncident incident, CancellationToken ct)
        => await _db.BookIncidents.AddAsync(incident, ct);

    public Task<BookIncident?> GetTrackedIncidentAsync(Guid id, CancellationToken ct)
        => _db.BookIncidents
            .Include(x => x.BookCopy).ThenInclude(x => x.Book)
            .Include(x => x.BorrowRecord)
            .Include(x => x.CompensationFine)
            .Include(x => x.OverdueFine)
            .FirstOrDefaultAsync(x => x.Id == id, ct);

    public Task<BookIncident?> FindIncidentByFineIdAsync(Guid fineId, CancellationToken ct)
        => _db.BookIncidents
            .Include(x => x.CompensationFine)
            .Include(x => x.OverdueFine)
            .FirstOrDefaultAsync(x => x.CompensationFineId == fineId || x.OverdueFineId == fineId, ct);

    public async Task<IReadOnlyList<CirculationIncidentDto>> GetIncidentsAsync(int finePerDay, CancellationToken ct)
    {
        var rows = await IncidentQuery()
            .OrderByDescending(x => x.CreatedAt)
            .Take(50)
            .ToListAsync(ct);
        return await MapIncidentsAsync(rows, finePerDay, ct);
    }

    public async Task<CirculationIncidentDto?> GetIncidentDtoAsync(Guid id, int finePerDay, CancellationToken ct)
    {
        var row = await IncidentQuery().FirstOrDefaultAsync(x => x.Id == id, ct);
        return row is null ? null : (await MapIncidentsAsync([row], finePerDay, ct))[0];
    }

    public async Task LockIncidentAsync(Guid id, CancellationToken ct)
    {
        await _db.BookIncidents.FromSqlInterpolated($"SELECT * FROM book_incidents WHERE id = {id} AND is_deleted = FALSE FOR UPDATE").ToListAsync(ct);
        var incident = _db.BookIncidents.Local.FirstOrDefault(item => item.Id == id);
        if (incident is not null) await _db.Entry(incident).ReloadAsync(ct);
    }

    public async Task<CopyCirculationHistoryDto> GetCopyHistoryAsync(Guid copyId, int finePerDay, CancellationToken ct)
    {
        var rows = await LoanQuery().Where(item => item.BookCopyId == copyId)
            .OrderByDescending(item => item.CreatedAt).Take(20).ToListAsync(ct);
        var incidents = await IncidentQuery().Where(item => item.BookCopyId == copyId)
            .OrderByDescending(item => item.CreatedAt).Take(20).ToListAsync(ct);
        return new(await MapLoansAsync(rows, finePerDay, ct), await MapIncidentsAsync(incidents, finePerDay, ct));
    }

    public async Task<StaffLoanDetailDto?> GetLoanDetailAsync(Guid id, int finePerDay, CancellationToken ct)
    {
        var loan = await GetLoanAsync(id, finePerDay, ct);
        if (loan is null) return null;
        var incidents = await IncidentQuery().Where(item => item.BorrowRecordId == id).OrderByDescending(item => item.CreatedAt).ToListAsync(ct);
        var fines = await _db.Fines.AsNoTracking().Include(item => item.Reader).Include(item => item.Payments)
            .Include(item => item.BorrowRecord).ThenInclude(item => item.BookCopy).ThenInclude(item => item.Book)
            .Where(item => item.BorrowRecordId == id).OrderByDescending(item => item.CreatedAt).ToListAsync(ct);
        return new(loan, await MapIncidentsAsync(incidents, finePerDay, ct), fines.Select(MapFine).ToList());
    }

    public async Task<IReadOnlyList<CirculationFineDto>> GetFinesForReaderAsync(Guid readerId, CancellationToken ct)
    {
        var rows = await _db.Fines.AsNoTracking()
            .Include(x => x.Reader)
            .Include(x => x.Payments)
            .Include(x => x.BorrowRecord).ThenInclude(x => x.BookCopy).ThenInclude(x => x.Book)
            .Where(x => x.ReaderId == readerId)
            .OrderByDescending(x => x.CreatedAt)
            .Take(100)
            .ToListAsync(ct);
        return rows.Select(MapFine).ToList();
    }

    public async Task<(IReadOnlyList<CirculationLoanDto> Items, int Total)> GetLoansForReaderAsync(
        Guid readerId, int page, int pageSize, CirculationSettings settings, CancellationToken ct)
    {
        var query = LoanQuery().Where(x => x.ReaderId == readerId);
        var total = await query.CountAsync(ct);
        var rows = await query
            .OrderByDescending(x => x.Status == BorrowStatus.Rejected ? x.UpdatedAt : x.ReturnDate ?? x.BorrowDate ?? x.CreatedAt)
            .ThenByDescending(x => x.Id)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync(ct);
        return (await MapReaderLoansAsync(rows, readerId, settings, ct), total);
    }

    public async Task<CirculationLoanDto?> GetLoanForReaderAsync(Guid readerId, Guid id, CirculationSettings settings, CancellationToken ct)
    {
        var row = await LoanQuery().FirstOrDefaultAsync(x => x.ReaderId == readerId && x.Id == id, ct);
        if (row is null) return null;
        return (await MapReaderLoansAsync([row], readerId, settings, ct))[0];
    }

    private async Task<IReadOnlyList<CirculationLoanDto>> MapReaderLoansAsync(
        List<BorrowRecord> rows, Guid readerId, CirculationSettings settings, CancellationToken ct)
    {
        var loans = (await MapLoansAsync(rows, settings.FinePerDay, ct)).ToList();
        if (loans.Count == 0)
            return loans;

        var now = DateTime.UtcNow;
        var hasUnpaidFines = settings.RestrictIfUnpaid
            && await HasUnpaidFinesAsync(readerId, ct);
        var reservedBookIds = new HashSet<Guid>();
        if (settings.BlockRenewIfReserved)
        {
            var activeBookIds = rows
                .Where(x => x.Status is BorrowStatus.Borrowed or BorrowStatus.Overdue)
                .Select(x => x.BookCopy.BookId)
                .Distinct()
                .ToList();
            if (activeBookIds.Count > 0)
            {
                var bookIdList = activeBookIds.ToList();
                var rowsForBooks = await _db.Reservations.AsNoTracking()
                    .Where(x => bookIdList.Contains(x.BookId) && x.ReaderId != readerId)
                    .Select(x => new { x.BookId, x.Status, x.ExpiresAt })
                    .ToListAsync(ct);
                reservedBookIds = rowsForBooks
                    .Where(x => CirculationRules.IsUnexpiredReadyHold(x.Status, x.ExpiresAt, now)
                        || x.Status == CirculationRules.ReservationPending)
                    .Select(x => x.BookId)
                    .ToHashSet();
            }
        }

        for (var index = 0; index < rows.Count; index++)
        {
            var row = rows[index];
            var isRenewableStatus = row.Status is BorrowStatus.Borrowed or BorrowStatus.Overdue;
            var unavailableReason = isRenewableStatus
                ? CirculationRules.ValidateRenewal(
                    settings,
                    row.RenewalCount,
                    row.DueDate,
                    now,
                    byLibrarian: false,
                    CirculationRules.IsPastDue(row.DueDate, now),
                    reservedBookIds.Contains(row.BookCopy.BookId),
                    CirculationRules.IsTextbook(row.BookCopy.Book.Categories?.Select(x => x.Name)),
                    hasUnpaidFines)
                : "Chỉ có thể gia hạn phiếu đang mượn.";
            loans[index] = loans[index] with
            {
                CanRenew = unavailableReason is null,
                RenewalUnavailableReason = unavailableReason
            };
        }

        return loans;
    }

    public async Task<CirculationFineDto?> GetFineDtoAsync(Guid id, CancellationToken ct)
    {
        var row = await _db.Fines.AsNoTracking()
            .Include(x => x.Reader)
            .Include(x => x.Payments)
            .Include(x => x.BorrowRecord).ThenInclude(x => x.BookCopy).ThenInclude(x => x.Book)
            .FirstOrDefaultAsync(x => x.Id == id, ct);
        return row is null ? null : MapFine(row);
    }

    public async Task AddFineAsync(Fine fine, CancellationToken ct)
        => await _db.Fines.AddAsync(fine, ct);

    public Task<Fine?> GetTrackedFineAsync(Guid id, CancellationToken ct)
        => _db.Fines.FirstOrDefaultAsync(x => x.Id == id, ct);

    public async Task LockFineAsync(Guid id, CancellationToken ct)
    {
        var fine = await _db.Fines
            .FromSqlInterpolated($"SELECT * FROM fines WHERE id = {id} FOR UPDATE")
            .IgnoreQueryFilters()
            .FirstOrDefaultAsync(ct);
        // The return workflow may already track this fine before waiting for its lock.
        if (fine is not null)
            await _db.Entry(fine).ReloadAsync(ct);
    }

    public Task<FinePayment?> GetPendingPayOSPaymentAsync(Guid fineId, CancellationToken ct)
        => _db.FinePayments.FirstOrDefaultAsync(payment =>
            payment.FineId == fineId &&
            payment.Method == "PayOS" &&
            payment.Status == FinePaymentStatus.Pending, ct);

    public Task<Guid?> GetFineIdForPaymentOrderAsync(long orderCode, CancellationToken ct)
        => _db.FinePayments.AsNoTracking()
            .Where(payment => payment.OrderCode == orderCode)
            .Select(payment => (Guid?)payment.FineId)
            .FirstOrDefaultAsync(ct);

    public Task<FinePayment?> GetTrackedFinePaymentByOrderCodeAsync(long orderCode, CancellationToken ct)
        => _db.FinePayments.Include(payment => payment.Fine)
            .FirstOrDefaultAsync(payment => payment.OrderCode == orderCode, ct);

    public async Task AddFinePaymentAsync(FinePayment payment, CancellationToken ct)
        => await _db.FinePayments.AddAsync(payment, ct);

    public async Task<IReadOnlyList<CirculationLoanDto>> GetPendingAsync(int finePerDay, CancellationToken ct)
    {
        var rows = await LoanQuery()
            .Where(x => x.Status == BorrowStatus.Pending || x.Status == BorrowStatus.Approved)
            .OrderBy(x => x.PickupAt ?? x.CreatedAt)
            .ToListAsync(ct);
        return await MapLoansAsync(rows, finePerDay, ct);
    }

    public Task<IReadOnlyList<CirculationReservationDto>> GetReservationsAsync(CancellationToken ct)
        => MapReservationsAsync(
            _db.Reservations.AsNoTracking()
                .Include(x => x.Reader)
                .Include(x => x.Book)
                .Where(x => x.Status == CirculationRules.ReservationPending || x.Status == CirculationRules.ReservationReady)
                .OrderBy(x => x.ReservedAt),
            ct);

    public Task<IReadOnlyList<CirculationReservationDto>> GetReservationsForReaderAsync(Guid readerId, CancellationToken ct)
        => MapReservationsAsync(
            _db.Reservations.AsNoTracking()
                .Include(x => x.Reader)
                .Include(x => x.Book)
                .Where(x => x.ReaderId == readerId)
                .OrderByDescending(x => x.ReservedAt)
                .ThenByDescending(x => x.Id),
            ct);

    public Task<Reservation?> GetTrackedReservationAsync(Guid id, CancellationToken ct)
        => _db.Reservations.Include(x => x.Book).FirstOrDefaultAsync(x => x.Id == id, ct);

    public Task<bool> HasOpenReservationAsync(Guid readerId, Guid bookId, CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        return _db.Reservations.AnyAsync(x =>
            x.ReaderId == readerId &&
            x.BookId == bookId &&
            (x.Status == CirculationRules.ReservationPending
             || (x.Status == CirculationRules.ReservationReady && (x.ExpiresAt == null || x.ExpiresAt >= now))), ct);
    }

    public Task<bool> HasOtherReservationAsync(Guid bookId, Guid readerId, CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        return _db.Reservations.AnyAsync(x =>
            x.BookId == bookId &&
            x.ReaderId != readerId &&
            (x.Status == CirculationRules.ReservationPending
             || (x.Status == CirculationRules.ReservationReady && (x.ExpiresAt == null || x.ExpiresAt >= now))), ct);
    }

    public Task<Reservation?> FindOpenReservationAsync(Guid readerId, Guid bookId, CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        return _db.Reservations.FirstOrDefaultAsync(x =>
            x.ReaderId == readerId &&
            x.BookId == bookId &&
            (x.Status == CirculationRules.ReservationPending
             || (x.Status == CirculationRules.ReservationReady && (x.ExpiresAt == null || x.ExpiresAt >= now))), ct);
    }

    public async Task<IReadOnlyList<ExpiredReservationDto>> ExpireReadyReservationsAsync(CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        var expired = await _db.Reservations.AsNoTracking()
            .Where(x => x.Status == CirculationRules.ReservationReady && x.ExpiresAt != null && x.ExpiresAt < now)
            .Select(x => new ExpiredReservationDto(x.Id, x.ReaderId, x.BookId, x.Book.Title, x.ExpiresAt))
            .ToListAsync(ct);
        if (expired.Count == 0)
            return expired;
        await _db.Reservations
            .Where(x => x.Status == CirculationRules.ReservationReady && x.ExpiresAt != null && x.ExpiresAt < now)
            .ExecuteUpdateAsync(set => set
                .SetProperty(x => x.Status, CirculationRules.ReservationExpired)
                .SetProperty(x => x.UpdatedAt, now), ct);
        return expired;
    }

    public async Task<Reservation?> ReadyNextReservationAsync(Guid bookId, int pickupHours, CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        var expires = now.AddHours(Math.Max(1, pickupHours));
        var claimedId = await ClaimNextPendingReservationIdAsync(bookId, expires, now, ct, reservationId: null);
        if (claimedId is null)
            return null;

        var tracked = _db.Reservations.Local.FirstOrDefault(x => x.Id == claimedId.Value);
        if (tracked != null)
        {
            tracked.Status = CirculationRules.ReservationReady;
            tracked.ExpiresAt = expires;
            tracked.UpdatedAt = now;
        }

        return await _db.Reservations
            .Include(x => x.Reader)
            .Include(x => x.Book)
            .FirstOrDefaultAsync(x => x.Id == claimedId.Value, ct);
    }

    public async Task<Reservation?> InviteReadyReservationAsync(
        Guid reservationId, Guid bookId, int pickupHours, CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        var expires = now.AddHours(Math.Max(1, pickupHours));
        var claimedId = await ClaimNextPendingReservationIdAsync(bookId, expires, now, ct, reservationId);
        if (claimedId is null)
            return null;

        var tracked = _db.Reservations.Local.FirstOrDefault(x => x.Id == claimedId.Value);
        if (tracked != null)
        {
            tracked.Status = CirculationRules.ReservationReady;
            tracked.ExpiresAt = expires;
            tracked.UpdatedAt = now;
        }

        return await _db.Reservations
            .Include(x => x.Reader)
            .Include(x => x.Book)
            .FirstOrDefaultAsync(x => x.Id == claimedId.Value, ct);
    }

    public Task<int> CountReadyReservationsAsync(Guid bookId, Guid exceptReaderId, CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        return _db.Reservations.CountAsync(x =>
            x.BookId == bookId &&
            x.ReaderId != exceptReaderId &&
            x.Status == CirculationRules.ReservationReady &&
            (x.ExpiresAt == null || x.ExpiresAt >= now), ct);
    }

    public Task<int> CountAvailableCopiesAsync(Guid bookId, CancellationToken ct)
        => _db.BookCopies.CountAsync(x =>
            x.BookId == bookId &&
            x.Location != null &&
            x.IsAvailable &&
            x.Condition != BookCondition.Damaged &&
            x.Condition != BookCondition.Lost, ct);

    public Task<int> CountCirculatingCopiesAsync(Guid bookId, CancellationToken ct)
        => _db.BookCopies.CountAsync(x =>
            x.BookId == bookId &&
            x.Condition != BookCondition.Damaged &&
            x.Condition != BookCondition.Lost &&
            (x.Location != null
             || _db.BorrowRecords.Any(loan =>
                 loan.BookCopyId == x.Id
                 && (loan.Status == BorrowStatus.Pending
                     || loan.Status == BorrowStatus.Approved
                     || loan.Status == BorrowStatus.Borrowed
                     || loan.Status == BorrowStatus.Overdue))), ct);

    public async Task AddReservationAsync(Reservation reservation, CancellationToken ct)
        => await _db.Reservations.AddAsync(reservation, ct);

    public async Task<IReadOnlyList<CirculationActivityDto>> GetRecentActivityAsync(CancellationToken ct)
    {
        var rows = await _db.BorrowRecords.AsNoTracking()
            .Include(x => x.Reader)
            .Include(x => x.BookCopy)
            .Where(x => x.Status == BorrowStatus.Borrowed || x.Status == BorrowStatus.Returned)
            .OrderByDescending(x => x.ReturnDate ?? x.BorrowDate ?? x.CreatedAt)
            .Take(8)
            .ToListAsync(ct);

        return rows.Select(x => new CirculationActivityDto
        {
            Id = x.Id,
            At = x.ReturnDate ?? x.BorrowDate ?? x.CreatedAt,
            Kind = x.Status == BorrowStatus.Returned ? "Returned" : "Borrowed",
            Barcode = x.BookCopy.Barcode,
            ReaderName = x.Reader.FullName
        }).ToList();
    }

    public async Task<IReadOnlyList<CirculationCopyIssueDto>> GetCopyIssuesAsync(CancellationToken ct)
    {
        var rows = await IncidentQuery()
            .OrderByDescending(x => x.CreatedAt)
            .Take(20)
            .ToListAsync(ct);

        return rows.Select(x => new CirculationCopyIssueDto
        {
            IncidentId = x.Id,
            Barcode = x.BookCopy.Barcode,
            BookTitle = x.BookCopy.Book.Title,
            Type = x.Kind == BookIncidentKind.Lost ? "Thất lạc" : "Hư hỏng",
            ReaderName = x.Reader.FullName,
            Status = x.Status.ToString()
        }).ToList();
    }

    public async Task<CirculationSettings> GetSettingsAsync(CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        var requiredTypes = new List<PolicyRuleType>
        {
            PolicyRuleType.BorrowLimit,
            PolicyRuleType.BorrowDuration,
            PolicyRuleType.Renewal,
            PolicyRuleType.FineFee,
            PolicyRuleType.Reservation,
            PolicyRuleType.CategoryOverride
        };
        var policies = await _db.PolicyRules.AsNoTracking()
            .Include(x => x.Parameters)
            .Where(x => requiredTypes.Contains(x.PolicyType) && x.Status == PolicyRuleStatus.Active
                && (x.EffectiveFrom == null || x.EffectiveFrom <= now)
                && (x.EffectiveTo == null || x.EffectiveTo >= now))
            .OrderByDescending(x => x.Priority)
            .ToListAsync(ct);
        var parameters = policies
            .GroupBy(x => x.PolicyType)
            .ToDictionary(
                group => group.Key,
                group =>
                {
                    var rule = group.First();
                    return rule.Parameters
                        .GroupBy(x => x.ParamKey, StringComparer.OrdinalIgnoreCase)
                        .ToDictionary(values => values.Key, values => values.First().ParamValue, StringComparer.OrdinalIgnoreCase);
                });
        var empty = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        var limit = parameters.GetValueOrDefault(PolicyRuleType.BorrowLimit) ?? empty;
        var duration = parameters.GetValueOrDefault(PolicyRuleType.BorrowDuration) ?? empty;
        var renewal = parameters.GetValueOrDefault(PolicyRuleType.Renewal) ?? empty;
        var fine = parameters.GetValueOrDefault(PolicyRuleType.FineFee) ?? empty;
        var reservation = parameters.GetValueOrDefault(PolicyRuleType.Reservation) ?? empty;
        var category = parameters.GetValueOrDefault(PolicyRuleType.CategoryOverride) ?? empty;
        return new CirculationSettings
        {
            MaxBooks = ReadInt(limit, "max_books"),
            MaxBooksStudent = ReadInt(limit, "max_books_student") ?? ReadInt(limit, "max_books"),
            MaxBooksLecturer = ReadInt(limit, "max_books_lecturer") ?? ReadInt(limit, "max_books"),
            BorrowDays = ReadInt(duration, "max_days") ?? 0,
            BorrowDaysVi = ReadInt(duration, "max_days_vi") ?? 0,
            BorrowDaysForeign = ReadInt(duration, "max_days_foreign") ?? ReadInt(duration, "max_days_en") ?? 0,
            MaxRenewals = ReadInt(renewal, "max_renewals"),
            RenewalDays = ReadInt(renewal, "renewal_days") ?? 0,
            RenewalDaysVi = ReadInt(renewal, "renewal_days_vi") ?? 0,
            RenewalDaysForeign = ReadInt(renewal, "renewal_days_foreign") ?? ReadInt(renewal, "renewal_days_en") ?? 0,
            ExternalBorrowFee = ReadInt(duration, "external_borrow_fee") ?? 0,
            ExternalRenewalFee = ReadInt(renewal, "external_renewal_fee") ?? 0,
            BlockRenewIfOverdue = ReadBool(renewal, "block_if_overdue"),
            BlockRenewIfReserved = ReadBool(renewal, "block_if_reserved"),
            SelfRenewBeforeDays = ReadInt(renewal, "self_renew_before_days") ?? 1,
            SelfRenewAfterDays = ReadInt(renewal, "self_renew_after_days") ?? 1,
            TextbookRequiresApproval = ReadBool(renewal, "textbook_requires_approval") || ReadBool(category, "textbook_requires_approval"),
            FinePerDay = ReadInt(fine, "overdue_fee_per_day") ?? 0,
            LightDamageCompensationFactor = ReadDecimal(fine, "light_damage_compensation_factor") ?? 0m,
            SevereDamageCompensationFactor = ReadDecimal(fine, "severe_damage_compensation_factor") ?? 0m,
            LostBookCompensationFactor = ReadDecimal(fine, "lost_book_compensation_factor") ?? 0m,
            RestrictIfUnpaid = !fine.ContainsKey("restrict_if_unpaid") || ReadBool(fine, "restrict_if_unpaid"),
            AllowReservation = !reservation.ContainsKey("allow_reservation") || ReadBool(reservation, "allow_reservation"),
            HoldHours = ReadInt(reservation, "hold_hours"),
            PickupDeadlineHours = ReadInt(reservation, "pickup_deadline_hours") ?? ReadInt(reservation, "hold_hours") ?? 24,
            PickupSlotMinutes = Math.Max(1, ReadInt(reservation, "pickup_slot_minutes") ?? 30),
            PickupDaysAhead = Math.Clamp(ReadInt(reservation, "pickup_days_ahead") ?? 2, 1, 365),
            PickupMorningStartTime = ReadTime(reservation, "pickup_morning_start_time") ?? new TimeOnly(8, 0),
            PickupMorningEndTime = ReadTime(reservation, "pickup_morning_end_time") ?? new TimeOnly(12, 0),
            PickupAfternoonStartTime = ReadTime(reservation, "pickup_afternoon_start_time") ?? new TimeOnly(13, 0),
            PickupAfternoonEndTime = ReadTime(reservation, "pickup_afternoon_end_time") ?? new TimeOnly(17, 0),
            PickupCapacityPerSlot = Math.Clamp(ReadInt(reservation, "pickup_capacity_per_slot") ?? 5, 1, 200),
            BlockBorrowIfOverdue = !limit.ContainsKey("block_if_overdue") || ReadBool(limit, "block_if_overdue")
        };
    }

    public async Task<bool> TryClaimCopyAsync(Guid copyId, CancellationToken ct)
    {
        var bookId = await _db.BookCopies.Where(copy => copy.Id == copyId).Select(copy => (Guid?)copy.BookId).FirstOrDefaultAsync(ct);
        if (!bookId.HasValue) return false;
        var updated = await _db.BookCopies
            .Where(x => x.Id == copyId
                        && x.IsAvailable
                        && x.Location != null
                        && x.Condition != BookCondition.Damaged
                        && x.Condition != BookCondition.Lost)
            .ExecuteUpdateAsync(set => set
                .SetProperty(x => x.IsAvailable, false)
                .SetProperty(x => x.UpdatedAt, DateTime.UtcNow), ct);
        if (updated == 1)
            await _db.Books.Where(book => book.Id == bookId.Value && book.AvailableCopies > 0)
                .ExecuteUpdateAsync(set => set.SetProperty(book => book.AvailableCopies, book => book.AvailableCopies - 1)
                    .SetProperty(book => book.UpdatedAt, DateTime.UtcNow), ct);
        return updated == 1;
    }

    public async Task<bool> TryClaimIncidentAsync(Guid incidentId, Guid? librarianId, CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        var updated = await _db.BookIncidents
            .Where(x => x.Id == incidentId
                        && x.Status == BookIncidentStatus.PendingReview
                        && x.CompensationFineId == null
                        && x.ConfirmedAt == null)
            .ExecuteUpdateAsync(set => set
                .SetProperty(x => x.ConfirmedAt, now)
                .SetProperty(x => x.ConfirmedBy, librarianId)
                .SetProperty(x => x.UpdatedAt, now), ct);
        return updated == 1;
    }

    public async Task AddNotificationAsync(Notification notification, CancellationToken ct)
        => await _db.Notifications.AddAsync(notification, ct);

    private async Task<Guid?> ClaimNextPendingReservationIdAsync(
        Guid bookId, DateTime expiresAt, DateTime now, CancellationToken ct, Guid? reservationId)
    {
        var connection = _db.Database.GetDbConnection();
        if (connection.State != ConnectionState.Open)
            await _db.Database.OpenConnectionAsync(ct);

        await using var command = connection.CreateCommand();
        command.Transaction = _db.Database.CurrentTransaction?.GetDbTransaction();
        command.CommandText = reservationId is null
            ? """
                UPDATE reservations
                SET status = 'ready',
                    expires_at = @expires,
                    updated_at = @now
                WHERE id = (
                    SELECT id FROM reservations
                    WHERE book_id = @bookId
                      AND status = 'pending'
                      AND is_deleted = FALSE
                    ORDER BY reserved_at
                    FOR UPDATE SKIP LOCKED
                    LIMIT 1
                )
                RETURNING id
                """
            : """
                UPDATE reservations
                SET status = 'ready',
                    expires_at = @expires,
                    updated_at = @now
                WHERE id = (
                    SELECT id FROM reservations
                    WHERE book_id = @bookId
                      AND status = 'pending'
                      AND is_deleted = FALSE
                    ORDER BY reserved_at
                    FOR UPDATE SKIP LOCKED
                    LIMIT 1
                )
                AND id = @reservationId
                RETURNING id
                """;
        AddDbParameter(command, "@expires", expiresAt);
        AddDbParameter(command, "@now", now);
        AddDbParameter(command, "@bookId", bookId);
        if (reservationId is not null)
            AddDbParameter(command, "@reservationId", reservationId.Value);

        await using var reader = await command.ExecuteReaderAsync(ct);
        if (!await reader.ReadAsync(ct))
            return null;
        return reader.GetGuid(0);
    }

    private static void AddDbParameter(IDbCommand command, string name, object value)
    {
        var parameter = command.CreateParameter();
        parameter.ParameterName = name;
        parameter.Value = value;
        command.Parameters.Add(parameter);
    }

    public async Task<T> InTransactionAsync<T>(Func<Task<T>> work, CancellationToken ct)
    {
        await using var transaction = await _db.Database.BeginTransactionAsync(ct);
        try
        {
            var result = await work();
            await transaction.CommitAsync(ct);
            return result;
        }
        catch
        {
            await transaction.RollbackAsync(ct);
            throw;
        }
    }

    private static int? ReadInt(IReadOnlyDictionary<string, string> map, string key)
    {
        if (!map.TryGetValue(key, out var raw)) return null;
        if (int.TryParse(raw, NumberStyles.Integer, CultureInfo.InvariantCulture, out var number))
            return number;

        var normalized = raw.Trim();
        if (System.Text.RegularExpressions.Regex.IsMatch(normalized, @"^\d{1,3}([.,]\d{3})+$"))
        {
            normalized = normalized.Replace(".", string.Empty, StringComparison.Ordinal)
                .Replace(",", string.Empty, StringComparison.Ordinal);
            if (int.TryParse(normalized, NumberStyles.Integer, CultureInfo.InvariantCulture, out number))
                return number;
        }

        return null;
    }

    private static TimeOnly? ReadTime(IReadOnlyDictionary<string, string> map, string key)
        => map.TryGetValue(key, out var raw)
            && TimeOnly.TryParseExact(raw, "HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out var value)
            ? value
            : null;

    private static decimal? ReadDecimal(IReadOnlyDictionary<string, string> map, string key)
    {
        if (!map.TryGetValue(key, out var raw)) return null;
        if (decimal.TryParse(raw, NumberStyles.Number, CultureInfo.InvariantCulture, out var value))
            return value;
        return decimal.TryParse(raw, NumberStyles.Number, CultureInfo.GetCultureInfo("vi-VN"), out value)
            ? value
            : null;
    }

    private static bool ReadBool(IReadOnlyDictionary<string, string> map, string key)
    {
        if (!map.TryGetValue(key, out var raw)) return false;
        return raw.Equals("true", StringComparison.OrdinalIgnoreCase) || raw == "1";
    }

    private async Task<IReadOnlyList<CirculationReservationDto>> MapReservationsAsync(
        IQueryable<Reservation> query, CancellationToken ct)
    {
        var rows = await query.ToListAsync(ct);
        if (rows.Count == 0)
            return [];

        var bookIds = rows.Select(x => x.BookId).Distinct().ToList();
        var readerIds = rows.Select(x => x.ReaderId).Distinct().ToList();
        var now = DateTime.UtcNow;

        var availableByBook = await _db.BookCopies.AsNoTracking()
            .Where(x => bookIds.Contains(x.BookId)
                && x.Location != null
                && x.IsAvailable
                && x.Condition != BookCondition.Damaged
                && x.Condition != BookCondition.Lost)
            .GroupBy(x => x.BookId)
            .Select(group => new { BookId = group.Key, Count = group.Count() })
            .ToDictionaryAsync(x => x.BookId, x => x.Count, ct);

        var readyByBook = await _db.Reservations.AsNoTracking()
            .Where(x => bookIds.Contains(x.BookId)
                && x.Status == CirculationRules.ReservationReady
                && (x.ExpiresAt == null || x.ExpiresAt >= now))
            .GroupBy(x => x.BookId)
            .Select(group => new { BookId = group.Key, Count = group.Count() })
            .ToDictionaryAsync(x => x.BookId, x => x.Count, ct);

        var unpaidReaders = await _db.Fines.AsNoTracking()
            .Where(x => readerIds.Contains(x.ReaderId) && x.Status == FineStatus.Pending)
            .Select(x => x.ReaderId)
            .Distinct()
            .ToListAsync(ct);
        var unpaidSet = unpaidReaders.ToHashSet();

        var overdueReaders = await _db.BorrowRecords.AsNoTracking()
            .Where(x => readerIds.Contains(x.ReaderId)
                && (x.Status == BorrowStatus.Overdue
                    || (x.Status == BorrowStatus.Borrowed && x.DueDate != null && x.DueDate < now)))
            .Select(x => x.ReaderId)
            .Distinct()
            .ToListAsync(ct);
        var overdueSet = overdueReaders.ToHashSet();

        var pendingByBook = rows
            .Where(x => x.Status == CirculationRules.ReservationPending)
            .GroupBy(x => x.BookId)
            .ToDictionary(
                group => group.Key,
                group => group.OrderBy(x => x.ReservedAt).ThenBy(x => x.Id).Select(x => x.Id).ToList());

        return rows.Select(x =>
        {
            var available = availableByBook.GetValueOrDefault(x.BookId);
            var ready = readyByBook.GetValueOrDefault(x.BookId);
            var pendingIds = pendingByBook.GetValueOrDefault(x.BookId) ?? [];
            var queuePosition = x.Status == CirculationRules.ReservationPending
                ? pendingIds.IndexOf(x.Id) + 1
                : 0;
            var canInvite = x.Status == CirculationRules.ReservationPending
                && queuePosition == 1
                && available > ready;

            return new CirculationReservationDto
            {
                Id = x.Id,
                ReaderId = x.ReaderId,
                BookId = x.BookId,
                ReaderName = x.Reader.FullName,
                StudentId = x.Reader.StudentId,
                ReaderType = x.Reader.ReaderType?.ToString(),
                BookTitle = x.Book.Title,
                BookCode = x.Book.Code,
                Status = x.Status,
                ReservedAt = x.ReservedAt,
                ExpiresAt = x.ExpiresAt,
                QueuePosition = queuePosition,
                AvailableCopies = available,
                CanInvite = canInvite,
                HasUnpaidFines = unpaidSet.Contains(x.ReaderId),
                HasOverdueLoans = overdueSet.Contains(x.ReaderId)
            };
        }).ToList();
    }

    private IQueryable<BorrowRecord> LoanQuery()
        => _db.BorrowRecords.AsNoTracking()
            .Include(x => x.Reader)
            .Include(x => x.Librarian)
            .Include(x => x.BookCopy).ThenInclude(x => x.Book).ThenInclude(x => x.Categories);

    private IQueryable<BookIncident> IncidentQuery()
        => _db.BookIncidents.AsNoTracking()
            .Include(x => x.Reader)
            .Include(x => x.BookCopy).ThenInclude(x => x.Book)
            .Include(x => x.BorrowRecord)
            .Include(x => x.CompensationFine)
            .Include(x => x.OverdueFine);

    private async Task<List<CirculationIncidentDto>> MapIncidentsAsync(List<BookIncident> rows, int finePerDay, CancellationToken ct)
    {
        var loanIds = rows.Select(item => item.BorrowRecordId).Distinct().ToList();
        var recorded = (await _db.Fines.AsNoTracking()
            .Where(item => loanIds.Contains(item.BorrowRecordId) && item.Reason.StartsWith(CirculationRules.OverdueReasonPrefix))
            .Select(item => item.BorrowRecordId).Distinct().ToListAsync(ct)).ToHashSet();
        return rows.Select(item => MapIncident(item, finePerDay, recorded.Contains(item.BorrowRecordId))).ToList();
    }

    private static CirculationIncidentDto MapIncident(BookIncident incident, int finePerDay, bool hasRecordedOverdueFine)
    {
        var loan = incident.BorrowRecord;
        var reference = loan?.ReturnDate ?? DateTime.UtcNow;
        var overdueDays = loan is null ? 0 : CirculationRules.CalendarOverdueDays(loan.DueDate, reference);
        var compensation = incident.CompensationFine?.Amount
            ?? CirculationRules.CompensationAmount(incident.Severity, incident.ReplacementValue, incident.AssessedFee);
        var overdueAmount = incident.OverdueFine?.Amount ?? 0;
        if (overdueAmount == 0 && incident.IncludeOverdue && overdueDays > 0 && finePerDay > 0)
            overdueAmount = CirculationRules.OverdueFineAmount(overdueDays, finePerDay);
        return new CirculationIncidentDto
        {
            Id = incident.Id,
            BorrowRecordId = incident.BorrowRecordId,
            ReaderId = incident.ReaderId,
            Kind = incident.Kind.ToString(),
            Severity = incident.Severity.ToString(),
            Status = incident.Status.ToString(),
            Barcode = incident.BookCopy?.Barcode ?? "",
            BookTitle = incident.BookCopy?.Book?.Title ?? "Sách",
            ReaderName = incident.Reader?.FullName ?? "Độc giả",
            OverdueDays = overdueDays,
            BookPrice = incident.BookCopy?.Book?.Price,
            HasRecordedOverdueFine = hasRecordedOverdueFine,
            SuggestedOverdueFine = !hasRecordedOverdueFine && overdueDays > 0 && finePerDay > 0
                ? CirculationRules.OverdueFineAmount(overdueDays, finePerDay)
                : null,
            ReplacementValue = incident.ReplacementValue,
            AssessedFee = incident.AssessedFee,
            CompensationAmount = compensation,
            OverdueAmount = overdueAmount,
            TotalAmount = compensation + overdueAmount,
            CompensationFineId = incident.CompensationFineId,
            OverdueFineId = incident.OverdueFineId,
            Description = incident.Description,
            CreatedAt = incident.CreatedAt,
            ConfirmedAt = incident.ConfirmedAt,
            CopyCondition = incident.BookCopy?.Condition.ToString() ?? "",
            LoanStatus = loan?.Status.ToString() ?? "Returned",
            CanRestoreCopy = (loan is null || loan.Status == BorrowStatus.Returned) && incident.Status != BookIncidentStatus.PendingReview
                && incident.BookCopy?.Condition is BookCondition.Damaged or BookCondition.Lost
        };
    }

    private static IQueryable<BorrowRecord> ApplyLoanSearch(IQueryable<BorrowRecord> query, string? search)
    {
        if (string.IsNullOrWhiteSpace(search))
            return query;
        var q = VietnameseText.Fold(search);
        return query.Where(x =>
            AppDbContext.Unaccent(x.Reader.FullName.ToLower()).Contains(q) ||
            AppDbContext.Unaccent(x.Reader.Email.ToLower()).Contains(q) ||
            (x.Reader.StudentId != null && AppDbContext.Unaccent(x.Reader.StudentId.ToLower()).Contains(q)) ||
            x.BookCopy.Barcode.ToLower().Contains(q) ||
            AppDbContext.Unaccent(x.BookCopy.Book.Title.ToLower()).Contains(q));
    }

    private static IQueryable<BorrowRecord> ApplyLoanStatus(IQueryable<BorrowRecord> query, string? status)
    {
        if (string.IsNullOrWhiteSpace(status) || status.Equals("All", StringComparison.OrdinalIgnoreCase))
            return query;
        if (status.Equals("Active", StringComparison.OrdinalIgnoreCase))
            return query.Where(x => x.Status == BorrowStatus.Borrowed || x.Status == BorrowStatus.Overdue);
        if (!Enum.TryParse<BorrowStatus>(status, true, out var parsed))
            return query;

        var now = DateTime.UtcNow;
        return parsed switch
        {
            BorrowStatus.Pending => query.Where(x => x.Status == BorrowStatus.Pending),
            BorrowStatus.Approved => query.Where(x => x.Status == BorrowStatus.Approved),
            BorrowStatus.Borrowed => query.Where(x => x.Status == BorrowStatus.Borrowed && (x.DueDate == null || x.DueDate >= now)),
            BorrowStatus.Returned => query.Where(x => x.Status == BorrowStatus.Returned),
            BorrowStatus.Overdue => query.Where(x => x.Status == BorrowStatus.Overdue || (x.Status == BorrowStatus.Borrowed && x.DueDate != null && x.DueDate < now)),
            BorrowStatus.Rejected => query.Where(x => x.Status == BorrowStatus.Rejected),
            _ => query
        };
    }

    private async Task<IReadOnlyList<CirculationLoanDto>> MapStaffLoansAsync(
        List<BorrowRecord> rows, int finePerDay, CancellationToken ct)
    {
        var mapped = (await MapLoansAsync(rows, finePerDay, ct)).ToList();
        var active = rows.Where(item => item.Status is BorrowStatus.Borrowed or BorrowStatus.Overdue).ToList();
        if (active.Count == 0) return mapped;
        var settings = await GetSettingsAsync(ct);
        var now = DateTime.UtcNow;
        var bookIds = active.Select(item => item.BookCopy.BookId).Distinct().ToList();
        var reservations = settings.BlockRenewIfReserved
            ? await _db.Reservations.AsNoTracking().Where(item => bookIds.Contains(item.BookId))
                .Select(item => new { item.BookId, item.ReaderId, item.Status, item.ExpiresAt }).ToListAsync(ct)
            : [];
        for (var index = 0; index < rows.Count; index++)
        {
            var row = rows[index];
            if (row.Status is not (BorrowStatus.Borrowed or BorrowStatus.Overdue)) continue;
            var reserved = reservations.Any(item => item.BookId == row.BookCopy.BookId && item.ReaderId != row.ReaderId
                && (item.Status == CirculationRules.ReservationPending || CirculationRules.IsUnexpiredReadyHold(item.Status, item.ExpiresAt, now)));
            var reason = CirculationRules.ValidateRenewal(settings, row.RenewalCount, row.DueDate, now,
                byLibrarian: true, CirculationRules.IsPastDue(row.DueDate, now), reserved,
                CirculationRules.IsTextbook(row.BookCopy.Book.Categories?.Select(item => item.Name)));
            reason ??= CirculationRules.MissingRenewalDays(CirculationRules.RenewalDays(settings, row.BookCopy.Book.Language));
            mapped[index] = mapped[index] with { CanRenew = reason is null, RenewalUnavailableReason = reason };
        }
        return mapped;
    }

    private async Task<IReadOnlyList<CirculationLoanDto>> MapLoansAsync(
        List<BorrowRecord> rows, int finePerDay, CancellationToken ct)
    {
        var ids = rows.Select(x => x.Id).ToList();
        var fines = await _db.Fines.AsNoTracking()
            .Where(x => ids.Contains(x.BorrowRecordId))
            .GroupBy(x => x.BorrowRecordId)
            .Select(group => new
            {
                BorrowRecordId = group.Key,
                HasOpenFine = group.Any(x => x.Status == FineStatus.Pending),
                HasFine = true
            })
            .ToListAsync(ct);
        var finesByLoan = fines.ToDictionary(x => x.BorrowRecordId);

        return rows.Select(row =>
        {
            var related = finesByLoan.GetValueOrDefault(row.Id);
            return MapLoan(row, finePerDay, related?.HasOpenFine ?? false, related?.HasFine ?? false);
        }).ToList();
    }

    private static CirculationLoanDto MapLoan(BorrowRecord loan, int finePerDay, bool hasOpenFine, bool hasFine)
    {
        var now = DateTime.UtcNow;
        var reference = loan.ReturnDate ?? now;
        var overdueDays = CirculationRules.CalendarOverdueDays(loan.DueDate, reference);
        var display = loan.Status is BorrowStatus.Borrowed or BorrowStatus.Overdue
            && CirculationRules.IsPastDue(loan.DueDate, reference) ? "Overdue" : loan.Status.ToString();
        var categories = loan.BookCopy.Book.Categories?.Select(x => x.Name) ?? [];
        var isTextbook = CirculationRules.IsTextbook(categories);
        return new CirculationLoanDto
        {
            Id = loan.Id,
            Code = "PM" + loan.Id.ToString("N")[^6..].ToUpperInvariant(),
            BorrowDate = loan.BorrowDate,
            DueDate = loan.DueDate,
            PickupAt = loan.PickupAt,
            AcceptedAt = loan.AcceptedAt,
            ReturnDate = loan.ReturnDate,
            CreatedAt = loan.CreatedAt,
            Status = loan.Status.ToString(),
            DisplayStatus = display,
            OverdueDays = overdueDays,
            ReaderId = loan.ReaderId,
            ReaderName = loan.Reader.FullName,
            ReaderEmail = loan.Reader.Email,
            StudentId = loan.Reader.StudentId,
            LibrarianName = loan.Librarian?.FullName,
            BookCopyId = loan.BookCopyId,
            Barcode = loan.BookCopy.Barcode,
            BookTitle = loan.BookCopy.Book.Title,
            CoverImageUrl = loan.BookCopy.Book.CoverImageUrl,
            CopyCondition = loan.BookCopy.Condition.ToString(),
            ReturnCondition = loan.ReturnCondition?.ToString(),
            Notes = loan.Notes,
            RejectionReason = loan.Status == BorrowStatus.Rejected ? CirculationRules.RejectionReason(loan.Notes) : null,
            SuggestedFine = overdueDays > 0 && finePerDay > 0 ? CirculationRules.OverdueFineAmount(overdueDays, finePerDay) : null,
            HasOpenFine = hasOpenFine,
            HasFine = hasFine,
            RenewalCount = loan.RenewalCount,
            RequiresApproval = isTextbook,
            Language = loan.BookCopy.Book.Language,
            CanRenew = loan.Status is BorrowStatus.Borrowed or BorrowStatus.Overdue
        };
    }

    private static CirculationFineDto MapFine(Fine fine)
    {
        var pendingPayment = fine.Payments
            .Where(payment => payment.Status == FinePaymentStatus.Pending)
            .OrderByDescending(payment => payment.CreatedAt)
            .FirstOrDefault();
        var settledPayment = fine.Payments
            .Where(payment => payment.Status is FinePaymentStatus.Paid or FinePaymentStatus.PaidAfterSettlement)
            .OrderByDescending(payment => payment.PaidAt ?? payment.CreatedAt)
            .FirstOrDefault();
        return new CirculationFineDto
        {
            Id = fine.Id,
            Code = "SL-" + fine.Id.ToString("N")[^6..].ToUpperInvariant(),
            BorrowRecordId = fine.BorrowRecordId,
            ReaderId = fine.ReaderId,
            ReaderName = fine.Reader.FullName,
            BookTitle = fine.BorrowRecord.BookCopy.Book.Title,
            CoverImageUrl = fine.BorrowRecord.BookCopy.Book.CoverImageUrl,
            Barcode = fine.BorrowRecord.BookCopy.Barcode,
            Amount = fine.Amount,
            Reason = fine.Reason,
            FeeType = CirculationRules.IsServiceFeeReason(fine.Reason) ? "ServiceFee" : "Penalty",
            Status = fine.Status.ToString(),
            CreatedAt = fine.CreatedAt,
            PaidAt = fine.PaidAt,
            PaymentMethod = fine.PaymentMethod
                ?? settledPayment?.Method
                // The pre-payment-ledger flow only supported in-person settlement.
                ?? (fine.Status == FineStatus.Paid && fine.PaidAt.HasValue ? "Cash" : null),
            PaymentReference = fine.PaymentReference ?? settledPayment?.ProviderReference,
            PendingPaymentStatus = pendingPayment?.Status.ToString(),
            CheckoutUrl = pendingPayment?.CheckoutUrl,
            QrCode = pendingPayment?.QrCode,
            PaymentExpiresAt = pendingPayment?.ExpiresAt,
            ReconciliationRequired = fine.Payments.Any(payment =>
                payment.Status == FinePaymentStatus.PaidAfterSettlement)
        };
    }
}
