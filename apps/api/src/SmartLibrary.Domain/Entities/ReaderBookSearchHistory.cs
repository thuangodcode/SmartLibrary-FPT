using SmartLibrary.Domain.Common;

namespace SmartLibrary.Domain.Entities;

public sealed class ReaderBookSearchHistory : AuditableEntity
{
    public Guid UserId { get; set; }
    public string Topic { get; set; } = "books";
    public string Question { get; set; } = string.Empty;
    public string Answer { get; set; } = string.Empty;
    public string SourcesJson { get; set; } = "[]";
}
