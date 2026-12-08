using SmartLibrary.Domain.Entities;

namespace SmartLibrary.Application.Features.Rag;

public sealed record RagBookSearchHistoryRecord(
    Guid Id,
    DateTime CreatedAt,
    string ReaderName,
    string? ReaderCode,
    string Question,
    string Answer,
    string SourcesJson);

public interface IRagBookSearchHistoryRepository
{
    Task SaveAsync(ReaderBookSearchHistory entry, CancellationToken ct = default);
    Task<(IReadOnlyList<RagBookSearchHistoryRecord> Items, int Total)> SearchAsync(
        DateTime? fromUtc,
        DateTime? toUtcExclusive,
        string? search,
        int page,
        int pageSize,
        CancellationToken ct = default);
}
