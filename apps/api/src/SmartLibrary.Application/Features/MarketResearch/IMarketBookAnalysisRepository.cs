using SmartLibrary.Domain.Entities;

namespace SmartLibrary.Application.Features.MarketResearch;

public sealed record LibraryBookIdentity(string Title, string? Isbn);

public interface IMarketBookAnalysisRepository
{
    Task<IReadOnlyList<LibraryBookIdentity>> GetLibraryBookIdentitiesAsync(CancellationToken ct = default);
    Task SaveAsync(AiMarketBookAnalysis analysis, CancellationToken ct = default);
    Task<IReadOnlyList<AiMarketBookAnalysis>> GetHistoryAsync(int limit, CancellationToken ct = default);
}
