namespace SmartLibrary.Domain.Enums;

public enum AcquisitionType
{
    Purchase = 0,
    Donation = 1
}

public enum AcquisitionSource
{
    Domestic = 0,
    Foreign = 1
}

public enum AcquisitionChannel
{
    DirectSupplier = 0,
    EcommerceWebsite = 1,
    PublisherWebsite = 2,
    Intermediary = 3
}

public enum AcquisitionStatus
{
    Draft = 0,
    PendingApproval = 1,
    NeedsRevision = 2,
    Approved = 3,
    Receiving = 4,
    Completed = 5,
    PartiallyCompleted = 6,
    Rejected = 7,
    Cancelled = 8,
    InTransit = 9,
    WaitingSupplement = 10
}

public enum AcquisitionPaymentTerms
{
    Prepay = 0,
    PayAfterInspection = 1
}

public enum AcquisitionPaymentStatus
{
    Unpaid = 0,
    PartiallyPaid = 1,
    Paid = 2,
    RefundPending = 3,
    PartiallyRefunded = 4,
    Refunded = 5
}

public enum AcquisitionPaymentType
{
    Payment = 0,
    Refund = 1
}
