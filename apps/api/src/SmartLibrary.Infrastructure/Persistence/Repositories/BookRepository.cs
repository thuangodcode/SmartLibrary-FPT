using Microsoft.EntityFrameworkCore;
using SmartLibrary.Application.Common;
using SmartLibrary.Domain.Enums;
using SmartLibrary.Application.Features.Books;
using SmartLibrary.Domain.Entities;
using SmartLibrary.Infrastructure.Text;

namespace SmartLibrary.Infrastructure.Persistence.Repositories;

/// <summary>
/// Book repository implementation with paging and search.
/// </summary>
public class BookRepository : RepositoryBase<Book>, IBookRepository
{
    private readonly IBookCatalogCache _catalog;

    public BookRepository(AppDbContext context, IBookCatalogCache catalog) : base(context)
    {
        _catalog = catalog;
    }

    public async Task<PagedResult<Book>> GetPagedAsync(int page, int pageSize, string? search = null, Guid? categoryId = null, bool sortByReviewCount = false, bool reviewCountAscending = false, CancellationToken ct = default, bool sortByBorrowCount = false, bool borrowCountAscending = false)
    {
        if (!string.IsNullOrWhiteSpace(search))
        {
            var snapshots = await _catalog.GetAsync(ct);
            var searchTerm = VietnameseText.Fold(search);
            if (categoryId.HasValue)
                snapshots = snapshots.Where(book => book.CategoryIds.Contains(categoryId.Value)).ToList();

            var ranked = snapshots
                .Select(book => (
                    Book: book,
                    Score: BookKeywordRanker.Score(
                        searchTerm,
                        book.Title,
                        book.Description,
                        book.Code,
                        book.Isbn,
                        book.Authors,
                        book.Categories,
                        book.Language)))
                .Where(item => item.Score > 0)
                .OrderByDescending(item => item.Score)
                .ThenBy(item => item.Book.Title)
                .ToList();

            if (sortByBorrowCount)
            {
                var matchingIds = ranked.Select(item => item.Book.Id).ToList();
                var borrowCounts = await _context.BorrowRecords.AsNoTracking()
                    .Where(record => !record.IsDeleted && matchingIds.Contains(record.BookCopy.BookId)
                        && (record.Status == BorrowStatus.Borrowed || record.Status == BorrowStatus.Returned || record.Status == BorrowStatus.Overdue))
                    .GroupBy(record => record.BookCopy.BookId)
                    .Select(group => new { BookId = group.Key, Count = group.Count() })
                    .ToDictionaryAsync(item => item.BookId, item => item.Count, ct);
                ranked = (borrowCountAscending
                        ? ranked.OrderBy(item => borrowCounts.GetValueOrDefault(item.Book.Id))
                        : ranked.OrderByDescending(item => borrowCounts.GetValueOrDefault(item.Book.Id)))
                    .ThenByDescending(item => item.Score).ThenBy(item => item.Book.Title).ToList();
            }
            else if (sortByReviewCount)
            {
                // EF Core 9 may evaluate captured arrays through Span.Contains,
                // which fails during query parameter extraction on this target.
                var matchingIds = ranked.Select(item => item.Book.Id).ToList();
                var reviewCounts = await _context.Reviews.IgnoreQueryFilters().AsNoTracking()
                    .Where(review => !review.IsDeleted && matchingIds.Contains(review.BookId))
                    .GroupBy(review => review.BookId)
                    .Select(group => new { BookId = group.Key, Count = group.Count() })
                    .ToDictionaryAsync(item => item.BookId, item => item.Count, ct);

                ranked = (reviewCountAscending
                        ? ranked.OrderBy(item => reviewCounts.GetValueOrDefault(item.Book.Id))
                        : ranked.OrderByDescending(item => reviewCounts.GetValueOrDefault(item.Book.Id)))
                    .ThenByDescending(item => item.Score)
                    .ThenBy(item => item.Book.Title)
                    .ToList();
            }

            var pageBooks = ranked
                .Skip((page - 1) * pageSize)
                .Take(pageSize)
                .Select(item =>
                {
                    var book = ToBook(item.Book);
                    return book;
                })
                .ToList();
            if (pageBooks.Count > 0)
            {
                var pageIds = pageBooks.Select(book => book.Id).ToList();
                var reviewCounts = await _context.Reviews.IgnoreQueryFilters().AsNoTracking()
                    .Where(review => !review.IsDeleted && pageIds.Contains(review.BookId))
                    .GroupBy(review => review.BookId)
                    .Select(group => new { BookId = group.Key, Count = group.Count() })
                    .ToDictionaryAsync(item => item.BookId, item => item.Count, ct);
                foreach (var book in pageBooks) book.ReviewCount = reviewCounts.GetValueOrDefault(book.Id);
                await PopulateBorrowCountsAsync(pageBooks, pageIds, ct);
            }
            return new PagedResult<Book>(pageBooks, ranked.Count, page, pageSize);
        }

        // Apply soft-delete predicates explicitly for the root and included relations.
        var query = _dbSet.IgnoreQueryFilters().AsNoTracking().Where(book => !book.IsDeleted);
        if (categoryId.HasValue)
        {
            var selectedCategoryId = categoryId.Value;
            query = query.Where(book => book.Categories.Any(category => category.Id == selectedCategoryId && !category.IsDeleted));
        }

        var totalCount = await query.CountAsync(ct);
        var orderedQuery = OrderCatalog(query, _context, sortByReviewCount, reviewCountAscending, sortByBorrowCount, borrowCountAscending);

        var items = await orderedQuery
            .AsSplitQuery()
            .Include(book => book.Authors.Where(author => !author.IsDeleted))
            .Include(book => book.Categories.Where(category => !category.IsDeleted))
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync(ct);

        if (items.Count > 0)
        {
            var pageIds = items.Select(book => book.Id).ToList();
            // Catalog availability must use the same physical-copy rules as the
            // detail availability endpoint. The book counter can lag behind
            // copy/loan changes, so derive it from current copy and loan rows.
            var availability = await _context.BookCopies.AsNoTracking()
                .Where(copy => pageIds.Contains(copy.BookId)
                    && !copy.IsDeleted
                    && copy.IsAvailable
                    && copy.Condition != BookCondition.Damaged
                    && copy.Condition != BookCondition.Lost
                    && copy.Location != null
                    && !_context.BorrowRecords.Any(loan =>
                        loan.BookCopyId == copy.Id
                        && (loan.Status == BorrowStatus.Approved
                            || loan.Status == BorrowStatus.Borrowed
                            || loan.Status == BorrowStatus.Overdue)))
                .GroupBy(copy => copy.BookId)
                .Select(group => new { BookId = group.Key, Count = group.Count() })
                .ToDictionaryAsync(item => item.BookId, item => item.Count, ct);
            foreach (var book in items) book.AvailableCopies = availability.GetValueOrDefault(book.Id);
            var reviewCounts = await _context.Reviews.IgnoreQueryFilters().AsNoTracking()
                .Where(review => !review.IsDeleted && pageIds.Contains(review.BookId))
                .GroupBy(review => review.BookId)
                .Select(group => new { BookId = group.Key, Count = group.Count() })
                .ToDictionaryAsync(item => item.BookId, item => item.Count, ct);
            foreach (var book in items) book.ReviewCount = reviewCounts.GetValueOrDefault(book.Id);
            await PopulateBorrowCountsAsync(items, pageIds, ct);
        }

        return new PagedResult<Book>(items, totalCount, page, pageSize);
    }

    private async Task PopulateBorrowCountsAsync(List<Book> books, List<Guid> bookIds, CancellationToken ct)
    {
        var counts = await _context.BorrowRecords.AsNoTracking()
            .Where(record => !record.IsDeleted && bookIds.Contains(record.BookCopy.BookId)
                && (record.Status == BorrowStatus.Borrowed || record.Status == BorrowStatus.Returned || record.Status == BorrowStatus.Overdue))
            .GroupBy(record => record.BookCopy.BookId)
            .Select(group => new { BookId = group.Key, Count = group.Count() })
            .ToDictionaryAsync(item => item.BookId, item => item.Count, ct);
        foreach (var book in books) book.BorrowCount = counts.GetValueOrDefault(book.Id);
    }

    // Correlated counts translate to SQL without the problematic GroupJoin/DefaultIfEmpty.
    public static IQueryable<Book> OrderCatalog(IQueryable<Book> query, AppDbContext context, bool sortByReviewCount, bool reviewCountAscending, bool sortByBorrowCount, bool borrowCountAscending = false)
    {
        if (sortByBorrowCount)
            return (borrowCountAscending
                    ? query.OrderBy(book => context.BorrowRecords.Count(record =>
                        !record.IsDeleted && record.BookCopy.BookId == book.Id &&
                        (record.Status == BorrowStatus.Borrowed || record.Status == BorrowStatus.Returned || record.Status == BorrowStatus.Overdue)))
                    : query.OrderByDescending(book => context.BorrowRecords.Count(record =>
                    !record.IsDeleted && record.BookCopy.BookId == book.Id &&
                    (record.Status == BorrowStatus.Borrowed || record.Status == BorrowStatus.Returned || record.Status == BorrowStatus.Overdue))))
                .ThenBy(book => book.Title).ThenBy(book => book.Id);

        if (sortByReviewCount)
        {
            var reviews = context.Reviews.IgnoreQueryFilters().Where(review => !review.IsDeleted);
            return (reviewCountAscending
                    ? query.OrderBy(book => reviews.Count(review => review.BookId == book.Id))
                    : query.OrderByDescending(book => reviews.Count(review => review.BookId == book.Id)))
                .ThenBy(book => book.Title).ThenBy(book => book.Id);
        }

        return query.OrderByDescending(book => book.CreatedAt).ThenBy(book => book.Id);
    }

    private static Book ToBook(BookCatalogItem item) => new()
    {
        Id = item.Id,
        Title = item.Title,
        Description = item.Description,
        Code = item.Code,
        Isbn = item.Isbn,
        Language = item.Language ?? "vi",
        CoverImageUrl = item.CoverImageUrl,
        PublishedYear = item.PublishedYear,
        Price = item.Price,
        AvailableCopies = item.AvailableCopies,
        TotalCopies = item.TotalCopies,
        Authors = item.Authors.Select(name => new Author { Name = name }).ToList(),
        Categories = item.Categories.Select(name => new Category { Name = name }).ToList()
    };

    public async Task<Book?> GetByIsbnAsync(string isbn, CancellationToken ct = default)
        => await _dbSet.FirstOrDefaultAsync(b => b.Isbn == isbn, ct);

    public Task<bool> IsCodeTakenAsync(string code, CancellationToken ct = default)
    {
        var normalizedCode = code.Trim().ToLower();
        return _dbSet.AnyAsync(book => book.Code.ToLower() == normalizedCode, ct);
    }

    public async Task<Book?> GetWithDetailsAsync(Guid id, CancellationToken ct = default)
        => await _dbSet
            .Include(b => b.Authors)
            .Include(b => b.Categories)
            .Include(b => b.Publisher)
            .Include(b => b.Copies)
            .FirstOrDefaultAsync(b => b.Id == id, ct);

    public async Task<Book?> GetDeletedWithDetailsAsync(Guid id, CancellationToken ct = default)
        => await _dbSet.IgnoreQueryFilters()
            .Include(b => b.Authors)
            .Include(b => b.Categories)
            .Include(b => b.Publisher)
            .Include(b => b.Copies)
            .FirstOrDefaultAsync(b => b.Id == id && b.IsDeleted, ct);

    public async Task<int> GetNextCopyNumberAsync(Guid bookId, string bookCode, CancellationToken ct = default)
    {
        var prefix = $"{bookCode}-";
        var existingBarcodes = await _context.BookCopies
            .IgnoreQueryFilters()
            .Where(copy => copy.BookId == bookId)
            .Select(copy => copy.Barcode)
            .ToListAsync(ct);

        var lastNumber = existingBarcodes
            .Where(barcode => barcode.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
            .Select(barcode => int.TryParse(barcode[prefix.Length..], out var number) ? number : 0)
            .DefaultIfEmpty(0)
            .Max();

        return lastNumber + 1;
    }

    public async Task<(int TotalCopies, int AvailableCopies, int BorrowedCopies, int InWarehouseCopies)> GetCopyAvailabilityAsync(
        Guid bookId, CancellationToken ct = default)
    {
        var copies = _context.BookCopies
            .AsNoTracking()
            .Where(copy => copy.BookId == bookId);
        var total = await copies.CountAsync(ct);
        var available = await copies.CountAsync(copy =>
            copy.IsAvailable
            && copy.Condition != BookCondition.Damaged
            && copy.Condition != BookCondition.Lost
            && copy.Location != null
            && !_context.BorrowRecords.Any(loan =>
                loan.BookCopyId == copy.Id
                && (loan.Status == BorrowStatus.Approved
                    || loan.Status == BorrowStatus.Borrowed
                    || loan.Status == BorrowStatus.Overdue)), ct);
        var borrowed = await copies.CountAsync(copy =>
            _context.BorrowRecords.Any(loan =>
                loan.BookCopyId == copy.Id
                && (loan.Status == BorrowStatus.Approved
                    || loan.Status == BorrowStatus.Borrowed
                    || loan.Status == BorrowStatus.Overdue)), ct);
        var inWarehouse = await copies.CountAsync(copy =>
            copy.Condition != BookCondition.Damaged
            && copy.Condition != BookCondition.Lost
            && (copy.Location == null || copy.Location == "")
            && !_context.BorrowRecords.Any(loan =>
                loan.BookCopyId == copy.Id
                && (loan.Status == BorrowStatus.Approved
                    || loan.Status == BorrowStatus.Borrowed
                    || loan.Status == BorrowStatus.Overdue)), ct);
        return (total, available, borrowed, inWarehouse);
    }

    public async Task<Dictionary<Guid, List<string>>> GetShelfLocationsAsync(List<Guid> bookIds, CancellationToken ct = default)
    {
        if (bookIds.Count == 0) return new Dictionary<Guid, List<string>>();
        var rows = await _context.BookCopies.AsNoTracking()
            .Where(copy => bookIds.Contains(copy.BookId)
                && !copy.IsDeleted
                && copy.IsAvailable
                && copy.Condition != BookCondition.Damaged
                && copy.Condition != BookCondition.Lost
                && copy.Location != null
                && copy.Location != ""
                && !_context.BorrowRecords.Any(loan =>
                    loan.BookCopyId == copy.Id
                    && (loan.Status == BorrowStatus.Approved
                        || loan.Status == BorrowStatus.Borrowed
                        || loan.Status == BorrowStatus.Overdue)))
            .Select(copy => new { copy.BookId, Location = copy.Location! })
            .Distinct()
            .ToListAsync(ct);
        return rows
            .GroupBy(row => row.BookId)
            .ToDictionary(group => group.Key, group => group.Select(row => row.Location).OrderBy(location => location).ToList());
    }
}
