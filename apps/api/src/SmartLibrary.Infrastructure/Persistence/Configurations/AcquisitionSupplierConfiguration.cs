using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using SmartLibrary.Domain.Entities;

namespace SmartLibrary.Infrastructure.Persistence.Configurations;

public sealed class AcquisitionSupplierConfiguration : IEntityTypeConfiguration<AcquisitionSupplier>
{
    public void Configure(EntityTypeBuilder<AcquisitionSupplier> builder)
    {
        builder.ToTable("acquisition_suppliers");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).HasColumnName("id");
        builder.Property(x => x.Name).HasColumnName("name").HasMaxLength(200).IsRequired();
        builder.Property(x => x.Country).HasColumnName("country").HasMaxLength(120).IsRequired();
        builder.Property(x => x.WebsiteUrl).HasColumnName("website_url").HasMaxLength(1000).IsRequired();
        builder.Property(x => x.Channel).HasColumnName("channel").HasMaxLength(40).IsRequired();
        builder.Property(x => x.IsDeleted).HasColumnName("is_deleted").HasDefaultValue(false);
        builder.Property(x => x.CreatedAt).HasColumnName("created_at");
        builder.Property(x => x.UpdatedAt).HasColumnName("updated_at");
        builder.HasIndex(x => x.Name).IsUnique().HasFilter("is_deleted = false");
    }
}
