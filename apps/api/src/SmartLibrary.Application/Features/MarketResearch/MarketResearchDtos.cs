namespace SmartLibrary.Application.Features.MarketResearch;

public sealed class MarketBookMarketRecord
{
    public string SourceName { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string? Author { get; set; }
    public string? Publisher { get; set; }
    public string? Isbn { get; set; }
    public int? PublishedYear { get; set; }
    public string Category { get; set; } = string.Empty;
    public string? CoverImageUrl { get; set; }
    public decimal? Price { get; set; }
    public long? ReadCount { get; set; }
    public long? ViewCount { get; set; }
    public long? SalesCount { get; set; }
    public decimal? AverageRating { get; set; }
    public int? RatingCount { get; set; }
    public int? Rank { get; set; }
    public string SourceUrl { get; set; } = string.Empty;
    public DateTimeOffset? CapturedAt { get; set; }
    public string? EvidenceSnippet { get; set; }
}

public sealed class MarketBookAnalysisRequest
{
    public string? Category { get; set; }
    public string? SearchText { get; set; }
    public IReadOnlyList<MarketBookMarketRecord> Records { get; set; } = [];
}

public sealed class MarketBookSourceReference
{
    public string SourceName { get; set; } = string.Empty;
    public string SourceUrl { get; set; } = string.Empty;
    public DateTimeOffset? CapturedAt { get; set; }
    public DateTimeOffset ImportedAt { get; set; }
    public long? ReadCount { get; set; }
    public long? ViewCount { get; set; }
    public long? SalesCount { get; set; }
    public decimal? AverageRating { get; set; }
    public int? RatingCount { get; set; }
    public int? Rank { get; set; }
    public decimal? Price { get; set; }
    public string? EvidenceSnippet { get; set; }
}

public sealed class MarketBookSuggestion
{
    public string Title { get; set; } = string.Empty;
    public string? Author { get; set; }
    public string? Publisher { get; set; }
    public string? Isbn { get; set; }
    public int? PublishedYear { get; set; }
    public string Category { get; set; } = string.Empty;
    public string? CoverImageUrl { get; set; }
    public decimal? ReferencePrice { get; set; }
    public long? ReadCount { get; set; }
    public long? ViewCount { get; set; }
    public long? SalesCount { get; set; }
    public decimal? AverageRating { get; set; }
    public int? RatingCount { get; set; }
    public int? BestRank { get; set; }
    public int SourceCount { get; set; }
    public decimal Score { get; set; }
    public decimal Confidence { get; set; }
    public string Priority { get; set; } = string.Empty;
    public string Reason { get; set; } = string.Empty;
    public IReadOnlyList<MarketBookSourceReference> Sources { get; set; } = [];
}

public sealed class MarketBookWebResult
{
    public string Title { get; set; } = string.Empty;
    public string SourceName { get; set; } = string.Empty;
    public string SourceUrl { get; set; } = string.Empty;
    public string? Snippet { get; set; }
    public DateTimeOffset? CapturedAt { get; set; }
}

public sealed class MarketBookSourceStatus
{
    public string SourceName { get; set; } = string.Empty;
    public string Status { get; set; } = "Chưa có dữ liệu";
    public int ResultCount { get; set; }
    public int BookCount { get; set; }
    public DateTimeOffset? LastCapturedAt { get; set; }
    public DateTimeOffset? LastImportedAt { get; set; }
    public string? Error { get; set; }
    public bool IsAutomaticConnection { get; set; }
}

public sealed class MarketBookAnalysisResult
{
    public Guid AnalysisId { get; set; }
    public string Category { get; set; } = string.Empty;
    public DateTimeOffset AnalyzedAt { get; set; }
    public int ImportedRecordCount { get; set; }
    public int SuggestedBookCount { get; set; }
    public int HighlyRecommendedCount { get; set; }
    public int SourceCount { get; set; }
    public IReadOnlyList<MarketBookScoringCriterion> ScoringCriteria { get; set; } = [];
    public string Summary { get; set; } = string.Empty;
    public IReadOnlyList<MarketBookSourceStatus> Sources { get; set; } = [];
    public IReadOnlyList<MarketBookWebResult> WebResults { get; set; } = [];
    public IReadOnlyList<MarketBookSuggestion> Suggestions { get; set; } = [];
}

public sealed class MarketBookScoringCriterion
{
    public string Name { get; set; } = string.Empty;
    public decimal Weight { get; set; }
}

public sealed class MarketBookAnalysisHistoryItem
{
    public Guid AnalysisId { get; set; }
    public string Category { get; set; } = string.Empty;
    public DateTimeOffset AnalyzedAt { get; set; }
    public int ImportedRecordCount { get; set; }
    public int SuggestedBookCount { get; set; }
}
