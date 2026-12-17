using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using SmartLibrary.Domain.Entities;

namespace SmartLibrary.Infrastructure.Persistence.Configurations;

public sealed class AiMarketBookAnalysisConfiguration : IEntityTypeConfiguration<AiMarketBookAnalysis>
{
    public void Configure(EntityTypeBuilder<AiMarketBookAnalysis> builder)
    {
        builder.ToTable("ai_market_book_analyses");
        builder.HasKey(item => item.Id);
        builder.Property(item => item.Category).HasMaxLength(120).IsRequired();
        builder.Property(item => item.ResultJson).HasColumnType("jsonb").IsRequired();
        builder.HasIndex(item => item.CreatedAt);
        builder.HasIndex(item => item.RequestedBy);
    }
}
