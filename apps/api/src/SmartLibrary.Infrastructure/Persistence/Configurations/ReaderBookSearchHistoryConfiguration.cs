using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using SmartLibrary.Domain.Entities;

namespace SmartLibrary.Infrastructure.Persistence.Configurations;

public sealed class ReaderBookSearchHistoryConfiguration : IEntityTypeConfiguration<ReaderBookSearchHistory>
{
    public void Configure(EntityTypeBuilder<ReaderBookSearchHistory> builder)
    {
        builder.ToTable("reader_book_search_history");
        builder.HasKey(item => item.Id);
        builder.Property(item => item.Topic).HasMaxLength(40).IsRequired();
        builder.Property(item => item.Question).HasMaxLength(4000).IsRequired();
        builder.Property(item => item.Answer).HasMaxLength(20000).IsRequired();
        builder.Property(item => item.SourcesJson).HasColumnType("jsonb").IsRequired();
        builder.HasIndex(item => item.CreatedAt);
        builder.HasIndex(item => item.UserId);
    }
}
