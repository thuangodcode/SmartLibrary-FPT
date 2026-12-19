using SmartLibrary.Domain.Common;
using SmartLibrary.Domain.Enums;

namespace SmartLibrary.Domain.Entities;

public class AcquisitionRequest : BaseEntity
{
    public string Code { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public AcquisitionType Type { get; set; } = AcquisitionType.Purchase;
    public AcquisitionSource Source { get; set; } = AcquisitionSource.Domestic;
    public AcquisitionChannel Channel { get; set; } = AcquisitionChannel.DirectSupplier;

    // Rule 1 & 2: 1 request = 1 supplier/website, locked after Admin approval
    public string SupplierName { get; set; } = string.Empty;
    public string? SellerCountry { get; set; }
    public string? WebsiteName { get; set; }
    public string? ProductUrl { get; set; }
    public string? OrderCode { get; set; }

    // Donation source tracking
    public string? DonorName { get; set; }

    // Currency & fees
    public string Currency { get; set; } = "VND";
    public decimal ExchangeRate { get; set; } = 1m;
    public decimal ShippingFee { get; set; }
    public decimal TaxFee { get; set; }
    public decimal EstimatedTotalVnd { get; set; }
    public decimal ApprovedTotalVnd { get; set; }
    public decimal ActualPaidVnd { get; set; }
    public decimal RefundRequiredVnd { get; set; }
    public decimal RefundReceivedVnd { get; set; }

    public string? QuoteUrl { get; set; }
    public string? Reason { get; set; }
    public string Priority { get; set; } = "Normal";
    public DateTime? ExpectedDeliveryDate { get; set; }

    // Dual independent statuses (Rule 3)
    public AcquisitionStatus Status { get; set; } = AcquisitionStatus.Draft;
    public AcquisitionPaymentStatus PaymentStatus { get; set; } = AcquisitionPaymentStatus.Unpaid;
    public AcquisitionPaymentTerms PaymentTerms { get; set; } = AcquisitionPaymentTerms.Prepay;

    public Guid CreatedById { get; set; }
    public Guid? ApprovedById { get; set; }
    public DateTime? ApprovedAt { get; set; }
    public string? AdminNote { get; set; }
    public Guid? ParentRequestId { get; set; }

    public bool IsDeleted { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;

    public ICollection<AcquisitionRequestItem> Items { get; set; } = new List<AcquisitionRequestItem>();
    public ICollection<AcquisitionReceipt> Receipts { get; set; } = new List<AcquisitionReceipt>();
    public ICollection<AcquisitionPayment> Payments { get; set; } = new List<AcquisitionPayment>();
    public ICollection<AcquisitionFundHandover> FundHandovers { get; set; } = new List<AcquisitionFundHandover>();
    public ICollection<AcquisitionHistory> Histories { get; set; } = new List<AcquisitionHistory>();
}

public class AcquisitionRequestItem : BaseEntity
{
    public Guid AcquisitionRequestId { get; set; }
    public Guid? BookId { get; set; }
    public string BookTitle { get; set; } = string.Empty;
    public string? Author { get; set; }
    public string? Isbn { get; set; }
    public string? Publisher { get; set; }
    public int? PublishYear { get; set; }
    public string? Edition { get; set; }
    public Guid? CategoryId { get; set; }
    public string Language { get; set; } = "vi";
    public string? Description { get; set; }
    public string? CoverImageUrl { get; set; }

    // 4 tracked quantities
    public int ProposedQuantity { get; set; }
    public int ApprovedQuantity { get; set; }
    public int ReceivedQuantity { get; set; }
    public int CancelledQuantity { get; set; }

    public decimal UnitPrice { get; set; }
    public decimal UnitPriceVnd { get; set; }
    public string? CancelReason { get; set; }
    public string? Notes { get; set; }

    public AcquisitionRequest AcquisitionRequest { get; set; } = null!;
}

public class AcquisitionReceipt : BaseEntity
{
    public Guid AcquisitionRequestId { get; set; }
    public int BatchNumber { get; set; }
    public Guid ReceivedById { get; set; }
    public DateTime ReceivedAt { get; set; } = DateTime.UtcNow;
    public string? DeliveryNoteCode { get; set; }
    public string? Notes { get; set; }
    public string? ProofUrl { get; set; }

    public AcquisitionRequest AcquisitionRequest { get; set; } = null!;
    public ICollection<AcquisitionReceiptItem> Items { get; set; } = new List<AcquisitionReceiptItem>();
}

public class AcquisitionReceiptItem : BaseEntity
{
    public Guid AcquisitionReceiptId { get; set; }
    public Guid AcquisitionRequestItemId { get; set; }
    public int DeliveredQuantity { get; set; }
    public int AcceptedQuantity { get; set; }
    public int DamagedQuantity { get; set; }
    public int WrongItemQuantity { get; set; }
    public string? Notes { get; set; }

    public AcquisitionReceipt AcquisitionReceipt { get; set; } = null!;
    public AcquisitionRequestItem AcquisitionRequestItem { get; set; } = null!;
}

public class AcquisitionPayment : BaseEntity
{
    public Guid AcquisitionRequestId { get; set; }
    public AcquisitionPaymentType PaymentType { get; set; } = AcquisitionPaymentType.Payment;
    public decimal AmountVnd { get; set; }
    public decimal OriginalAmount { get; set; }
    public string Currency { get; set; } = "VND";
    public string PaymentMethod { get; set; } = "Chuyển khoản";
    public string? ReferenceCode { get; set; }
    public string? ProofUrl { get; set; }
    public string? Notes { get; set; }
    public DateTime TransactionDate { get; set; } = DateTime.UtcNow;
    public Guid RecordedById { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    public AcquisitionRequest AcquisitionRequest { get; set; } = null!;
}

public class AcquisitionFundHandover : BaseEntity
{
    public Guid AcquisitionRequestId { get; set; }
    public Guid LibrarianId { get; set; }
    public Guid AdminId { get; set; }
    public decimal AmountVnd { get; set; }
    public string PaymentMethod { get; set; } = "Cash";
    public string? ReferenceCode { get; set; }
    public string? ProofUrl { get; set; }
    public string? Notes { get; set; }
    public DateTime HandedOverAt { get; set; } = DateTime.UtcNow;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    public AcquisitionRequest AcquisitionRequest { get; set; } = null!;
}

public class AcquisitionHistory : BaseEntity
{
    public Guid AcquisitionRequestId { get; set; }
    public Guid ActorId { get; set; }
    public string ActorName { get; set; } = string.Empty;
    public string Action { get; set; } = string.Empty;
    public string? FromStatus { get; set; }
    public string? ToStatus { get; set; }
    public string? Note { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    public AcquisitionRequest AcquisitionRequest { get; set; } = null!;
}
