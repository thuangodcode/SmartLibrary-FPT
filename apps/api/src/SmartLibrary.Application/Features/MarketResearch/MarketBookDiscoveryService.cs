using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Configuration;
using SmartLibrary.Application.Common;

namespace SmartLibrary.Application.Features.MarketResearch;

public sealed class MarketBookDiscoveryService(IHttpClientFactory clients, IConfiguration configuration)
{
    private const string SearxngSource = "SearXNG";

    public async Task<Result<IReadOnlyList<MarketBookMarketRecord>>> DiscoverAsync(string category, string? searchText, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(category) && string.IsNullOrWhiteSpace(searchText))
            return Result<IReadOnlyList<MarketBookMarketRecord>>.Failure("Hãy chọn danh mục hoặc nhập thông tin sách cần tìm.");

        var now = DateTimeOffset.Now;
        var currentMonth = $"tháng {now.Month} {now.Year}";
        var requestedCategory = string.IsNullOrWhiteSpace(category) ? searchText!.Trim() : category.Trim();
        var focus = searchText?.Trim();
        var queries = string.IsNullOrWhiteSpace(focus) ? new[]
        {
            $"sách bán chạy {requestedCategory} Việt Nam {currentMonth}",
            $"sách được yêu thích {requestedCategory} Việt Nam {currentMonth}",
            $"sách mới nổi bật {requestedCategory} Việt Nam {currentMonth}",
            $"site:tiki.vn sách bán chạy {requestedCategory} {currentMonth}",
            $"site:fahasa.com sách bán chạy {requestedCategory} {currentMonth}",
            $"site:nhasachphuongnam.com sách {requestedCategory} bán chạy",
            $"site:waka.vn sách {requestedCategory} được yêu thích"
        } : new[]
        {
            $"{focus} sách {category} Việt Nam {currentMonth}",
            $"\"{focus}\" sách {category} review OR bán chạy",
            $"site:tiki.vn {focus} sách {category}",
            $"site:fahasa.com {focus} sách {category}",
            $"site:nhasachphuongnam.com {focus} sách {category}",
            $"site:waka.vn {focus} sách {category}",
            $"{focus} sách {category} tác giả nhà xuất bản"
        };
        var searchTasks = queries.Select(query => SearchSearxngAsync(query, requestedCategory, ct)).ToArray();
        var metadataQuery = string.IsNullOrWhiteSpace(focus) ? requestedCategory : $"{focus} {category}".Trim();
        var googleTask = GetGoogleBooksAsync(metadataQuery, requestedCategory, ct);
        var openLibraryTask = GetOpenLibraryAsync(metadataQuery, requestedCategory, ct);
        await Task.WhenAll(searchTasks.Cast<Task>().Append(googleTask).Append(openLibraryTask));
        var records = searchTasks.SelectMany(task => task.Result)
            .Concat(googleTask.Result)
            .Concat(openLibraryTask.Result)
            .GroupBy(row => row.SourceName.Equals(SearxngSource, StringComparison.OrdinalIgnoreCase)
                ? $"{row.SourceName}|{row.SourceUrl}"
                : $"{Normalize(row.Title)}|{row.Isbn}", StringComparer.Ordinal)
            .Select(group =>
            {
                var first = group.OrderByDescending(row => row.EvidenceSnippet?.Length ?? 0).First();
                if (first.SourceName.Equals(SearxngSource, StringComparison.OrdinalIgnoreCase))
                    first.EvidenceSnippet = string.Join(" | ", group.Select(row => row.EvidenceSnippet)
                        .Where(value => !string.IsNullOrWhiteSpace(value)).Distinct(StringComparer.Ordinal));
                return first;
            })
            .ToList();
        if (records.Count == 0)
            return Result<IReadOnlyList<MarketBookMarketRecord>>.Failure("SearXNG, Google Books và Open Library không trả về đầu sách phù hợp. Hãy kiểm tra Searxng:BaseUrl hoặc thử danh mục khác.");
        return Result<IReadOnlyList<MarketBookMarketRecord>>.Success(records);
    }

    private async Task<IReadOnlyList<MarketBookMarketRecord>> SearchSearxngAsync(string query, string category, CancellationToken ct)
    {
        try
        {
            var configuredBaseUrl = configuration["Searxng:BaseUrl"] ?? "https://smartlibrary-searxng.onrender.com/";
            if (!Uri.TryCreate(configuredBaseUrl, UriKind.Absolute, out var baseUri)) return [];
            var relativeUrl = $"search?q={Uri.EscapeDataString(query)}&format=json&language=vi&time_range=month";
            using var response = await clients.CreateClient().GetAsync(new Uri(baseUri, relativeUrl), ct);
            if (!response.IsSuccessStatusCode) return [];
            await using var stream = await response.Content.ReadAsStreamAsync(ct);
            using var json = await JsonDocument.ParseAsync(stream, cancellationToken: ct);
            if (!json.RootElement.TryGetProperty("results", out var results) || results.ValueKind != JsonValueKind.Array) return [];
            var capturedAt = DateTimeOffset.UtcNow;
            return results.EnumerateArray().Take(10).Select(result =>
            {
                var title = String(result, "title");
                var url = String(result, "url");
                var content = String(result, "content");
                if (string.IsNullOrWhiteSpace(title) || !Uri.TryCreate(url, UriKind.Absolute, out var sourceUri)
                    || sourceUri.Scheme != Uri.UriSchemeHttps)
                    return null;
                var publishedDate = ParsePublishedDate($"{title} {content}");
                if (publishedDate.HasValue && publishedDate.Value < DateTimeOffset.Now.AddMonths(-2)) return null;
                return new MarketBookMarketRecord
                {
                    SourceName = SearxngSource,
                    Title = title.Length > 300 ? title[..300] : title,
                    Category = category,
                    SourceUrl = sourceUri.ToString(),
                    EvidenceSnippet = content,
                    PublishedYear = publishedDate?.Year,
                    CapturedAt = capturedAt
                };
            }).Where(row => row is not null).Cast<MarketBookMarketRecord>().ToList();
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
        catch { return []; }
    }

    private async Task<IReadOnlyList<MarketBookMarketRecord>> GetGoogleBooksAsync(string query, string category, CancellationToken ct)
    {
        try
        {
            var url = "https://www.googleapis.com/books/v1/volumes?q=" + Uri.EscapeDataString(query) + "&maxResults=40&orderBy=relevance&printType=books";
            using var response = await clients.CreateClient().GetAsync(url, ct);
            if (!response.IsSuccessStatusCode) return [];
            await using var stream = await response.Content.ReadAsStreamAsync(ct);
            using var json = await JsonDocument.ParseAsync(stream, cancellationToken: ct);
            if (!json.RootElement.TryGetProperty("items", out var items) || items.ValueKind != JsonValueKind.Array) return [];
            var capturedAt = DateTimeOffset.UtcNow;
            var results = new List<MarketBookMarketRecord>();
            foreach (var item in items.EnumerateArray())
            {
                if (!item.TryGetProperty("volumeInfo", out var info)) continue;
                var title = String(info, "title");
                if (string.IsNullOrWhiteSpace(title)) continue;
                var id = String(item, "id");
                if (string.IsNullOrWhiteSpace(id)) continue;
                var categories = Strings(info, "categories");
                results.Add(new MarketBookMarketRecord
                {
                    SourceName = "Google Books", Title = title, Author = string.Join(", ", Strings(info, "authors")),
                    Publisher = String(info, "publisher"), Isbn = FindIsbn(info), PublishedYear = ParseYear(String(info, "publishedDate")),
                    Category = category, CoverImageUrl = SecureImage(String(info, "imageLinks", "thumbnail")),
                    AverageRating = Decimal(info, "averageRating"), RatingCount = Integer(info, "ratingsCount"),
                    SourceUrl = "https://books.google.com/books?id=" + Uri.EscapeDataString(id), CapturedAt = capturedAt
                });
            }
            return results;
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
        catch { return []; }
    }

    private async Task<IReadOnlyList<MarketBookMarketRecord>> GetOpenLibraryAsync(string query, string category, CancellationToken ct)
    {
        try
        {
            var url = $"https://openlibrary.org/search.json?q={Uri.EscapeDataString(query)}&limit=40&fields=title,author_name,first_publish_year,isbn,publisher,cover_i,key,subject";
            using var request = new HttpRequestMessage(HttpMethod.Get, url);
            request.Headers.UserAgent.ParseAdd("SmartLibraryFPT/1.0 (library book discovery)");
            using var response = await clients.CreateClient().SendAsync(request, ct);
            if (!response.IsSuccessStatusCode) return [];
            await using var stream = await response.Content.ReadAsStreamAsync(ct);
            using var json = await JsonDocument.ParseAsync(stream, cancellationToken: ct);
            if (!json.RootElement.TryGetProperty("docs", out var docs) || docs.ValueKind != JsonValueKind.Array) return [];
            var capturedAt = DateTimeOffset.UtcNow;
            var results = new List<MarketBookMarketRecord>();
            foreach (var doc in docs.EnumerateArray())
            {
                var title = String(doc, "title");
                if (string.IsNullOrWhiteSpace(title)) continue;
                var key = String(doc, "key");
                if (string.IsNullOrWhiteSpace(key)) continue;
                var coverId = Integer(doc, "cover_i");
                results.Add(new MarketBookMarketRecord
                {
                    SourceName = "Open Library", Title = title, Author = string.Join(", ", Strings(doc, "author_name")),
                    Publisher = Strings(doc, "publisher").FirstOrDefault(), Isbn = Strings(doc, "isbn").FirstOrDefault(),
                    PublishedYear = Integer(doc, "first_publish_year"), Category = category,
                    CoverImageUrl = coverId.HasValue ? $"https://covers.openlibrary.org/b/id/{coverId.Value}-M.jpg" : null,
                    SourceUrl = "https://openlibrary.org" + (key.StartsWith('/') ? key : "/" + key), CapturedAt = capturedAt
                });
            }
            return results;
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
        catch { return []; }
    }

    private static string? String(JsonElement element, params string[] path)
    {
        foreach (var part in path)
        {
            if (element.ValueKind != JsonValueKind.Object || !element.TryGetProperty(part, out element)) return null;
        }
        return element.ValueKind == JsonValueKind.String ? element.GetString() : null;
    }

    private static IReadOnlyList<string> Strings(JsonElement element, string property)
        => element.ValueKind == JsonValueKind.Object && element.TryGetProperty(property, out var value) && value.ValueKind == JsonValueKind.Array
            ? value.EnumerateArray().Where(item => item.ValueKind == JsonValueKind.String).Select(item => item.GetString()!).ToList()
            : [];

    private static decimal? Decimal(JsonElement element, string property)
        => element.TryGetProperty(property, out var value) && value.TryGetDecimal(out var parsed) ? parsed : null;

    private static int? Integer(JsonElement element, string property)
        => element.TryGetProperty(property, out var value) && value.TryGetInt32(out var parsed) ? parsed : null;

    private static int? ParseYear(string? value)
        => int.TryParse(value?.Length >= 4 ? value[..4] : value, NumberStyles.None, CultureInfo.InvariantCulture, out var year) ? year : null;

    private static string? FindIsbn(JsonElement info)
    {
        if (!info.TryGetProperty("industryIdentifiers", out var identifiers) || identifiers.ValueKind != JsonValueKind.Array) return null;
        foreach (var identifier in identifiers.EnumerateArray())
        {
            var type = String(identifier, "type");
            if (type is "ISBN_13" or "ISBN_10") return String(identifier, "identifier");
        }
        return null;
    }

    private static string? SecureImage(string? value)
        => Uri.TryCreate(value, UriKind.Absolute, out var uri) ? new UriBuilder(uri) { Scheme = Uri.UriSchemeHttps, Port = -1 }.Uri.ToString() : null;

    private static string Normalize(string value)
        => string.Concat(value.Normalize(NormalizationForm.FormD).Where(character =>
            CharUnicodeInfo.GetUnicodeCategory(character) != UnicodeCategory.NonSpacingMark && char.IsLetterOrDigit(character)))
            .ToLowerInvariant().Normalize(NormalizationForm.FormC);

    private static DateTimeOffset? ParsePublishedDate(string text)
    {
        var iso = Regex.Match(text, @"\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b");
        if (iso.Success && DateTime.TryParseExact(iso.Value, ["yyyy-M-d", "yyyy-MM-dd", "yyyy/M/d", "yyyy/MM/dd"],
                CultureInfo.InvariantCulture, DateTimeStyles.None, out var isoDate))
            return new DateTimeOffset(isoDate, TimeSpan.Zero);

        var vietnamese = Regex.Match(text, @"\b(\d{1,2})\s*(?:thg|tháng)\s*(\d{1,2}),?\s*(20\d{2})\b", RegexOptions.IgnoreCase);
        if (vietnamese.Success && DateTime.TryParseExact(
                $"{vietnamese.Groups[1].Value}/{vietnamese.Groups[2].Value}/{vietnamese.Groups[3].Value}",
                "d/M/yyyy", CultureInfo.InvariantCulture, DateTimeStyles.None, out var vietnameseDate))
            return new DateTimeOffset(vietnameseDate, TimeSpan.Zero);

        var english = Regex.Match(text, @"\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),?\s+(20\d{2})\b", RegexOptions.IgnoreCase);
        if (english.Success && DateTime.TryParseExact(english.Value, ["MMMM d, yyyy", "MMMM d yyyy"],
                CultureInfo.InvariantCulture, DateTimeStyles.None, out var englishDate))
            return new DateTimeOffset(englishDate, TimeSpan.Zero);
        return null;
    }
}
