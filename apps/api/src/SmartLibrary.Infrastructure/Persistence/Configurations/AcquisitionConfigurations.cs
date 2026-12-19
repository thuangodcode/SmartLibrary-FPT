using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using SmartLibrary.Domain.Entities;

namespace SmartLibrary.Infrastructure.Persistence.Configurations;

public sealed class AcquisitionRequestConfiguration : IEntityTypeConfiguration<AcquisitionRequest>
{
    public void Configure(EntityTypeBuilder<AcquisitionRequest> builder)
    {
        builder.ToTable("acquisition_requests");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).ValueGeneratedNever();
        builder.Property(x => x.Code).HasMaxLength(40).IsRequired();
        builder.Property(x => x.Title).HasMaxLength(300).IsRequired();
        builder.Property(x => x.Type).HasConversion<string>().HasMaxLength(30);
        builder.Property(x => x.Source).HasConversion<string>().HasMaxLength(30);
        builder.Property(x => x.Channel).HasConversion<string>().HasMaxLength(40);
        builder.Property(x => x.Status).HasConversion<string>().HasMaxLength(40);
        builder.Property(x => x.PaymentStatus).HasConversion<string>().HasMaxLength(40);
        builder.Property(x => x.PaymentTerms).HasConversion<string>().HasMaxLength(40);
        builder.Property(x => x.SupplierName).HasMaxLength(250);
        builder.Property(x => x.SellerCountry).HasMaxLength(120);
        builder.Property(x => x.WebsiteName).HasMaxLength(150);
        builder.Property(x => x.ProductUrl).HasMaxLength(1000);
        builder.Property(x => x.OrderCode).HasMaxLength(120);
        builder.Property(x => x.DonorName).HasMaxLength(250);
        builder.Property(x => x.Currency).HasMaxLength(16);
        builder.Property(x => x.Priority).HasMaxLength(20);
        builder.Property(x => x.QuoteUrl).HasMaxLength(1000);
        builder.Property(x => x.Reason).HasMaxLength(2000);
        builder.Property(x => x.AdminNote).HasMaxLength(2000);
        builder.HasQueryFilter(x => !x.IsDeleted);
        builder.HasMany(x => x.Items).WithOne(x => x.AcquisitionRequest).HasForeignKey(x => x.AcquisitionRequestId).OnDelete(DeleteBehavior.Cascade);
        builder.HasMany(x => x.Receipts).WithOne(x => x.AcquisitionRequest).HasForeignKey(x => x.AcquisitionRequestId).OnDelete(DeleteBehavior.Cascade);
        builder.HasMany(x => x.Payments).WithOne(x => x.AcquisitionRequest).HasForeignKey(x => x.AcquisitionRequestId).OnDelete(DeleteBehavior.Cascade);
        builder.HasMany(x => x.Histories).WithOne(x => x.AcquisitionRequest).HasForeignKey(x => x.AcquisitionRequestId).OnDelete(DeleteBehavior.Cascade);
    }
}

public sealed class AcquisitionRequestItemConfiguration : IEntityTypeConfiguration<AcquisitionRequestItem>
{
    public void Configure(EntityTypeBuilder<AcquisitionRequestItem> builder)
    {
        builder.ToTable("acquisition_request_items");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).ValueGeneratedNever();
        builder.Property(x => x.BookTitle).HasMaxLength(400).IsRequired();
        builder.Property(x => x.Author).HasMaxLength(300);
        builder.Property(x => x.Isbn).HasMaxLength(64);
        builder.Property(x => x.Publisher).HasMaxLength(250);
        builder.Property(x => x.Edition).HasMaxLength(100);
        builder.Property(x => x.Language).HasMaxLength(20);
        builder.Property(x => x.Description).HasMaxLength(4000);
        builder.Property(x => x.CoverImageUrl).HasMaxLength(1000);
        builder.Property(x => x.CancelReason).HasMaxLength(1000);
        builder.Property(x => x.Notes).HasMaxLength(1000);
    }
}

public sealed class AcquisitionReceiptConfiguration : IEntityTypeConfiguration<AcquisitionReceipt>
{
    public void Configure(EntityTypeBuilder<AcquisitionReceipt> builder)
    {
        builder.ToTable("acquisition_receipts");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).ValueGeneratedNever();
        builder.Property(x => x.DeliveryNoteCode).HasMaxLength(120);
        builder.Property(x => x.Notes).HasMaxLength(2000);
        builder.Property(x => x.ProofUrl).HasMaxLength(1000);
        builder.HasMany(x => x.Items).WithOne(x => x.AcquisitionReceipt).HasForeignKey(x => x.AcquisitionReceiptId).OnDelete(DeleteBehavior.Cascade);
    }
}

public sealed class AcquisitionReceiptItemConfiguration : IEntityTypeConfiguration<AcquisitionReceiptItem>
{
    public void Configure(EntityTypeBuilder<AcquisitionReceiptItem> builder)
    {
        builder.ToTable("acquisition_receipt_items");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).ValueGeneratedNever();
        builder.Property(x => x.Notes).HasMaxLength(1000);
        builder.HasOne(x => x.AcquisitionRequestItem).WithMany().HasForeignKey(x => x.AcquisitionRequestItemId).OnDelete(DeleteBehavior.Cascade);
    }
}

public sealed class AcquisitionPaymentConfiguration : IEntityTypeConfiguration<AcquisitionPayment>
{
    public void Configure(EntityTypeBuilder<AcquisitionPayment> builder)
    {
        builder.ToTable("acquisition_payments");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).ValueGeneratedNever();
        builder.Property(x => x.PaymentType).HasConversion<string>().HasMaxLength(30);
        builder.Property(x => x.Currency).HasMaxLength(16);
        builder.Property(x => x.PaymentMethod).HasMaxLength(100);
        builder.Property(x => x.ReferenceCode).HasMaxLength(120);
        builder.Property(x => x.ProofUrl).HasMaxLength(1000);
        builder.Property(x => x.Notes).HasMaxLength(2000);
    }
}

public sealed class AcquisitionFundHandoverConfiguration : IEntityTypeConfiguration<AcquisitionFundHandover>
{
    public void Configure(EntityTypeBuilder<AcquisitionFundHandover> builder)
    {
        builder.ToTable("acquisition_fund_handovers");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).ValueGeneratedNever();
        builder.Property(x => x.AmountVnd).HasPrecision(18, 2);
        builder.Property(x => x.PaymentMethod).HasMaxLength(30);
        builder.Property(x => x.ReferenceCode).HasMaxLength(120);
        builder.Property(x => x.ProofUrl).HasMaxLength(1000);
        builder.Property(x => x.Notes).HasMaxLength(2000);
        builder.HasOne(x => x.AcquisitionRequest).WithMany(x => x.FundHandovers)
            .HasForeignKey(x => x.AcquisitionRequestId).OnDelete(DeleteBehavior.Cascade);
        builder.HasIndex(x => x.AcquisitionRequestId);
    }
}

public sealed class AcquisitionHistoryConfiguration : IEntityTypeConfiguration<AcquisitionHistory>
{
    public void Configure(EntityTypeBuilder<AcquisitionHistory> builder)
    {
        builder.ToTable("acquisition_histories");
        builder.HasKey(x => x.Id);
        builder.Property(x => x.Id).ValueGeneratedNever();
        builder.Property(x => x.ActorName).HasMaxLength(200);
        builder.Property(x => x.Action).HasMaxLength(120).IsRequired();
        builder.Property(x => x.FromStatus).HasMaxLength(40);
        builder.Property(x => x.ToStatus).HasMaxLength(40);
        builder.Property(x => x.Note).HasMaxLength(2000);
    }
}
