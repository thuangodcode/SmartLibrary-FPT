using SmartLibrary.Domain.Enums;

namespace SmartLibrary.Domain.Rules;

public static class AcquisitionWorkflowRules
{
    public static bool CanMarkInTransit(
        AcquisitionStatus status,
        AcquisitionPaymentTerms paymentTerms,
        decimal approvedTotalVnd,
        decimal fundsHandedToLibrarianVnd)
    {
        if (status != AcquisitionStatus.Approved)
            return false;

        return paymentTerms != AcquisitionPaymentTerms.Prepay || fundsHandedToLibrarianVnd >= approvedTotalVnd;
    }
}
