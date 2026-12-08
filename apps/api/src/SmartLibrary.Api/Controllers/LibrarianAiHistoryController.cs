using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SmartLibrary.Application.Common;
using SmartLibrary.Application.Features.Rag;
using SmartLibrary.Application.Features.Rag.DTOs;

namespace SmartLibrary.Api.Controllers;

[ApiController]
[Route("api/v1/librarian/ai")]
[Authorize(Policy = "LibrarianOnly")]
public sealed class LibrarianAiHistoryController(IRagBookSearchHistoryRepository history) : ControllerBase
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    [HttpGet("book-search-history")]
    public async Task<IActionResult> BookSearchHistory(
        [FromQuery] DateTimeOffset? from,
        [FromQuery] DateTimeOffset? to,
        [FromQuery] string? search,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 20,
        CancellationToken ct = default)
    {
        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, 100);
        var result = await history.SearchAsync(from?.UtcDateTime, to?.UtcDateTime, search, page, pageSize, ct);
        var dto = new LibrarianBookSearchHistoryPageDto
        {
            Total = result.Total,
            Page = page,
            PageSize = pageSize,
            Items = result.Items.Select(item => new LibrarianBookSearchHistoryItemDto
            {
                Id = item.Id,
                CreatedAt = DateTime.SpecifyKind(item.CreatedAt, DateTimeKind.Utc),
                ReaderName = item.ReaderName,
                ReaderCode = item.ReaderCode,
                Question = item.Question,
                Answer = item.Answer,
                Sources = JsonSerializer.Deserialize<IReadOnlyList<RagSourceDto>>(item.SourcesJson, JsonOptions) ?? []
            }).ToList()
        };
        return Ok(ApiResponse<LibrarianBookSearchHistoryPageDto>.Ok(dto));
    }
}
