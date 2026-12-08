using SmartLibrary.Domain.Common;

namespace SmartLibrary.Domain.Entities;

public sealed class AiMarketBookAnalysis : AuditableEntity
{
    public Guid? RequestedBy { get; set; }
    public string Category { get; set; } = string.Empty;
    public int ImportedRecordCount { get; set; }
    public int SuggestedBookCount { get; set; }
    public string ResultJson { get; set; } = "{}";
}
