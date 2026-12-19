using SmartLibrary.Domain.Common;

namespace SmartLibrary.Domain.Entities;

public sealed class AcquisitionSupplier : AuditableEntity, ISoftDeletable
{
    public string Name { get; set; } = string.Empty;
    public string Country { get; set; } = "Việt Nam";
    public string WebsiteUrl { get; set; } = string.Empty;
    public string Channel { get; set; } = "DirectSupplier";
    public bool IsDeleted { get; set; }
}
