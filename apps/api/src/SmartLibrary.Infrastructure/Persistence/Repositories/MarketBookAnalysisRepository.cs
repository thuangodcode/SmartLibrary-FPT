using Microsoft.EntityFrameworkCore;
using SmartLibrary.Application.Features.MarketResearch;
using SmartLibrary.Domain.Entities;

namespace SmartLibrary.Infrastructure.Persistence.Repositories;

public sealed class MarketBookAnalysisRepository : IMarketBookAnalysisRepository
{
    private readonly AppDbContext _db;

    public MarketBookAnalysisRepository(AppDbContext db) => _db = db;

    public async Task<IReadOnlyList<LibraryBookIdentity>> GetLibraryBookIdentitiesAsync(CancellationToken ct = default)
        => await _db.Books.AsNoTracking()
            .Where(book => !book.IsDeleted)
            .Select(book => new LibraryBookIdentity(book.Title, book.Isbn))
            .ToListAsync(ct);

    public async Task SaveAsync(AiMarketBookAnalysis analysis, CancellationToken ct = default)
    {
        _db.AiMarketBookAnalyses.Add(analysis);
        await _db.SaveChangesAsync(ct);
    }

    public async Task<IReadOnlyList<AiMarketBookAnalysis>> GetHistoryAsync(int limit, CancellationToken ct = default)
        => await _db.AiMarketBookAnalyses.AsNoTracking()
            .OrderByDescending(item => item.CreatedAt)
            .Take(Math.Clamp(limit, 1, 50))
            .ToListAsync(ct);
}
