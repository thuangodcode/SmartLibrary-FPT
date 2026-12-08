using System.Globalization;
using System.Text;
using System.Text.Json;
using SmartLibrary.Application.Common;
using SmartLibrary.Application.Features.Ai;
using SmartLibrary.Domain.Entities;

namespace SmartLibrary.Application.Features.MarketResearch;

public sealed class MarketBookAnalysisService
{
    private static readonly string[] SupportedSources = ["Waka", "Ebook365", "Fahasa", "Tiki", "Google Books", "Open Library", "SearXNG"];
    private static readonly (string Name, decimal Weight)[] ScoringCriteria =
    [
        ("Điểm đánh giá công khai", 70m),
        ("Số lượng đánh giá công khai", 30m)
    ];

    private readonly AiSettingsService _settings;
    private readonly IGeminiClient _ai;
    private readonly IMarketBookAnalysisRepository _repository;
    private readonly MarketBookDiscoveryService _discovery;

    public MarketBookAnalysisService(
        AiSettingsService settings,
        IGeminiClient ai,
        IMarketBookAnalysisRepository repository,
        MarketBookDiscoveryService discovery)
    {
        _settings = settings;
        _ai = ai;
        _repository = repository;
        _discovery = discovery;
    }

    public async Task<Result<MarketBookAnalysisResult>> CollectAndAnalyzeAsync(
        string category,
        string? searchText,
        string role,
        Guid? userId,
        CancellationToken ct = default)
    {
        if (!AiSettingsService.IsStaff(role))
            return Result<MarketBookAnalysisResult>.Failure("Chỉ Thủ thư hoặc Admin được thu thập xu hướng sách.");
        var settings = await _settings.GetEntityAsync(ct);
        if (!settings.IsEnabled || !settings.LibrarianAiEnabled)
            return Result<MarketBookAnalysisResult>.Failure("Dịch vụ AI đề xuất nhập sách chưa được Admin bật.");
        var discovered = await _discovery.DiscoverAsync(category, searchText, ct);
        if (!discovered.IsSuccess)
            return Result<MarketBookAnalysisResult>.Failure(discovered.Error ?? "Không thu thập được dữ liệu từ các nguồn.");
        return await AnalyzeAsync(new MarketBookAnalysisRequest { Category = category, SearchText = searchText, Records = discovered.Data! }, role, userId, ct,
            new HashSet<string>(["Google Books", "Open Library", "SearXNG"], StringComparer.OrdinalIgnoreCase));
    }

    public async Task<Result<MarketBookAnalysisResult>> AnalyzeAsync(
        MarketBookAnalysisRequest request,
        string role,
        Guid? userId,
        CancellationToken ct = default,
        IReadOnlySet<string>? automaticSources = null)
    {
        if (!AiSettingsService.IsStaff(role))
            return Result<MarketBookAnalysisResult>.Failure("Chỉ Thủ thư hoặc Admin được phân tích thị trường sách.");
        if (request.Records.Count is < 1 or > 1000)
            return Result<MarketBookAnalysisResult>.Failure("Tệp dữ liệu cần có từ 1 đến 1.000 dòng sách.");

        var settings = await _settings.GetEntityAsync(ct);
        if (!settings.IsEnabled || !settings.LibrarianAiEnabled)
            return Result<MarketBookAnalysisResult>.Failure("Dịch vụ AI đề xuất nhập sách chưa được Admin bật.");
        var credential = await _settings.ResolveForAskAsync(role, userId, ct);
        if (!credential.IsSuccess)
            return Result<MarketBookAnalysisResult>.Failure(credential.Error ?? "Chưa cấu hình nhà cung cấp AI.");

        if (string.IsNullOrWhiteSpace(request.Category) && string.IsNullOrWhiteSpace(request.SearchText))
            return Result<MarketBookAnalysisResult>.Failure("Hãy chọn danh mục hoặc nhập thông tin sách cần tìm.");
        var requestedCategory = string.IsNullOrWhiteSpace(request.Category) ? request.SearchText!.Trim() : request.Category.Trim();
        var records = new List<MarketBookMarketRecord>();
        foreach (var row in request.Records)
        {
            var validationError = ValidateRecord(row);
            if (validationError is not null)
                return Result<MarketBookAnalysisResult>.Failure(validationError);
            if (!string.IsNullOrWhiteSpace(request.Category) && !SameText(row.Category, requestedCategory))
                continue;
            records.Add(row);
        }

        var searchRows = records.Where(row => row.SourceName.Equals("SearXNG", StringComparison.OrdinalIgnoreCase)).ToList();
        var webResults = searchRows.Select(row => new MarketBookWebResult
            {
                Title = row.Title,
                SourceName = DisplaySourceName(row),
                SourceUrl = row.SourceUrl,
                Snippet = row.EvidenceSnippet,
                CapturedAt = row.CapturedAt
            }).ToList();
        if (searchRows.Count > 0)
        {
            var extractedBooks = await ExtractBooksFromSearchAsync(credential.Data!, requestedCategory, request.SearchText, searchRows, records, ct);
            records = records.Where(row => !row.SourceName.Equals("SearXNG", StringComparison.OrdinalIgnoreCase))
                .Concat(extractedBooks).ToList();
        }

        var existingBooks = await _repository.GetLibraryBookIdentitiesAsync(ct);
        var existingIsbns = existingBooks
            .Select(book => DigitsOnly(book.Isbn))
            .Where(isbn => isbn.Length > 0)
            .ToHashSet(StringComparer.Ordinal);
        var existingTitles = existingBooks
            .Select(book => Normalize(book.Title))
            .Where(title => title.Length > 0)
            .ToHashSet(StringComparer.Ordinal);

        var excludedCount = 0;
        var externalRecords = new List<MarketBookMarketRecord>();
        foreach (var row in records)
        {
            var isbn = DigitsOnly(row.Isbn);
            if (existingTitles.Contains(Normalize(row.Title)) || (isbn.Length > 0 && existingIsbns.Contains(isbn)))
            {
                excludedCount++;
                continue;
            }
            externalRecords.Add(row);
        }

        var analyzedAt = DateTimeOffset.UtcNow;
        var sourceStatuses = BuildSourceStatuses(request.Records, records, analyzedAt, automaticSources ?? new HashSet<string>(StringComparer.OrdinalIgnoreCase));
        var marketVerifiedIdentities = automaticSources?.Contains("SearXNG") == true
            ? externalRecords
                .Where(row => row.SourceName.Equals("SearXNG", StringComparison.OrdinalIgnoreCase)
                    && !string.IsNullOrWhiteSpace(row.EvidenceSnippet))
                .Select(BookIdentity)
                .ToHashSet(StringComparer.Ordinal)
            : null;
        var groups = externalRecords
            .GroupBy(row => BookIdentity(row), StringComparer.Ordinal)
            .Where(group => marketVerifiedIdentities is null || marketVerifiedIdentities.Contains(group.Key))
            .Select(group => BuildSuggestion(group.ToList(), records, analyzedAt))
            .OrderByDescending(book => book.Sources.Any(source => source.SourceName == "SearXNG"))
            .ThenByDescending(book => book.Score)
            .ThenBy(book => book.Title, StringComparer.OrdinalIgnoreCase)
            .Take(50)
            .ToList();

        var aiSummary = string.Empty;
        if (groups.Count > 0)
            aiSummary = await GenerateMarketSummaryAsync(credential.Data!, requestedCategory, groups, ct);
        var summary = groups.Count == 0
            ? records.Count == 0
                ? "Không có dòng dữ liệu thị trường thuộc danh mục đã chọn. Chưa có sách nào được đề xuất."
                : excludedCount > 0
                    ? $"Đã loại {excludedCount} đầu sách trùng với catalog thư viện. Các sách còn lại được xếp theo đánh giá công khai nếu nguồn có cung cấp; dữ liệu này không đại diện cho lượt bán tại Việt Nam."
                    : "Đã tìm thấy metadata sách mới, nhưng nguồn miễn phí không cung cấp đủ đánh giá công khai để xếp hạng. Không suy đoán lượt bán hoặc lượt đọc."
            : string.IsNullOrWhiteSpace(aiSummary)
                ? $"Đã đối chiếu {externalRecords.Count} bản ghi sách mới thuộc {sourceStatuses.Count(source => source.BookCount > 0)} nguồn. Danh sách chỉ gồm đầu sách chưa có trong catalog; điểm chỉ dựa trên đánh giá công khai khi nguồn cung cấp, không phải số liệu bán tại Việt Nam."
                : aiSummary;

        var result = new MarketBookAnalysisResult
        {
            AnalysisId = Guid.NewGuid(),
            Category = requestedCategory,
            AnalyzedAt = analyzedAt,
            ImportedRecordCount = records.Count,
            SuggestedBookCount = groups.Count,
            HighlyRecommendedCount = groups.Count(book => book.Score >= 90 && book.Confidence >= 50),
            SourceCount = sourceStatuses.Count(source => source.BookCount > 0),
            ScoringCriteria = ScoringCriteria.Select(criterion => new MarketBookScoringCriterion
            {
                Name = criterion.Name,
                Weight = criterion.Weight
            }).ToList(),
            Summary = summary,
            Sources = sourceStatuses,
            WebResults = webResults,
            Suggestions = groups
        };

        await _repository.SaveAsync(new AiMarketBookAnalysis
        {
            Id = result.AnalysisId,
            RequestedBy = userId,
            Category = requestedCategory,
            ImportedRecordCount = records.Count,
            SuggestedBookCount = groups.Count,
            ResultJson = JsonSerializer.Serialize(result)
        }, ct);

        return Result<MarketBookAnalysisResult>.Success(result);
    }

    public async Task<IReadOnlyList<MarketBookAnalysisHistoryItem>> GetHistoryAsync(
        string role,
        int limit,
        CancellationToken ct = default)
    {
        if (!AiSettingsService.IsStaff(role))
            return [];
        var rows = await _repository.GetHistoryAsync(Math.Clamp(limit, 1, 50), ct);
        return rows.Select(row => new MarketBookAnalysisHistoryItem
        {
            AnalysisId = row.Id,
            Category = row.Category,
            AnalyzedAt = row.CreatedAt,
            ImportedRecordCount = row.ImportedRecordCount,
            SuggestedBookCount = row.SuggestedBookCount
        }).ToList();
    }

    private async Task<string> GenerateMarketSummaryAsync(
        AiRuntimeCredential credential,
        string category,
        IReadOnlyList<MarketBookSuggestion> books,
        CancellationToken ct)
    {
        try
        {
            var evidence = string.Join("\n", books.Take(50).Select(book =>
                $"- {book.Title} | category={book.Category} | " +
                $"read={book.ReadCount?.ToString(CultureInfo.InvariantCulture) ?? "NA"} | " +
                $"views={book.ViewCount?.ToString(CultureInfo.InvariantCulture) ?? "NA"} | " +
                $"sales={book.SalesCount?.ToString(CultureInfo.InvariantCulture) ?? "NA"} | " +
                $"rating={book.AverageRating?.ToString(CultureInfo.InvariantCulture) ?? "NA"} " +
                $"({book.RatingCount?.ToString(CultureInfo.InvariantCulture) ?? "NA"}) | sources={string.Join(",", book.Sources.Select(source => source.SourceName))} | " +
                string.Join(" | ", book.Sources.Select(source => $"url={source.SourceUrl}"))));
            var prompt = $"""
            Bạn phân tích xu hướng sách Việt Nam cho thủ thư từ kết quả tìm kiếm web và metadata sách công khai.
            Chỉ dùng dữ liệu trong danh sách dưới đây; không sử dụng, suy luận hoặc nhắc đến dữ liệu mượn, độc giả, tồn kho hay đánh giá nội bộ của thư viện.
            Danh mục đang phân tích: {category}
            Nhiệm vụ: xác định sách cụ thể xuất hiện trong snippet SearXNG, tác giả nếu được nêu, và bằng chứng/ngày của bài viết. Chỉ ưu tiên kết quả liên quan trực tiếp danh mục.
            Bỏ qua kết quả có ngày cũ hơn 2 tháng so với hiện tại ({DateTimeOffset.UtcNow:yyyy-MM-dd}). Không coi metadata Google Books/Open Library tự nó là bằng chứng sách bán chạy.
            Không bịa tên sách, tác giả, ngày, lượt bán, lượt đọc, đánh giá hoặc URL. Chỉ dùng URL đính kèm từng nguồn.
            Tóm tắt ngắn bằng tiếng Việt sách nào đáng cân nhắc và bằng chứng nào còn thiếu. Không tạo thêm sách ngoài danh sách.

            DỮ LIỆU THỊ TRƯỜNG:
            {evidence}
            """;
            return (await _ai.GenerateAsync(
                credential.Provider, credential.ApiKey, credential.ChatModel, prompt, credential.BaseUrl, ct)).Trim();
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            return string.Empty;
        }
        catch
        {
            return string.Empty;
        }
    }

    private async Task<IReadOnlyList<MarketBookMarketRecord>> ExtractBooksFromSearchAsync(
        AiRuntimeCredential credential,
        string category,
        string? searchText,
        IReadOnlyList<MarketBookMarketRecord> searchRows,
        IReadOnlyList<MarketBookMarketRecord> metadataRows,
        CancellationToken ct)
    {
        try
        {
            var sources = searchRows.Take(40).Select(row => new
            {
                row.Title,
                row.SourceUrl,
                EvidenceSnippet = row.EvidenceSnippet is { Length: > 1200 } snippet ? snippet[..1200] : row.EvidenceSnippet,
                row.PublishedYear
            }).ToList();
            var sourceJson = JsonSerializer.Serialize(sources);
            var prompt = $"""
            Trích xuất các ĐẦU SÁCH cụ thể được nhắc đến trong kết quả tìm kiếm web bên dưới.
            Danh mục cần tìm: {category}. Yêu cầu cụ thể: {searchText}. Ngày hiện tại: {DateTimeOffset.Now:yyyy-MM-dd}.
            Bỏ qua bài có ngày cũ hơn 2 tháng; nếu không xác định được ngày thì chỉ giữ nếu tiêu đề/nội dung thể hiện rõ là xu hướng hiện tại.
            Không xem tiêu đề bài báo là tên sách. Không bịa tên, tác giả, ISBN, số bán, ngày hoặc nguồn.
            Chỉ trả JSON array thuần gồm object có các trường title, author (hoặc null), reason (bằng chứng ngắn từ snippet), sourceUrl (URL chính xác từ kết quả).
            Nếu một đầu sách xuất hiện ở nhiều URL, trả một object cho từng URL để hệ thống đếm được số website độc lập.
            Chỉ dùng sourceUrl tồn tại nguyên văn trong dữ liệu đầu vào. Tối đa 20 đầu sách và 40 bản ghi sách-nguồn, liên quan trực tiếp danh mục.
            Nếu không tìm thấy tên sách cụ thể, trả [].

            KẾT QUẢ TÌM KIẾM:
            {sourceJson}
            """;
            var response = await _ai.GenerateAsync(credential.Provider, credential.ApiKey, credential.ChatModel, prompt, credential.BaseUrl, ct);
            var jsonStart = response.IndexOf('[');
            var jsonEnd = response.LastIndexOf(']');
            if (jsonStart < 0 || jsonEnd < jsonStart) return [];
            using var document = JsonDocument.Parse(response[jsonStart..(jsonEnd + 1)]);
            var allowedSources = searchRows.ToDictionary(row => row.SourceUrl, StringComparer.OrdinalIgnoreCase);
            var output = new List<MarketBookMarketRecord>();
            foreach (var candidate in document.RootElement.EnumerateArray().Take(40))
            {
                var title = JsonString(candidate, "title");
                var sourceUrl = JsonString(candidate, "sourceUrl");
                if (string.IsNullOrWhiteSpace(title) || title.Length > 300 || string.IsNullOrWhiteSpace(sourceUrl)
                    || !allowedSources.TryGetValue(sourceUrl, out var source)) continue;
                var evidence = JsonString(candidate, "reason");
                var author = JsonString(candidate, "author");
                var candidateRow = new MarketBookMarketRecord
                {
                    SourceName = "SearXNG", Title = title.Trim(), Author = author,
                    Category = category, SourceUrl = source.SourceUrl,
                    EvidenceSnippet = string.IsNullOrWhiteSpace(evidence) ? source.EvidenceSnippet : evidence,
                    PublishedYear = source.PublishedYear, CapturedAt = source.CapturedAt
                };
                output.Add(candidateRow);
                var metadata = metadataRows.FirstOrDefault(row =>
                    !row.SourceName.Equals("SearXNG", StringComparison.OrdinalIgnoreCase)
                    && Normalize(row.Title) == Normalize(candidateRow.Title));
                if (metadata is not null) output.Add(metadata);
            }
            return output;
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
        catch { return []; }
    }

    private static string? JsonString(JsonElement element, string property)
        => element.ValueKind == JsonValueKind.Object && element.TryGetProperty(property, out var value)
            && value.ValueKind == JsonValueKind.String ? value.GetString() : null;

    private static MarketBookSuggestion BuildSuggestion(
        IReadOnlyList<MarketBookMarketRecord> records,
        IReadOnlyList<MarketBookMarketRecord> categoryRecords,
        DateTimeOffset importedAt)
    {
        var distinctSources = records
            .GroupBy(SourceIdentity, StringComparer.OrdinalIgnoreCase)
            .Select(group =>
            {
                var latest = group.OrderByDescending(row => row.CapturedAt).First();
                if (latest.SourceName.Equals("SearXNG", StringComparison.OrdinalIgnoreCase))
                    latest.EvidenceSnippet = string.Join(" | ", group.Select(row => row.EvidenceSnippet)
                        .Where(value => !string.IsNullOrWhiteSpace(value)).Distinct(StringComparer.Ordinal).Take(3));
                return latest;
            })
            .ToList();
        var ratingRows = distinctSources.Where(row => row.AverageRating.HasValue && row.RatingCount.HasValue).ToList();
        var ratingValues = ratingRows.Select(row =>
        {
            var maxReviews = categoryRecords
                .Where(item => item.SourceName.Equals(row.SourceName, StringComparison.OrdinalIgnoreCase) && item.RatingCount.HasValue)
                .Max(item => item.RatingCount!.Value);
            var ratingScore = Math.Clamp((double)row.AverageRating!.Value / 5d, 0d, 1d) * 70d;
            var reviewVolumeScore = NormalizeCount(row.RatingCount!.Value, maxReviews) * 0.3d;
            return ratingScore + reviewVolumeScore;
        }).ToList();
        var metrics = new List<(decimal Weight, double Score)>();
        if (ratingValues.Count > 0) metrics.Add((100m, ratingValues.Average()));
        var totalWeight = metrics.Sum(metric => metric.Weight);
        var score = totalWeight == 0
            ? 0m
            : Math.Round(metrics.Sum(metric => metric.Weight * (decimal)metric.Score) / totalWeight, 1);
        var sourceReferences = distinctSources.Select(row => new MarketBookSourceReference
        {
            SourceName = DisplaySourceName(row),
            SourceUrl = row.SourceUrl,
            CapturedAt = row.CapturedAt,
            ImportedAt = importedAt,
            ReadCount = row.ReadCount,
            ViewCount = row.ViewCount,
            SalesCount = row.SalesCount,
            AverageRating = row.AverageRating,
            RatingCount = row.RatingCount,
            Rank = row.Rank,
            Price = row.Price,
            EvidenceSnippet = row.EvidenceSnippet
        }).ToList();
        var latest = distinctSources.OrderByDescending(row => row.CapturedAt ?? DateTimeOffset.MinValue).First();
        var authors = distinctSources.Select(row => row.Author).FirstOrDefault(value => !string.IsNullOrWhiteSpace(value));
        var publishers = distinctSources.Select(row => row.Publisher).FirstOrDefault(value => !string.IsNullOrWhiteSpace(value));
        var category = distinctSources.Select(row => row.Category).FirstOrDefault(value => !string.IsNullOrWhiteSpace(value)) ?? "";
        var ratingCount = ratingRows.Sum(row => row.RatingCount ?? 0);
        var ratings = ratingRows.Where(row => row.RatingCount > 0).ToList();
        var weightedRating = ratings.Count == 0
            ? (decimal?)null
            : ratings.Sum(row => row.AverageRating!.Value * row.RatingCount!.Value) / ratings.Sum(row => row.RatingCount!.Value);

        var priority = totalWeight == 0 ? "Chưa đủ dữ liệu đánh giá" : score switch
        {
            >= 90 => "Rất nên nhập",
            >= 80 => "Nên ưu tiên nhập",
            >= 65 => "Có tiềm năng",
            >= 50 => "Cần cân nhắc",
            _ => "Chưa nên ưu tiên"
        };
        var reasons = new List<string>();
        var searchEvidence = distinctSources.Where(row => row.SourceName.Equals("SearXNG", StringComparison.OrdinalIgnoreCase))
            .Select(row => row.EvidenceSnippet).FirstOrDefault(snippet => !string.IsNullOrWhiteSpace(snippet));
        if (!string.IsNullOrWhiteSpace(searchEvidence))
            reasons.Add($"xuất hiện trong kết quả tìm kiếm: {searchEvidence[..Math.Min(searchEvidence.Length, 360)]}");
        if (latest.ReadCount is long read) reasons.Add($"{read:N0} lượt đọc");
        else if (latest.ViewCount is long views) reasons.Add($"{views:N0} lượt xem");
        if (weightedRating.HasValue) reasons.Add($"đánh giá công khai {weightedRating:0.0}/5 từ {ratingCount:N0} lượt đánh giá");
        reasons.Add($"đối chiếu được từ {distinctSources.Count} nguồn công khai");
        if (!weightedRating.HasValue) reasons.Add("nguồn không có đánh giá công khai đủ để xếp hạng");

        return new MarketBookSuggestion
        {
            Title = latest.Title,
            Author = authors,
            Publisher = publishers,
            Isbn = distinctSources.Select(row => row.Isbn).FirstOrDefault(value => !string.IsNullOrWhiteSpace(value)),
            PublishedYear = distinctSources.Select(row => row.PublishedYear).FirstOrDefault(value => value.HasValue),
            Category = category,
            CoverImageUrl = distinctSources.Select(row => row.CoverImageUrl).FirstOrDefault(value => !string.IsNullOrWhiteSpace(value)),
            ReferencePrice = distinctSources.Where(row => row.Price.HasValue).Select(row => row.Price).Min(),
            ReadCount = distinctSources.Where(row => row.ReadCount.HasValue).Select(row => row.ReadCount).Max(),
            ViewCount = distinctSources.Where(row => row.ViewCount.HasValue).Select(row => row.ViewCount).Max(),
            SalesCount = distinctSources.Where(row => row.SalesCount.HasValue).Select(row => row.SalesCount).Max(),
            AverageRating = weightedRating,
            RatingCount = ratingCount > 0 ? ratingCount : null,
            BestRank = null,
            SourceCount = distinctSources.Count(row => row.SourceName.Equals("SearXNG", StringComparison.OrdinalIgnoreCase)),
            Score = score,
            Confidence = Math.Round(totalWeight, 0),
            Priority = priority,
            Reason = string.Join("; ", reasons) + ".",
            Sources = sourceReferences
        };
    }

    private static IReadOnlyList<MarketBookSourceStatus> BuildSourceStatuses(
        IReadOnlyList<MarketBookMarketRecord> uploaded,
        IReadOnlyList<MarketBookMarketRecord> categoryRows,
        DateTimeOffset importedAt,
        IReadOnlySet<string> automaticSources)
        => SupportedSources.Select(name =>
        {
            var all = uploaded.Where(row => row.SourceName.Equals(name, StringComparison.OrdinalIgnoreCase)).ToList();
            var filtered = categoryRows.Where(row => row.SourceName.Equals(name, StringComparison.OrdinalIgnoreCase)).ToList();
            return new MarketBookSourceStatus
            {
                SourceName = name,
                Status = all.Count == 0 ? "Chưa có dữ liệu" : filtered.Count == 0 ? "Không có sách trong danh mục" : "Đã nhập dữ liệu",
                ResultCount = name.Equals("SearXNG", StringComparison.OrdinalIgnoreCase) ? all.Count : 0,
                BookCount = filtered.Select(BookIdentity).Distinct(StringComparer.Ordinal).Count(),
                LastCapturedAt = all.Where(row => row.CapturedAt.HasValue).Select(row => row.CapturedAt).Max(),
                LastImportedAt = all.Count > 0 ? importedAt : null,
                IsAutomaticConnection = automaticSources.Contains(name) && all.Count > 0
            };
        }).ToList();

    private static string SourceIdentity(MarketBookMarketRecord row)
    {
        if (!row.SourceName.Equals("SearXNG", StringComparison.OrdinalIgnoreCase))
            return row.SourceName;
        if (!Uri.TryCreate(row.SourceUrl, UriKind.Absolute, out var uri))
            return $"SearXNG|{row.SourceUrl}";
        var host = uri.Host.StartsWith("www.", StringComparison.OrdinalIgnoreCase) ? uri.Host[4..] : uri.Host;
        return $"SearXNG|{host}";
    }

    private static string DisplaySourceName(MarketBookMarketRecord row)
    {
        if (!row.SourceName.Equals("SearXNG", StringComparison.OrdinalIgnoreCase)
            || !Uri.TryCreate(row.SourceUrl, UriKind.Absolute, out var uri))
            return row.SourceName;
        return uri.Host.StartsWith("www.", StringComparison.OrdinalIgnoreCase) ? uri.Host[4..] : uri.Host;
    }

    private static string? ValidateRecord(MarketBookMarketRecord row)
    {
        if (string.IsNullOrWhiteSpace(row.Title) || string.IsNullOrWhiteSpace(row.Category))
            return "Mọi dòng dữ liệu phải có tên sách và danh mục.";
        if (row.Title.Length > 300 || row.Category.Length > 120 || row.SourceName.Length > 80)
            return "Tên sách, danh mục hoặc nguồn vượt quá độ dài cho phép.";
        if (!SupportedSources.Contains(row.SourceName, StringComparer.OrdinalIgnoreCase))
            return $"Nguồn '{row.SourceName}' chưa được hỗ trợ. Chọn Waka, Ebook365, Fahasa hoặc Tiki.";
        if (!Uri.TryCreate(row.SourceUrl, UriKind.Absolute, out var uri) || uri.Scheme != Uri.UriSchemeHttps)
            return $"Đường dẫn nguồn của sách '{row.Title}' phải là liên kết HTTPS.";
        var allowedHost = row.SourceName.ToLowerInvariant() switch
        {
            "waka" => uri.Host.Equals("waka.vn", StringComparison.OrdinalIgnoreCase) || uri.Host.EndsWith(".waka.vn", StringComparison.OrdinalIgnoreCase),
            "ebook365" => uri.Host.Equals("ebook365.vn", StringComparison.OrdinalIgnoreCase) || uri.Host.EndsWith(".ebook365.vn", StringComparison.OrdinalIgnoreCase),
            "fahasa" => uri.Host.Equals("fahasa.com", StringComparison.OrdinalIgnoreCase) || uri.Host.EndsWith(".fahasa.com", StringComparison.OrdinalIgnoreCase),
            "tiki" => uri.Host.Equals("tiki.vn", StringComparison.OrdinalIgnoreCase) || uri.Host.EndsWith(".tiki.vn", StringComparison.OrdinalIgnoreCase),
            "google books" => uri.Host.Equals("books.google.com", StringComparison.OrdinalIgnoreCase) || uri.Host.Equals("google.com", StringComparison.OrdinalIgnoreCase) || uri.Host.EndsWith(".google.com", StringComparison.OrdinalIgnoreCase),
            "open library" => uri.Host.Equals("openlibrary.org", StringComparison.OrdinalIgnoreCase) || uri.Host.EndsWith(".openlibrary.org", StringComparison.OrdinalIgnoreCase),
            "searxng" => uri.Host.Length > 0,
            _ => false
        };
        if (!allowedHost) return $"Liên kết '{row.SourceUrl}' không thuộc website đã chọn ({row.SourceName}).";
        if (row.Price < 0 || row.ReadCount < 0 || row.ViewCount < 0 || row.SalesCount < 0 || row.RatingCount < 0 || row.Rank is < 1)
            return $"Số liệu của sách '{row.Title}' không hợp lệ.";
        if (row.PublishedYear is < 1000 or > 2200)
            return $"Năm xuất bản của sách '{row.Title}' không hợp lệ.";
        if (row.AverageRating is < 0 or > 5)
            return $"Điểm đánh giá của sách '{row.Title}' phải nằm trong khoảng 0–5.";
        return null;
    }

    private static double NormalizeCount(long value, long maximum)
        => maximum <= 0 ? 0 : Math.Clamp(Math.Log(1d + value) / Math.Log(1d + maximum) * 100d, 0d, 100d);

    private static string BookIdentity(MarketBookMarketRecord row)
        => Normalize(row.Title);

    private static string DigitsOnly(string? value)
        => string.Concat((value ?? string.Empty).Where(char.IsDigit));

    private static bool SameText(string left, string right)
        => Normalize(left) == Normalize(right);

    private static string Normalize(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return string.Empty;
        var decomposed = value.Trim().Normalize(NormalizationForm.FormD);
        var builder = new StringBuilder(decomposed.Length);
        foreach (var character in decomposed)
        {
            if (CharUnicodeInfo.GetUnicodeCategory(character) == UnicodeCategory.NonSpacingMark)
                continue;
            if (char.IsLetterOrDigit(character))
                builder.Append(char.ToLowerInvariant(character));
        }
        return builder.ToString().Normalize(NormalizationForm.FormC);
    }
}
