using SmartLibrary.Domain.Enums;
using SmartLibrary.Domain.Rules;

namespace SmartLibrary.UnitTests.Features.Acquisitions;

public sealed class AcquisitionWorkflowRulesTests
{
    [Theory]
    [InlineData(AcquisitionStatus.Approved, AcquisitionPaymentTerms.Prepay, 100_000, 0, false)]
    [InlineData(AcquisitionStatus.Approved, AcquisitionPaymentTerms.Prepay, 100_000, 99_999, false)]
    [InlineData(AcquisitionStatus.Approved, AcquisitionPaymentTerms.Prepay, 100_000, 100_000, true)]
    [InlineData(AcquisitionStatus.Approved, AcquisitionPaymentTerms.Prepay, 100_000, 120_000, true)]
    [InlineData(AcquisitionStatus.Approved, AcquisitionPaymentTerms.PayAfterInspection, 100_000, 0, true)]
    [InlineData(AcquisitionStatus.InTransit, AcquisitionPaymentTerms.Prepay, 100_000, 100_000, false)]
    [InlineData(AcquisitionStatus.PendingApproval, AcquisitionPaymentTerms.PayAfterInspection, 100_000, 100_000, false)]
    public void CanMarkInTransitEnforcesApprovalAndSelectedPaymentTerms(
        AcquisitionStatus status,
        AcquisitionPaymentTerms paymentTerms,
        decimal approvedTotalVnd,
        decimal fundsHandedToLibrarianVnd,
        bool expected)
    {
        Assert.Equal(expected, AcquisitionWorkflowRules.CanMarkInTransit(status, paymentTerms, approvedTotalVnd, fundsHandedToLibrarianVnd));
    }
}
