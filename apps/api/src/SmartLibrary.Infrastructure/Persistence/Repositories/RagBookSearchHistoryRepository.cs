using Microsoft.EntityFrameworkCore;
using SmartLibrary.Application.Features.Rag;
using SmartLibrary.Domain.Entities;

namespace SmartLibrary.Infrastructure.Persistence.Repositories;

public sealed class RagBookSearchHistoryRepository(AppDbContext db) : IRagBookSearchHistoryRepository
{
    public async Task SaveAsync(ReaderBookSearchHistory entry, CancellationToken ct = default)
    {
        db.ReaderBookSearchHistory.Add(entry);
        await db.SaveChangesAsync(ct);
    }

    public async Task<(IReadOnlyList<RagBookSearchHistoryRecord> Items, int Total)> SearchAsync(
        DateTime? fromUtc,
        DateTime? toUtcExclusive,
        string? search,
        int page,
        int pageSize,
        CancellationToken ct = default)
    {
        var rows = from history in db.ReaderBookSearchHistory.AsNoTracking()
                   join profile in db.UserProfiles.AsNoTracking() on history.UserId equals profile.Id into profileRows
                   from profile in profileRows.DefaultIfEmpty()
                   where history.Topic == "books"
                   select new { History = history, Profile = profile };

        if (fromUtc.HasValue) rows = rows.Where(row => row.History.CreatedAt >= fromUtc.Value);
        if (toUtcExclusive.HasValue) rows = rows.Where(row => row.History.CreatedAt < toUtcExclusive.Value);
        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim();
            rows = rows.Where(row => row.History.Question.Contains(term)
                || row.History.Answer.Contains(term)
                || (row.Profile != null && (row.Profile.FullName.Contains(term) || (row.Profile.StudentId != null && row.Profile.StudentId.Contains(term)))));
        }

        var total = await rows.CountAsync(ct);
        var items = await rows.OrderByDescending(row => row.History.CreatedAt)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .Select(row => new RagBookSearchHistoryRecord(
                row.History.Id,
                row.History.CreatedAt,
                row.Profile == null ? "Bạn đọc" : row.Profile.FullName,
                row.Profile == null ? null : row.Profile.StudentId ?? row.Profile.TeacherId ?? row.Profile.EmployeeId,
                row.History.Question,
                row.History.Answer,
                row.History.SourcesJson))
            .ToListAsync(ct);
        return (items, total);
    }
}
