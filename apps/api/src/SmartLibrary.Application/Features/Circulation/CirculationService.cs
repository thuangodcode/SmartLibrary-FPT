using System.Security.Claims;
using System.Text.Json;
using SmartLibrary.Application.Common;
using SmartLibrary.Application.Features.Circulation.DTOs;
using SmartLibrary.Application.Interfaces;
using SmartLibrary.Domain.Entities;
using SmartLibrary.Domain.Enums;

namespace SmartLibrary.Application.Features.Circulation;

public class CirculationService
{
    private readonly ICirculationRepository _repository;
    private readonly IUnitOfWork _unitOfWork;
    private readonly IPayOSPaymentGateway _payOS;

    public CirculationService(
        ICirculationRepository repository,
        IUnitOfWork unitOfWork,
        IPayOSPaymentGateway payOS)
    {
        _repository = repository;
        _unitOfWork = unitOfWork;
        _payOS = payOS;
    }

    public async Task<CirculationStatsDto> GetStatsAsync(CancellationToken ct = default)
    {
        var settings = await _repository.GetSettingsAsync(ct);
        var stats = await _repository.GetStatsAsync(settings.FinePerDay, ct);
        stats.BorrowDays = CirculationRules.BorrowDays(settings, null);
        stats.PickupDaysAhead = settings.PickupDaysAhead;
        stats.PickupMorningStartTime = settings.PickupMorningStartTime.ToString("HH:mm", System.Globalization.CultureInfo.InvariantCulture);
        stats.PickupMorningEndTime = settings.PickupMorningEndTime.ToString("HH:mm", System.Globalization.CultureInfo.InvariantCulture);
        stats.PickupAfternoonStartTime = settings.PickupAfternoonStartTime.ToString("HH:mm", System.Globalization.CultureInfo.InvariantCulture);
        stats.PickupAfternoonEndTime = settings.PickupAfternoonEndTime.ToString("HH:mm", System.Globalization.CultureInfo.InvariantCulture);
        stats.LightDamageCompensationFactor = settings.LightDamageCompensationFactor;
        stats.SevereDamageCompensationFactor = settings.SevereDamageCompensationFactor;
        stats.LostBookCompensationFactor = settings.LostBookCompensationFactor;
        return stats;
    }

    public Task<CirculationSettings> GetPublicBorrowLimitsAsync(CancellationToken ct = default)
        => _repository.GetSettingsAsync(ct);

    public async Task<int> GetBorrowableCopyCountAsync(Guid bookId, CancellationToken ct = default)
    {
        var available = await _repository.CountAvailableCopiesAsync(bookId, ct);
        var held = await _repository.CountReadyReservationsAsync(bookId, Guid.Empty, ct);
        return Math.Max(0, available - held);
    }

    public Task<IReadOnlyList<CirculationReaderOptionDto>> SearchReaderOptionsAsync(
        string? search, CancellationToken ct = default)
    {
        var query = search?.Trim();
        return string.IsNullOrWhiteSpace(query) || query.Length < 2
            ? Task.FromResult<IReadOnlyList<CirculationReaderOptionDto>>([])
            : _repository.SearchReaderOptionsAsync(query, 8, ct);
    }

    public Task<IReadOnlyList<CirculationBookOptionDto>> SearchBookOptionsAsync(
        string? search, CancellationToken ct = default)
    {
        var query = search?.Trim();
        return string.IsNullOrWhiteSpace(query)
            ? Task.FromResult<IReadOnlyList<CirculationBookOptionDto>>([])
            : _repository.SearchBookOptionsAsync(query, 8, ct);
    }

    public async Task<IReadOnlyList<CirculationLoanDto>> GetActiveLoansForReaderKeyAsync(
        string readerKey, CancellationToken ct = default)
    {
        var reader = await _repository.FindReaderAsync(readerKey, ct);
        if (reader is null) return [];
        var settings = await _repository.GetSettingsAsync(ct);
        var (loans, _) = await _repository.GetLoansForReaderAsync(reader.Id, 1, 50, settings, ct);
        return loans.Where(l => l.Status == "Borrowed" || l.Status == "Overdue").ToList();
    }

    public async Task<CirculationLoanListDto> GetLoansAsync(
        string? search, string? status, DateOnly? borrowedFrom, DateOnly? borrowedTo,
        int page, int pageSize, CancellationToken ct = default)
    {
        var settings = await _repository.GetSettingsAsync(ct);
        var safePage = page < 1 ? 1 : page;
        var safeSize = pageSize < 1 ? 8 : Math.Min(pageSize, 50);
        DateTime? borrowedFromUtc = borrowedFrom.HasValue
            ? CirculationRules.StartOfLibraryDateUtc(borrowedFrom.Value)
            : null;
        DateTime? borrowedBeforeUtc = borrowedTo.HasValue
            ? CirculationRules.StartOfLibraryDateUtc(borrowedTo.Value.AddDays(1))
            : null;
        var (items, total) = await _repository.GetLoansAsync(
            search, status, borrowedFromUtc, borrowedBeforeUtc,
            safePage, safeSize, settings.FinePerDay, ct);
        return new CirculationLoanListDto
        {
            Items = items,
            TotalCount = total,
            Page = safePage,
            PageSize = safeSize,
            TotalPages = (int)Math.Ceiling(total / (double)safeSize)
        };
    }

    public async Task<Result<CirculationLoanDto>> GetLoanAsync(Guid id, CancellationToken ct = default)
    {
        var settings = await _repository.GetSettingsAsync(ct);
        var loan = await _repository.GetLoanAsync(id, settings.FinePerDay, ct);
        return loan is null
            ? Result<CirculationLoanDto>.Failure("Không tìm thấy phiếu mượn.")
            : Result<CirculationLoanDto>.Success(loan);
    }

    public async Task<Result<CirculationLoanDto>> GetMyLoanAsync(Guid readerId, Guid id, CancellationToken ct = default)
    {
        if (readerId == Guid.Empty) return Result<CirculationLoanDto>.Failure("Không xác định được tài khoản.");
        var settings = await _repository.GetSettingsAsync(ct);
        var loan = await _repository.GetLoanForReaderAsync(readerId, id, settings, ct);
        return loan is null
            ? Result<CirculationLoanDto>.Failure("Không tìm thấy phiếu mượn trong tài khoản của bạn.")
            : Result<CirculationLoanDto>.Success(loan);
    }

    public async Task<Result<CirculationLoanListDto>> GetMyLoansAsync(Guid readerId, int page, int pageSize, CancellationToken ct = default)
    {
        if (readerId == Guid.Empty)
            return Result<CirculationLoanListDto>.Failure("Không xác định được tài khoản.");
        var settings = await _repository.GetSettingsAsync(ct);
        var safePage = page < 1 ? 1 : page;
        var safeSize = pageSize < 1 ? 8 : Math.Min(pageSize, 50);
        var (items, total) = await _repository.GetLoansForReaderAsync(readerId, safePage, safeSize, settings, ct);
        return Result<CirculationLoanListDto>.Success(new CirculationLoanListDto
        {
            Items = items,
            TotalCount = total,
            Page = safePage,
            PageSize = safeSize,
            TotalPages = (int)Math.Ceiling(total / (double)safeSize)
        });
    }

    public async Task<Result<IReadOnlyList<CirculationFineDto>>> GetMyFinesAsync(Guid readerId, CancellationToken ct = default)
    {
        if (readerId == Guid.Empty)
            return Result<IReadOnlyList<CirculationFineDto>>.Failure("Không xác định được tài khoản.");
        return Result<IReadOnlyList<CirculationFineDto>>.Success(await _repository.GetFinesForReaderAsync(readerId, ct));
    }

    public async Task<ReaderCirculationHistoryDto> GetReaderHistoryAsync(Guid readerId, CancellationToken ct = default)
    {
        var settings = await _repository.GetSettingsAsync(ct);
        var (loans, loanCount) = await _repository.GetLoansForReaderAsync(readerId, 1, 100, settings, ct);
        var reservations = await _repository.GetReservationsForReaderAsync(readerId, ct);
        var fines = await _repository.GetFinesForReaderAsync(readerId, ct);
        return new ReaderCirculationHistoryDto
        {
            Loans = loans,
            LoanTotalCount = loanCount,
            Reservations = reservations,
            Fines = fines
        };
    }

    public async Task<PickupScheduleDto> GetPickupScheduleAsync(Guid? readerId = null, CancellationToken ct = default)
    {
        await ExpireUncollectedPickupsAsync(ct);
        var settings = await _repository.GetSettingsAsync(ct);
        var slots = CirculationRules.PickupSlots(settings, DateTimeOffset.UtcNow);
        var pickupTimes = slots.Select(slot => slot.PickupAt.UtcDateTime).ToArray();
        var requestsBySlot = await _repository.GetPickupRequestCountsAsync(pickupTimes, ct);

        int? readerRemainingQuota = null;
        int? readerCapacity = null;
        if (readerId.HasValue && readerId.Value != Guid.Empty)
        {
            var reader = await _repository.FindReaderAsync(readerId.Value.ToString(), ct);
            if (reader != null)
            {
                var maxBooks = CirculationRules.MaxBooksFor(settings, reader.ReaderType) ?? settings.MaxBooks;
                if (maxBooks.HasValue)
                {
                    readerCapacity = maxBooks.Value;
                    var activeLoans = await _repository.CountActiveLoansAsync(reader.Id, null, ct);
                    readerRemainingQuota = Math.Max(0, maxBooks.Value - activeLoans);
                }
            }
        }

        var availableSlots = slots
            .Select(slot =>
            {
                var capacity = Math.Min(slot.Capacity, readerCapacity ?? slot.Capacity);
                var slotRemaining = Math.Max(0, slot.Capacity - requestsBySlot.GetValueOrDefault(slot.PickupAt.UtcDateTime));
                var remaining = Math.Min(capacity, Math.Min(slotRemaining, readerRemainingQuota ?? capacity));
                return slot with
                {
                    RemainingCapacity = remaining,
                    Capacity = capacity
                };
            })
            .Where(slot => slot.RemainingCapacity > 0)
            .ToList();
        return new PickupScheduleDto(settings.PickupDaysAhead, CirculationRules.PickupSessions(settings), availableSlots);
    }

    // Mượn tại quầy: thủ thư lập phiếu luôn, chiếm bản sao ngay.
    public async Task<Result<CirculationLoanDto>> CheckoutAsync(
        CheckoutRequest request, Guid librarianId, CancellationToken ct = default)
    {
        var barcode = request.Barcode?.Trim() ?? string.Empty;
        if (barcode.Length == 0 && request.BookId.HasValue && request.BookId.Value != Guid.Empty)
        {
            var availableCopy = await _repository.FindAvailableCopyForBookAsync(request.BookId.Value, ct);
            if (availableCopy is null)
                return Result<CirculationLoanDto>.Failure("Đầu sách này hiện không còn bản sao nào sẵn sàng để mượn.");
            barcode = availableCopy.Barcode;
        }

        var check = await PrepareBorrowAsync(request.ReaderKey, barcode, "Nhập thông tin độc giả và đầu sách hoặc mã vạch sách.", ct);
        if (!check.IsSuccess)
            return Result<CirculationLoanDto>.Failure(check.Error!);

        var (reader, copy, _) = check.Data!;
        return await _repository.InTransactionAsync(async () =>
        {
            await _repository.LockBorrowReaderAsync(reader.Id, ct);
            var currentReader = await _repository.FindReaderAsync(reader.Id.ToString(), ct);
            var currentSettings = await _repository.GetSettingsAsync(ct);
            if (currentReader is null)
                return Result<CirculationLoanDto>.Failure("Không tìm thấy độc giả.");
            var readerError = await CheckReaderAsync(currentReader, currentSettings, DateTime.UtcNow, ct);
            if (readerError is not null)
                return Result<CirculationLoanDto>.Failure(readerError);
            var borrowDays = CirculationRules.BorrowDays(currentSettings, copy.Book?.Language);
            var missingDays = CirculationRules.MissingBorrowDays(borrowDays);
            if (missingDays is not null)
                return Result<CirculationLoanDto>.Failure(missingDays);
            if (!await _repository.TryClaimCopyAsync(copy.Id, ct))
                return Result<CirculationLoanDto>.Failure("Bản sao vừa được người khác mượn. Thử lại với bản sao khác.");

            var now = DateTime.UtcNow;
            MarkBorrowed(copy);
            var isMorning = CirculationRules.IsMorning(now, currentSettings);
            var loan = new BorrowRecord
            {
                ReaderId = reader.Id,
                BookCopyId = copy.Id,
                LibrarianId = librarianId == Guid.Empty ? null : librarianId,
                Status = BorrowStatus.Borrowed,
                BorrowDate = now,
                DueDate = CirculationRules.CalculateDueDate(now, borrowDays, isMorning, currentSettings),
                ReturnQrToken = GenerateReturnQrToken(),
                Notes = "Thủ thư lập phiếu tại quầy."
            };
            await _repository.AddLoanAsync(loan, ct);
            await AddExternalServiceFeeAsync(loan, currentReader, currentSettings, renewal: false, ct);
            await CompleteReservationAsync(reader.Id, copy.BookId, now, ct);
            await NotifyAsync(reader.Id, "Đã mượn sách",
                $"Bạn đã mượn “{copy.Book?.Title}”. Bắt đầu: {FormatPickup(loan.BorrowDate)}. Hạn trả: {FormatPickup(loan.DueDate)}.", "borrow", ct, entityId: loan.Id);
            await _unitOfWork.SaveChangesAsync(ct);
            await _repository.NotifyShelfRestockIfNeededAsync(copy.BookId, copy.Book?.Title, ct);
            await _unitOfWork.SaveChangesAsync(ct);
            return Result<CirculationLoanDto>.Success((await _repository.GetLoanAsync(loan.Id, currentSettings.FinePerDay, ct))!);
        }, ct);
    }

    // Độc giả chọn giờ nhận; bản sao được giữ nguyên tử ngay khi gửi yêu cầu.
    public async Task<Result<CirculationLoanDto>> RequestBorrowAsync(
        Guid readerId, BorrowRequest request, CancellationToken ct = default)
    {
        if (readerId == Guid.Empty)
            return Result<CirculationLoanDto>.Failure("Không xác định được tài khoản.");

        var barcode = request.Barcode?.Trim() ?? string.Empty;
        if (barcode.Length == 0)
            return Result<CirculationLoanDto>.Failure("Nhập mã vạch sách cần mượn.");
        var copy = await _repository.FindCopyByBarcodeAsync(barcode, ct);
        return copy is null
            ? Result<CirculationLoanDto>.Failure("Không tìm thấy bản sao theo mã vạch.")
            : await CreateBorrowRequestAsync(readerId, copy.BookId, request.PickupAt, ct);
    }

    public async Task<Result<CirculationLoanDto>> RequestBorrowBookAsync(
        Guid readerId, Guid bookId, DateTimeOffset pickupAt, CancellationToken ct = default)
    {
        if (bookId == Guid.Empty)
            return Result<CirculationLoanDto>.Failure("Không tìm thấy đầu sách.");

        return await CreateBorrowRequestAsync(readerId, bookId, pickupAt, ct);
    }

    // Trả sách: ghi ngày trả → xử lý mất/hỏng hoặc phí quá hạn → mở lượt đặt trước nếu sách còn dùng được.
    public async Task<Result<CirculationLoanDto>> ReturnAsync(
        ReturnLoanRequest request, Guid librarianId, CancellationToken ct = default)
    {
        var barcode = request.Barcode?.Trim() ?? string.Empty;
        if (barcode.Length == 0)
            return Result<CirculationLoanDto>.Failure("Nhập mã vạch sách cần trả.");
        if (request.Notes?.Length > 2000)
            return Result<CirculationLoanDto>.Failure("Ghi chú tối đa 2000 ký tự.");
        if (!TryParseReturnCondition(request.Condition, out var condition, out var returnSeverity))
            return Result<CirculationLoanDto>.Failure("Tình trạng sách không hợp lệ.");
        if (condition is BookCondition.Damaged or BookCondition.Lost && string.IsNullOrWhiteSpace(request.Notes))
            return Result<CirculationLoanDto>.Failure("Mô tả tình trạng hư hỏng hoặc lý do thất lạc trước khi xác nhận.");

        var settings = await _repository.GetSettingsAsync(ct);
        return await _repository.InTransactionAsync(async () =>
        {
            var loan = await _repository.FindActiveLoanByBarcodeAsync(barcode, ct);
            if (loan is null)
                return Result<CirculationLoanDto>.Failure("Không có phiếu mượn đang mở cho mã vạch này.");
            await _repository.LockBorrowRequestAsync(loan.Id, ct);
            await _repository.ReloadTrackedLoanAsync(loan.Id, ct);
            if (request.LoanId.HasValue && request.LoanId != loan.Id)
                return Result<CirculationLoanDto>.Failure("Bản sao đã gắn với phiếu khác. Hãy tải lại phiếu trước khi trả.");
            if (loan.Status is not (BorrowStatus.Borrowed or BorrowStatus.Overdue))
                return Result<CirculationLoanDto>.Failure(loan.Status == BorrowStatus.Returned
                    ? "Phiếu này đã được trả. Không xử lý lần thứ hai."
                    : "Phiếu này không thể trả.");

            if (loan.BookCopy is not null)
                await _repository.LockReservationBookAsync(loan.BookCopy.BookId, ct);
            var now = DateTime.UtcNow;
            var overdueDays = CirculationRules.CalendarOverdueDays(loan.DueDate, now);
            var isLostOrDamaged = condition is BookCondition.Damaged or BookCondition.Lost;

            if (loan.BookCopy?.Condition == BookCondition.LightDamaged && condition is BookCondition.New or BookCondition.Good or BookCondition.Fair)
                condition = BookCondition.LightDamaged;
            if (condition == BookCondition.LightDamaged && loan.BookCopy?.Condition != BookCondition.LightDamaged)
                return Result<CirculationLoanDto>.Failure("Hư nhẹ mới cần ghi nhận Hư hỏng rồi xác minh mức độ.");
            if (!isLostOrDamaged && await _repository.HasOpenIncidentAsync(loan.Id, ct))
                return Result<CirculationLoanDto>.Failure("Phiếu đang có hồ sơ sự cố. Hãy ghi nhận Hư hỏng/Thất lạc để xác minh, hoặc từ chối hồ sơ không đúng trước khi trả bình thường.");
            loan.Status = BorrowStatus.Returned;
            loan.ReturnDate = now;
            loan.ReturnCondition = condition;
            if (!string.IsNullOrWhiteSpace(request.Notes))
                loan.Notes = AppendNote(loan.Notes, $"Nhận trả {FormatPickup(now)}: {request.Notes.Trim()}");
            if (librarianId != Guid.Empty)
                loan.LibrarianId = librarianId;
            if (loan.BookCopy != null)
                MarkReturned(loan.BookCopy, condition, keepUnavailable: isLostOrDamaged);

            var incidentOpened = false;
            Guid? incidentId = null;
            decimal? createdFine = null;
            var cashPaymentRecorded = false;
            Reservation? readyReservation = null;
            if (isLostOrDamaged)
            {
                incidentOpened = await OpenIncidentIfNeededAsync(loan, condition, librarianId, ct, request.Notes, returnSeverity);
                var openId = await _repository.GetOpenIncidentIdAsync(loan.Id, ct);
                if (openId.HasValue)
                {
                    incidentOpened = true;
                    var existingIncident = await _repository.GetTrackedIncidentAsync(openId.Value, ct);
                    if (existingIncident is not null)
                    {
                        existingIncident.Kind = condition == BookCondition.Lost ? BookIncidentKind.Lost : BookIncidentKind.Damage;
                        if (returnSeverity != BookIncidentSeverity.Unknown)
                            existingIncident.Severity = returnSeverity;
                        existingIncident.Description = AppendNote(existingIncident.Description, $"Nhận trả {FormatPickup(now)}: {request.Notes!.Trim()}");
                    }
                }
                // New incidents are not queryable until SaveChanges; their initial description is set below.
            }
            else
                createdFine = await AddOverdueFineIfNeededAsync(loan, overdueDays, settings.FinePerDay, ct);
            var overdueFineAlreadyExists = !isLostOrDamaged
                && overdueDays > 0
                && createdFine is null
                && settings.FinePerDay > 0
                && await _repository.HasOverdueFineAsync(loan.Id, ct);

            if (!isLostOrDamaged && request.PaidNow && (createdFine is > 0 || overdueFineAlreadyExists))
            {
                // Persist a newly assessed fine within the return transaction before querying it.
                // Any later failure rolls back both the return and the cash receipt.
                await _unitOfWork.SaveChangesAsync(ct);
                var fineToPay = await _repository.GetOverdueFineAsync(loan.Id, ct);
                if (fineToPay is not null && fineToPay.Status == FineStatus.Pending)
                {
                    var payment = await PayFineWithinTransactionAsync(fineToPay.Id, librarianId, ct);
                    if (!payment.IsSuccess)
                        throw new InvalidOperationException(payment.Error);
                    cashPaymentRecorded = true;
                }
            }

            if (loan.BookCopy is { IsAvailable: true, Location: not null })
            {
                await _unitOfWork.SaveChangesAsync(ct);
                readyReservation = await ReadyNextReservationAsync(loan.BookCopy.BookId, settings, ct);
            }

            await NotifyAsync(loan.ReaderId,
                incidentOpened ? "Hồ sơ mất/hỏng sách" : "Đã trả sách",
                ReturnMessage(
                    loan.BookCopy?.Book?.Title,
                    overdueDays,
                    createdFine,
                    incidentOpened,
                    settings.FinePerDay > 0,
                    overdueFineAlreadyExists,
                    CirculationRules.IsPastDue(loan.DueDate, now)),
                "return", ct, entityId: loan.Id);

            await _unitOfWork.SaveChangesAsync(ct);
            if (loan.BookCopy is not null)
            {
                await _repository.NotifyShelfRestockIfNeededAsync(loan.BookCopy.BookId, loan.BookCopy.Book?.Title, ct);
                await _unitOfWork.SaveChangesAsync(ct);
            }
            if (isLostOrDamaged)
            {
                incidentId = await _repository.GetOpenIncidentIdAsync(loan.Id, ct);
                incidentOpened = incidentOpened || incidentId.HasValue;
            }
            var saved = await _repository.GetLoanAsync(loan.Id, settings.FinePerDay, ct);
            if (saved is null)
                return Result<CirculationLoanDto>.Failure("Không đọc được phiếu sau khi trả.");
            return Result<CirculationLoanDto>.Success(saved with
            {
                CreatedFineAmount = createdFine,
                CashPaymentRecorded = cashPaymentRecorded,
                OverdueFineAlreadyExists = overdueFineAlreadyExists,
                OverdueDays = overdueDays,
                IncidentOpened = incidentOpened,
                IncidentId = incidentId,
                ReadyReservationReaderId = readyReservation?.ReaderId,
                ReadyReservationBookId = readyReservation?.BookId,
                ReadyReservationBookTitle = readyReservation?.Book.Title
            });
        }, ct);
    }

    public async Task<Result<CirculationLoanDto>> ApproveAsync(Guid id, Guid librarianId, CancellationToken ct = default)
    {
        await ExpireUncollectedPickupsAsync(ct);
        await ExpireAndReadyReservationsAsync(ct);
        var loan = await _repository.GetTrackedLoanAsync(id, ct);
        if (loan is null)
            return Result<CirculationLoanDto>.Failure("Không tìm thấy yêu cầu mượn.");
        if (loan.Status != BorrowStatus.Pending)
            return Result<CirculationLoanDto>.Failure("Yêu cầu này không còn chờ xác nhận.");

        if (loan.BookCopy.Condition is BookCondition.Damaged or BookCondition.Lost)
            return Result<CirculationLoanDto>.Failure("Bản sao đang hư hỏng hoặc thất lạc, không cho mượn.");
        if (await _repository.HasActiveLoanAsync(loan.BookCopyId, loan.Id, ct))
            return Result<CirculationLoanDto>.Failure("Bản sao này hiện không sẵn sàng để mượn.");
        if (await _repository.HasOtherBorrowRequestAsync(loan.BookCopyId, loan.Id, ct))
            return Result<CirculationLoanDto>.Failure("Bản sao đã được phân cho phiếu khác.");

        return await _repository.InTransactionAsync(async () =>
        {
            await _repository.LockBorrowRequestAsync(id, ct);
            await _repository.ReloadTrackedLoanAsync(id, ct);
            if (loan.Status != BorrowStatus.Pending)
                return Result<CirculationLoanDto>.Failure("Yêu cầu này không còn chờ xác nhận.");
            await _repository.LockBorrowReaderAsync(loan.ReaderId, ct);
            var currentSettings = await _repository.GetSettingsAsync(ct);
            var currentReader = await _repository.FindReaderAsync(loan.ReaderId.ToString(), ct);
            if (currentReader is null)
                return Result<CirculationLoanDto>.Failure("Không tìm thấy độc giả của yêu cầu mượn.");
            var currentReaderError = await CheckReaderAsync(currentReader, currentSettings, DateTime.UtcNow, ct, loan.Id);
            if (currentReaderError is not null)
            {
                await NotifyAsync(loan.ReaderId, "Không thể tiếp nhận yêu cầu mượn", currentReaderError, "borrow", ct, entityId: loan.Id);
                await _unitOfWork.SaveChangesAsync(ct);
                return Result<CirculationLoanDto>.Failure(currentReaderError);
            }
            if (await _repository.HasOtherBorrowRequestAsync(loan.BookCopyId, loan.Id, ct)
                || await _repository.HasActiveLoanAsync(loan.BookCopyId, loan.Id, ct))
                return Result<CirculationLoanDto>.Failure("Bản sao đã được phân cho phiếu khác.");
            if (loan.BookCopy.IsAvailable)
            {
                if (!await _repository.TryClaimCopyAsync(loan.BookCopyId, ct))
                    return Result<CirculationLoanDto>.Failure("Bản sao vừa được người khác mượn hoặc không còn sẵn sàng.");
                loan.BookCopy.IsAvailable = false;
            }

            var acceptedAt = DateTime.UtcNow;
            loan.Status = BorrowStatus.Approved;
            loan.LibrarianId = librarianId == Guid.Empty ? loan.LibrarianId : librarianId;
            loan.AcceptedAt = acceptedAt;
            var librarian = librarianId == Guid.Empty
                ? null
                : await _repository.FindReaderAsync(librarianId.ToString(), ct);
            var librarianName = librarian?.FullName ?? "Thủ thư";
            await NotifyAsync(loan.ReaderId, "Yêu cầu mượn đã được tiếp nhận",
                $"{librarianName} đã tiếp nhận yêu cầu “{loan.BookCopy?.Book?.Title}” lúc {FormatPickup(acceptedAt)}. Lịch nhận: {FormatPickup(loan.PickupAt)}.",
                "borrow", ct, entityId: loan.Id);
            await _unitOfWork.SaveChangesAsync(ct);
            if (loan.BookCopy is not null)
            {
                await _repository.NotifyShelfRestockIfNeededAsync(loan.BookCopy.BookId, loan.BookCopy.Book?.Title, ct);
                await _unitOfWork.SaveChangesAsync(ct);
            }
            return Result<CirculationLoanDto>.Success((await _repository.GetLoanAsync(loan.Id, currentSettings.FinePerDay, ct))!);
        }, ct);
    }

    public async Task<Result<CirculationLoanDto>> CompleteCheckoutAsync(
        Guid id, Guid librarianId, CancellationToken ct = default, string? barcode = null)
    {
        await ExpireUncollectedPickupsAsync(ct);
        return await _repository.InTransactionAsync(async () =>
        {
            await _repository.LockBorrowRequestAsync(id, ct);
            var loan = await _repository.GetTrackedLoanAsync(id, ct);
            if (loan is null)
                return Result<CirculationLoanDto>.Failure("Không tìm thấy yêu cầu mượn.");
            await _repository.ReloadTrackedLoanAsync(id, ct);
            if (loan.Status != BorrowStatus.Approved)
                return Result<CirculationLoanDto>.Failure("Chỉ xác nhận nhận sách cho yêu cầu đã được tiếp nhận.");
            if (barcode is not null && !string.Equals(barcode.Trim(), loan.BookCopy.Barcode, StringComparison.OrdinalIgnoreCase))
                return Result<CirculationLoanDto>.Failure("Mã quét không khớp bản sao trên phiếu. Chưa giao sách.");
            if (loan.BookCopy.Condition is BookCondition.Damaged or BookCondition.Lost)
                return Result<CirculationLoanDto>.Failure("Bản sao không đủ điều kiện sử dụng. Chưa giao sách.");

            await _repository.LockBorrowReaderAsync(loan.ReaderId, ct);
            var settings = await _repository.GetSettingsAsync(ct);
            var reader = await _repository.FindReaderAsync(loan.ReaderId.ToString(), ct);
            if (reader is null)
                return Result<CirculationLoanDto>.Failure("Không tìm thấy độc giả của yêu cầu mượn.");
            var now = DateTime.UtcNow;
            var readerError = await CheckReaderAsync(reader, settings, now, ct, loan.Id);
            if (readerError is not null)
            {
                await NotifyAsync(loan.ReaderId, "Không thể hoàn tất mượn sách", readerError, "borrow", ct, entityId: loan.Id);
                await _unitOfWork.SaveChangesAsync(ct);
                return Result<CirculationLoanDto>.Failure(readerError);
            }
            var borrowDays = CirculationRules.BorrowDays(settings, loan.BookCopy.Book.Language);
            var missingDays = CirculationRules.MissingBorrowDays(borrowDays);
            if (missingDays is not null)
                return Result<CirculationLoanDto>.Failure(missingDays);

            loan.Status = BorrowStatus.Borrowed;
            loan.LibrarianId = librarianId == Guid.Empty ? loan.LibrarianId : librarianId;
            loan.BorrowDate = now;
            loan.PickupQrUsedAt ??= now;
            loan.PickupQrScannedById ??= librarianId == Guid.Empty ? null : librarianId;
            loan.ReturnQrToken ??= GenerateReturnQrToken();
            MarkBorrowed(loan.BookCopy);
            var isMorning = loan.PickupAt.HasValue
                ? CirculationRules.IsMorning(loan.PickupAt.Value, settings)
                : CirculationRules.IsMorning(now, settings);
            loan.DueDate = CirculationRules.CalculateDueDate(now, borrowDays, isMorning, settings);
            await AddExternalServiceFeeAsync(loan, reader, settings, renewal: false, ct);
            await CompleteReservationAsync(loan.ReaderId, loan.BookCopy.BookId, now, ct);
            var student = string.IsNullOrWhiteSpace(reader.StudentId) ? "Chưa có mã sinh viên" : reader.StudentId;
            await NotifyAsync(loan.ReaderId, "Đã hoàn tất mượn sách",
                $"Độc giả: {reader.FullName} ({student}). Sách: “{loan.BookCopy.Book.Title}”. Bản sao: {loan.BookCopyId} · {loan.BookCopy.Barcode}. Bắt đầu mượn: {FormatPickup(loan.BorrowDate)}. Hạn trả: {FormatPickup(loan.DueDate)}.",
                "borrow", ct, entityId: loan.Id);
            await _unitOfWork.SaveChangesAsync(ct);
            await _repository.NotifyShelfRestockIfNeededAsync(loan.BookCopy.BookId, loan.BookCopy.Book.Title, ct);
            await _unitOfWork.SaveChangesAsync(ct);
            return Result<CirculationLoanDto>.Success((await _repository.GetLoanAsync(loan.Id, settings.FinePerDay, ct))!);
        }, ct);
    }

    private static string GeneratePickupQrToken()
        => "SLPK-" + Convert.ToHexString(System.Security.Cryptography.RandomNumberGenerator.GetBytes(6));

    private static string GenerateReturnQrToken()
        => "SLRT-" + Convert.ToHexString(System.Security.Cryptography.RandomNumberGenerator.GetBytes(6));

    public async Task<PickupQrLookupDto> LookupPickupQrAsync(string? rawCode, CancellationToken ct = default)
    {
        await ExpireUncollectedPickupsAsync(ct);
        var code = rawCode?.Trim() ?? string.Empty;
        if (string.IsNullOrWhiteSpace(code))
            return new PickupQrLookupDto(false, "NOT_FOUND", "Vui lòng quét mã QR hoặc nhập mã nhận sách.", null);

        var loanId = await _repository.FindLoanIdByPickupCodeAsync(code, ct);
        if (!loanId.HasValue)
            return new PickupQrLookupDto(false, "NOT_FOUND", "Không tìm thấy phiếu mượn hợp lệ với mã này.", null);

        var settings = await _repository.GetSettingsAsync(ct);
        var loanDto = await _repository.GetLoanAsync(loanId.Value, settings.FinePerDay, ct);
        if (loanDto is null)
            return new PickupQrLookupDto(false, "NOT_FOUND", "Không tìm thấy thông tin phiếu mượn.", null);

        if (loanDto.PickupQrUsedAt.HasValue || loanDto.Status is "Borrowed" or "Returned" or "Overdue")
        {
            var usedTime = loanDto.PickupQrUsedAt ?? loanDto.BorrowDate;
            var timeNote = usedTime.HasValue ? $" lúc {FormatPickup(usedTime)}" : string.Empty;
            return new PickupQrLookupDto(false, "ALREADY_USED", $"Mã QR này đã được sử dụng{timeNote}. Mỗi mã chỉ được xác nhận 1 lần duy nhất.", loanDto);
        }

        if (loanDto.Status == "Rejected")
            return new PickupQrLookupDto(false, "CANCELLED", "Phiếu mượn đã bị hủy hoặc quá hạn nhận sách. Mã QR không còn hiệu lực.", loanDto);

        if (loanDto.Status is not ("Pending" or "Approved"))
            return new PickupQrLookupDto(false, "INVALID_STATUS", "Phiếu mượn không ở trạng thái chờ nhận sách.", loanDto);

        if (loanDto.PickupAt.HasValue)
        {
            var deadlineUtc = CirculationRules.GetPickupDeadlineUtc(loanDto.PickupAt.Value, settings);
            if (DateTime.UtcNow > deadlineUtc.AddMinutes(30))
                return new PickupQrLookupDto(false, "EXPIRED", "Đã quá khung giờ hẹn nhận sách. Đơn sẽ bị hủy và mã QR mất hiệu lực.", loanDto);
        }

        return new PickupQrLookupDto(true, "VALID", "Mã nhận sách hợp lệ. Kiểm tra thông tin và bấm Xác nhận giao sách.", loanDto);
    }

    public async Task<Result<CirculationLoanDto>> ConfirmPickupQrAsync(
        string? rawCode, Guid librarianId, CancellationToken ct = default)
    {
        await ExpireUncollectedPickupsAsync(ct);
        var code = rawCode?.Trim() ?? string.Empty;
        if (string.IsNullOrWhiteSpace(code))
            return Result<CirculationLoanDto>.Failure("Mã nhận sách không được để trống.");

        var loanId = await _repository.FindLoanIdByPickupCodeAsync(code, ct);
        if (!loanId.HasValue)
            return Result<CirculationLoanDto>.Failure("Mã QR không hợp lệ hoặc không thuộc phiếu mượn nào.");

        return await _repository.InTransactionAsync(async () =>
        {
            await _repository.LockBorrowRequestAsync(loanId.Value, ct);
            var loan = await _repository.GetTrackedLoanAsync(loanId.Value, ct);
            if (loan is null)
                return Result<CirculationLoanDto>.Failure("Không tìm thấy phiếu mượn.");
            await _repository.ReloadTrackedLoanAsync(loanId.Value, ct);

            if (loan.PickupQrUsedAt.HasValue || loan.Status is BorrowStatus.Borrowed or BorrowStatus.Returned or BorrowStatus.Overdue)
                return Result<CirculationLoanDto>.Failure("Mã QR này đã được sử dụng trước đó. Mỗi mã chỉ được xác nhận 1 lần duy nhất.");

            if (loan.Status == BorrowStatus.Rejected)
                return Result<CirculationLoanDto>.Failure("Phiếu mượn đã bị hủy hoặc từ chối. Mã QR không còn hiệu lực.");

            if (loan.Status is not (BorrowStatus.Pending or BorrowStatus.Approved))
                return Result<CirculationLoanDto>.Failure("Phiếu mượn không ở trạng thái chờ nhận sách.");

            var settings = await _repository.GetSettingsAsync(ct);
            var now = DateTime.UtcNow;

            if (loan.PickupAt.HasValue)
            {
                var deadlineUtc = CirculationRules.GetPickupDeadlineUtc(loan.PickupAt.Value, settings);
                if (now > deadlineUtc.AddMinutes(30))
                {
                    loan.Status = BorrowStatus.Rejected;
                    loan.Notes = AppendNote(loan.Notes, "Tự hủy vì độc giả đến muộn quá thời gian hẹn nhận sách.");
                    if (loan.BookCopy is not null)
                        SetCopyAvailability(loan.BookCopy, loan.BookCopy.Condition, loan.BookCopy.Condition is not (BookCondition.Damaged or BookCondition.Lost));
                    await NotifyAsync(loan.ReaderId, "Yêu cầu mượn đã hết hạn",
                        $"Yêu cầu nhận “{loan.BookCopy?.Book?.Title}” đã bị hủy vì quá thời gian hẹn nhận sách. Mã QR đã mất hiệu lực.",
                        "borrow", ct, entityId: loan.Id);
                    await _unitOfWork.SaveChangesAsync(ct);
                    return Result<CirculationLoanDto>.Failure("Độc giả đã đến muộn quá khung giờ hẹn nhận sách. Đơn đặt đã tự động hủy và mã QR mất hiệu lực.");
                }
            }

            if (loan.BookCopy.Condition is BookCondition.Damaged or BookCondition.Lost)
                return Result<CirculationLoanDto>.Failure("Bản sao không đủ điều kiện sử dụng. Chưa giao sách.");

            await _repository.LockBorrowReaderAsync(loan.ReaderId, ct);
            var reader = await _repository.FindReaderAsync(loan.ReaderId.ToString(), ct);
            if (reader is null)
                return Result<CirculationLoanDto>.Failure("Không tìm thấy độc giả của phiếu mượn.");

            var readerError = await CheckReaderAsync(reader, settings, now, ct, loan.Id);
            if (readerError is not null)
            {
                await NotifyAsync(loan.ReaderId, "Không thể hoàn tất mượn sách", readerError, "borrow", ct, entityId: loan.Id);
                await _unitOfWork.SaveChangesAsync(ct);
                return Result<CirculationLoanDto>.Failure(readerError);
            }

            var borrowDays = CirculationRules.BorrowDays(settings, loan.BookCopy.Book.Language);
            var missingDays = CirculationRules.MissingBorrowDays(borrowDays);
            if (missingDays is not null)
                return Result<CirculationLoanDto>.Failure(missingDays);

            loan.AcceptedAt ??= now;
            loan.Status = BorrowStatus.Borrowed;
            loan.LibrarianId = librarianId == Guid.Empty ? loan.LibrarianId : librarianId;
            loan.BorrowDate = now;
            loan.PickupQrUsedAt ??= now;
            loan.PickupQrScannedById ??= librarianId == Guid.Empty ? null : librarianId;
            loan.ReturnQrToken ??= GenerateReturnQrToken();
            loan.PickupQrUsedAt = now;
            loan.PickupQrScannedById = librarianId == Guid.Empty ? null : librarianId;
            loan.ReturnQrToken ??= GenerateReturnQrToken();
            loan.Notes = AppendNote(loan.Notes, "Đã quét mã QR nhận sách và bàn giao tại quầy.");
            MarkBorrowed(loan.BookCopy);

            var isMorning = loan.PickupAt.HasValue
                ? CirculationRules.IsMorning(loan.PickupAt.Value, settings)
                : CirculationRules.IsMorning(now, settings);
            loan.DueDate = CirculationRules.CalculateDueDate(now, borrowDays, isMorning, settings);
            await AddExternalServiceFeeAsync(loan, reader, settings, renewal: false, ct);
            await CompleteReservationAsync(loan.ReaderId, loan.BookCopy.BookId, now, ct);

            var student = string.IsNullOrWhiteSpace(reader.StudentId) ? "Chưa có mã sinh viên" : reader.StudentId;
            await NotifyAsync(loan.ReaderId, "Đã hoàn tất nhận sách qua mã QR",
                $"Độc giả: {reader.FullName} ({student}). Sách: “{loan.BookCopy.Book.Title}”. Bản sao: {loan.BookCopy.Barcode}. Bắt đầu mượn: {FormatPickup(loan.BorrowDate)}. Hạn trả: {FormatPickup(loan.DueDate)}.",
                "borrow", ct, entityId: loan.Id);

            await _unitOfWork.SaveChangesAsync(ct);
            await _repository.NotifyShelfRestockIfNeededAsync(loan.BookCopy.BookId, loan.BookCopy.Book.Title, ct);
            await _unitOfWork.SaveChangesAsync(ct);

            return Result<CirculationLoanDto>.Success((await _repository.GetLoanAsync(loan.Id, settings.FinePerDay, ct))!);
        }, ct);
    }

    public async Task<ReturnQrLookupDto> LookupReturnQrAsync(string? rawCode, CancellationToken ct = default)
    {
        await MarkOverdueAsync(ct);
        var code = rawCode?.Trim() ?? string.Empty;
        if (string.IsNullOrWhiteSpace(code))
            return new ReturnQrLookupDto(false, "NOT_FOUND", "Vui lòng quét mã QR trả sách hoặc nhập mã.", "Normal", 0, 0, 0, null);

        var loanId = await _repository.FindLoanIdByReturnCodeAsync(code, ct);
        if (!loanId.HasValue)
            return new ReturnQrLookupDto(false, "NOT_FOUND", "Không tìm thấy phiếu mượn hợp lệ với mã này.", "Normal", 0, 0, 0, null);

        var settings = await _repository.GetSettingsAsync(ct);
        var loanDto = await _repository.GetLoanAsync(loanId.Value, settings.FinePerDay, ct);
        if (loanDto is null)
            return new ReturnQrLookupDto(false, "NOT_FOUND", "Không tìm thấy thông tin phiếu mượn.", "Normal", 0, 0, settings.FinePerDay, null);

        if (loanDto.ReturnQrUsedAt.HasValue || loanDto.Status == "Returned")
        {
            var returnedAt = loanDto.ReturnQrUsedAt ?? loanDto.ReturnDate;
            var timeNote = returnedAt.HasValue ? $" lúc {FormatPickup(returnedAt)}" : string.Empty;
            return new ReturnQrLookupDto(false, "ALREADY_RETURNED", $"Phiếu này đã được trả{timeNote}. Mã QR trả sách chỉ dùng 1 lần duy nhất.", "Normal", 0, 0, settings.FinePerDay, loanDto);
        }

        if (loanDto.Status is not ("Borrowed" or "Overdue"))
            return new ReturnQrLookupDto(false, "NOT_BORROWED", "Phiếu mượn chưa ở trạng thái Đang mượn nên chưa thể trả sách.", "Normal", 0, 0, settings.FinePerDay, loanDto);

        var overdueDays = CirculationRules.CalendarOverdueDays(loanDto.DueDate, DateTime.UtcNow);
        var suggestedOverdueFine = overdueDays > 0 && settings.FinePerDay > 0
            ? CirculationRules.OverdueFineAmount(overdueDays, settings.FinePerDay)
            : 0m;
        var suggestedCondition = overdueDays > 0 ? "Overdue" : "Normal";
        var msg = overdueDays > 0
            ? $"Sách trả muộn {overdueDays} ngày (phí quá hạn dự kiến: {suggestedOverdueFine:N0} đ). Kiểm tra tình trạng sách rồi xác nhận trả."
            : "Sách trả đúng hạn. Kiểm tra tình trạng thực tế của sách rồi bấm Xác nhận trả sách.";

        return new ReturnQrLookupDto(true, "VALID", msg, suggestedCondition, overdueDays, suggestedOverdueFine, settings.FinePerDay, loanDto);
    }

    public async Task<Result<CirculationLoanDto>> ConfirmReturnQrAsync(
        ConfirmReturnQrRequest request, Guid librarianId, CancellationToken ct = default)
    {
        var code = request.Code?.Trim() ?? string.Empty;
        if (string.IsNullOrWhiteSpace(code))
            return Result<CirculationLoanDto>.Failure("Mã trả sách không được để trống.");
        if (request.Notes?.Length > 2000)
            return Result<CirculationLoanDto>.Failure("Ghi chú tối đa 2000 ký tự.");

        var normalizedCond = (request.Condition ?? "Normal").Trim();
        var condition = normalizedCond.ToLowerInvariant() switch
        {
            "normal" or "good" or "new" or "fair" or "overdue" => BookCondition.Good,
            "lightdamaged" or "light_damaged" => BookCondition.LightDamaged,
            "damaged" or "heavydamaged" or "heavy_damaged" => BookCondition.Damaged,
            _ => BookCondition.Good
        };
        var isDamaged = condition is BookCondition.LightDamaged or BookCondition.Damaged;
        if (request.DamageFee is < 0)
            return Result<CirculationLoanDto>.Failure("Số tiền bồi thường không được âm.");

        var loanId = await _repository.FindLoanIdByReturnCodeAsync(code, ct);
        if (!loanId.HasValue)
            return Result<CirculationLoanDto>.Failure("Không tìm thấy phiếu mượn hợp lệ với mã này.");

        var settings = await _repository.GetSettingsAsync(ct);
        return await _repository.InTransactionAsync(async () =>
        {
            await _repository.LockBorrowRequestAsync(loanId.Value, ct);
            var loan = await _repository.GetTrackedLoanAsync(loanId.Value, ct);
            if (loan is null)
                return Result<CirculationLoanDto>.Failure("Không tìm thấy phiếu mượn.");
            await _repository.ReloadTrackedLoanAsync(loanId.Value, ct);

            if (loan.ReturnQrUsedAt.HasValue || loan.Status == BorrowStatus.Returned)
                return Result<CirculationLoanDto>.Failure("Phiếu này đã được trả trước đó. Mã QR trả sách chỉ dùng 1 lần duy nhất.");
            if (loan.Status is not (BorrowStatus.Borrowed or BorrowStatus.Overdue))
                return Result<CirculationLoanDto>.Failure("Phiếu mượn không ở trạng thái Đang mượn.");

            if (loan.BookCopy is not null)
                await _repository.LockReservationBookAsync(loan.BookCopy.BookId, ct);

            var now = DateTime.UtcNow;
            var overdueDays = CirculationRules.CalendarOverdueDays(loan.DueDate, now);

            loan.Status = BorrowStatus.Returned;
            loan.ReturnDate = now;
            loan.ReturnCondition = condition;
            loan.ReturnQrUsedAt = now;
            loan.ReturnQrScannedById = librarianId == Guid.Empty ? null : librarianId;
            if (librarianId != Guid.Empty)
                loan.LibrarianId = librarianId;
            if (!string.IsNullOrWhiteSpace(request.Notes))
                loan.Notes = AppendNote(loan.Notes, $"Nhận trả {FormatPickup(now)}: {request.Notes.Trim()}");

            if (loan.BookCopy is not null)
                MarkReturned(loan.BookCopy, condition, keepUnavailable: condition == BookCondition.Damaged);

            decimal totalFineCreated = 0m;
            var overdueFine = await AddOverdueFineIfNeededAsync(loan, overdueDays, settings.FinePerDay, ct);
            if (overdueFine is > 0)
                totalFineCreated += overdueFine.Value;

            Fine? damageFineEntity = null;
            if (isDamaged && request.DamageFee is > 0)
            {
                var damageAmount = Math.Round(request.DamageFee.Value, 0);
                var damageReason = condition == BookCondition.Damaged
                    ? "Bồi thường sách hư hỏng nặng"
                    : "Bồi thường sách hư hỏng nhẹ";
                damageFineEntity = NewFine(loan.Id, loan.ReaderId, damageAmount, damageReason, request.Notes?.Trim());
                await _repository.AddFineAsync(damageFineEntity, ct);
                totalFineCreated += damageAmount;
            }

            var cashPaid = false;
            if (request.PaidNow && totalFineCreated > 0)
            {
                await _unitOfWork.SaveChangesAsync(ct);
                if (overdueFine is > 0)
                {
                    var overdueFineRow = await _repository.GetOverdueFineAsync(loan.Id, ct);
                    if (overdueFineRow is not null && overdueFineRow.Status == FineStatus.Pending)
                    {
                        var payRes = await PayFineWithinTransactionAsync(overdueFineRow.Id, librarianId, ct);
                        if (!payRes.IsSuccess) throw new InvalidOperationException(payRes.Error);
                        cashPaid = true;
                    }
                }
                if (damageFineEntity is not null && damageFineEntity.Status == FineStatus.Pending)
                {
                    var payRes = await PayFineWithinTransactionAsync(damageFineEntity.Id, librarianId, ct);
                    if (!payRes.IsSuccess) throw new InvalidOperationException(payRes.Error);
                    cashPaid = true;
                }
            }

            Reservation? readyReservation = null;
            if (loan.BookCopy is { IsAvailable: true, Location: not null })
            {
                await _unitOfWork.SaveChangesAsync(ct);
                readyReservation = await ReadyNextReservationAsync(loan.BookCopy.BookId, settings, ct);
            }

            var condLabel = condition switch
            {
                BookCondition.Damaged => "Hư hỏng nặng",
                BookCondition.LightDamaged => "Hư hỏng nhẹ",
                _ => overdueDays > 0 ? $"Quá hạn {overdueDays} ngày" : "Bình thường"
            };
            var fineMsg = totalFineCreated > 0
                ? $" Tổng phí phát sinh: {totalFineCreated:N0} đ{(cashPaid ? " (đã thu tiền mặt)" : "")}."
                : string.Empty;
            await NotifyAsync(loan.ReaderId, "Đã ghi nhận trả sách",
                $"Sách “{loan.BookCopy?.Book?.Title}” đã được trả lúc {FormatPickup(now)}. Tình trạng: {condLabel}.{fineMsg}",
                "return", ct, entityId: loan.Id);

            await _unitOfWork.SaveChangesAsync(ct);
            if (loan.BookCopy is not null)
            {
                await _repository.NotifyShelfRestockIfNeededAsync(loan.BookCopy.BookId, loan.BookCopy.Book?.Title, ct);
                await _unitOfWork.SaveChangesAsync(ct);
            }

            var saved = await _repository.GetLoanAsync(loan.Id, settings.FinePerDay, ct);
            if (saved is null)
                return Result<CirculationLoanDto>.Failure("Không đọc được phiếu sau khi trả.");

            return Result<CirculationLoanDto>.Success(saved with
            {
                CreatedFineAmount = totalFineCreated > 0 ? totalFineCreated : null,
                CashPaymentRecorded = cashPaid,
                OverdueDays = overdueDays,
                ReadyReservationReaderId = readyReservation?.ReaderId,
                ReadyReservationBookId = readyReservation?.BookId,
                ReadyReservationBookTitle = readyReservation?.Book?.Title
            });
        }, ct);
    }

    public async Task<Result<bool>> RejectAsync(Guid id, CancellationToken ct = default, string? notes = null)
    {
        if (notes?.Length > 2000) return Result<bool>.Failure("Lý do tối đa 2000 ký tự.");
        return await _repository.InTransactionAsync(async () =>
        {
            await _repository.LockBorrowRequestAsync(id, ct);
            var loan = await _repository.GetTrackedLoanAsync(id, ct);
            if (loan is null)
                return Result<bool>.Failure("Không tìm thấy yêu cầu mượn.");
            await _repository.ReloadTrackedLoanAsync(id, ct);
            if (loan.Status is not (BorrowStatus.Pending or BorrowStatus.Approved))
                return Result<bool>.Failure("Yêu cầu này không còn chờ xử lý.");
            loan.Status = BorrowStatus.Rejected;
            loan.Notes = AppendNote(loan.Notes, "Yêu cầu bị từ chối/hủy bởi thủ thư. " + notes?.Trim());
            if (loan.BookCopy is not null)
                SetCopyAvailability(loan.BookCopy, loan.BookCopy.Condition, loan.BookCopy.Condition is not (BookCondition.Damaged or BookCondition.Lost));
            await NotifyAsync(loan.ReaderId, "Yêu cầu mượn bị từ chối",
                $"Thủ thư đã từ chối yêu cầu mượn “{loan.BookCopy?.Book?.Title}”. Bản sao đã được bỏ giữ; vị trí sách được giữ nguyên.", "borrow", ct, entityId: loan.Id);
            await _unitOfWork.SaveChangesAsync(ct);
            if (loan.BookCopy is not null)
            {
                var settings = await _repository.GetSettingsAsync(ct);
                await ReadyNextReservationAsync(loan.BookCopy.BookId, settings, ct);
                await _repository.NotifyShelfRestockIfNeededAsync(loan.BookCopy.BookId, loan.BookCopy.Book?.Title, ct);
                await _unitOfWork.SaveChangesAsync(ct);
            }
            return Result<bool>.Success(true);
        }, ct);
    }

    public async Task<Result<CirculationLoanDto>> RenewAsync(
        Guid loanId, Guid actorId, bool byLibrarian, CancellationToken ct = default)
    {
        await ExpireAndReadyReservationsAsync(ct);
        return await _repository.InTransactionAsync(async () =>
        {
            await _repository.LockBorrowRequestAsync(loanId, ct);
            var loan = await _repository.GetTrackedLoanAsync(loanId, ct);
            if (loan is null)
                return Result<CirculationLoanDto>.Failure("Không tìm thấy phiếu mượn.");
            await _repository.ReloadTrackedLoanAsync(loanId, ct);
            if (loan.Status is not (BorrowStatus.Borrowed or BorrowStatus.Overdue))
                return Result<CirculationLoanDto>.Failure("Chỉ gia hạn phiếu đang mượn.");
            if (!byLibrarian && actorId != loan.ReaderId)
                return Result<CirculationLoanDto>.Failure("Bạn chỉ được gia hạn phiếu của mình.");

            var settings = await _repository.GetSettingsAsync(ct);
            var hasUnpaidFines = !byLibrarian && settings.RestrictIfUnpaid
                && await _repository.HasUnpaidFinesAsync(loan.ReaderId, ct);

            var now = DateTime.UtcNow;
            var bookId = loan.BookCopy?.BookId ?? Guid.Empty;
            if (bookId != Guid.Empty)
                await _repository.LockReservationBookAsync(bookId, ct);
            var hasOtherReservation = bookId != Guid.Empty
                && await _repository.HasOtherReservationAsync(bookId, loan.ReaderId, ct);
            var error = CirculationRules.ValidateRenewal(
                settings,
                loan.RenewalCount,
                loan.DueDate,
                now,
                byLibrarian,
                CirculationRules.IsPastDue(loan.DueDate, now),
                hasOtherReservation,
                CirculationRules.IsTextbook(loan.BookCopy?.Book?.Categories?.Select(x => x.Name)),
                hasUnpaidFines);
            if (error is not null)
                return Result<CirculationLoanDto>.Failure(error);

            var days = CirculationRules.RenewalDays(settings, loan.BookCopy?.Book.Language);
            var missingDays = CirculationRules.MissingRenewalDays(days);
            if (missingDays is not null)
                return Result<CirculationLoanDto>.Failure(missingDays);
            var oldDue = loan.DueDate;
            var baseDate = loan.DueDate.HasValue && loan.DueDate.Value > now ? loan.DueDate.Value : now;
            var renewalReader = await _repository.FindReaderAsync(loan.ReaderId.ToString(), ct);
            if (renewalReader is null)
                return Result<CirculationLoanDto>.Failure("Không tìm thấy hồ sơ độc giả của phiếu mượn.");
            var isMorning = loan.PickupAt.HasValue
                ? CirculationRules.IsMorning(loan.PickupAt.Value, settings)
                : (loan.DueDate.HasValue ? CirculationRules.IsMorningDue(loan.DueDate.Value, settings) : CirculationRules.IsMorning(now, settings));
            loan.DueDate = CirculationRules.CalculateDueDate(baseDate, days, isMorning, settings);
            loan.RenewalCount += 1;
            loan.Status = BorrowStatus.Borrowed;
            await AddExternalServiceFeeAsync(loan, renewalReader, settings, renewal: true, ct);
            loan.Notes = AppendNote(loan.Notes, byLibrarian
                ? $"Thủ thư gia hạn lần {loan.RenewalCount}: {FormatDue(oldDue)} → {FormatDue(loan.DueDate)}, +{days} ngày."
                : $"Tự gia hạn lần {loan.RenewalCount}: {FormatDue(oldDue)} → {FormatDue(loan.DueDate)}, +{days} ngày.");
            if (byLibrarian && actorId != Guid.Empty)
                loan.LibrarianId = actorId;

            await NotifyAsync(loan.ReaderId, "Đã gia hạn sách",
                $"“{loan.BookCopy?.Book?.Title}” đã được gia hạn đến {FormatDue(loan.DueDate)}.",
                "renewal", ct, entityId: loan.Id);

            await _unitOfWork.SaveChangesAsync(ct);
            var updated = await _repository.GetLoanAsync(loan.Id, settings.FinePerDay, ct);
            if (updated is null)
                return Result<CirculationLoanDto>.Failure("Không đọc được phiếu sau khi gia hạn.");
            if (byLibrarian)
                return Result<CirculationLoanDto>.Success(updated);

            var renewedAt = DateTime.UtcNow;
            var unavailableReason = CirculationRules.ValidateRenewal(
                settings,
                loan.RenewalCount,
                loan.DueDate,
                renewedAt,
                byLibrarian: false,
                CirculationRules.IsPastDue(loan.DueDate, renewedAt),
                hasOtherReservation,
                updated.RequiresApproval,
                hasUnpaidFines);
            return Result<CirculationLoanDto>.Success(updated with
            {
                CanRenew = unavailableReason is null,
                RenewalUnavailableReason = unavailableReason
            });
        }, ct);
    }

    public async Task<IReadOnlyList<CirculationLoanDto>> GetOverdueAsync(CancellationToken ct = default)
    {
        var settings = await _repository.GetSettingsAsync(ct);
        return await _repository.GetOverdueAsync(settings.FinePerDay, ct);
    }

    public async Task<IReadOnlyList<CirculationReminderDto>> MarkOverdueAsync(CancellationToken ct = default)
    {
        var newlyOverdue = await _repository.MarkOverdueAsync(ct);
        foreach (var loan in newlyOverdue)
        {
            await NotifyAsync(loan.ReaderId, "Sách đã quá hạn",
                $"“{loan.BookTitle}” đã quá hạn trả. Vui lòng hoàn trả sách sớm để tránh phát sinh thêm phí.",
                "overdue", ct, entityId: loan.EntityId);
        }
        if (newlyOverdue.Count > 0)
            await _unitOfWork.SaveChangesAsync(ct);
        return newlyOverdue;
    }

    public Task<IReadOnlyList<CirculationFineDto>> GetFinesAsync(string? search, string? status, CancellationToken ct = default, DateTime? from = null, DateTime? to = null, string? feeType = null)
        => _repository.GetFinesAsync(search, status, ct, from, to, feeType);

    public async Task<Result<CirculationFineDto>> RecordFineAsync(RecordFineRequest request, CancellationToken ct = default)
    {
        return await _repository.InTransactionAsync(async () =>
        {
            await _repository.LockBorrowRequestAsync(request.BorrowRecordId, ct);
            var loan = await _repository.GetTrackedLoanAsync(request.BorrowRecordId, ct);
            if (loan is null)
                return Result<CirculationFineDto>.Failure("Không tìm thấy phiếu mượn.");
            await _repository.ReloadTrackedLoanAsync(loan.Id, ct);
            if (loan.Status != BorrowStatus.Returned || !loan.ReturnDate.HasValue)
                return Result<CirculationFineDto>.Failure("Phí quá hạn chỉ được chốt khi ghi nhận trả sách. Trước đó chỉ hiển thị tạm tính.");

            var settings = await _repository.GetSettingsAsync(ct);
            if (settings.FinePerDay <= 0)
                return Result<CirculationFineDto>.Failure("Chưa cấu hình phí quá hạn. Admin hãy vào Chính sách > Phí phạt và đặt overdue_fee_per_day.");

            var overdueDays = CirculationRules.CalendarOverdueDays(loan.DueDate, loan.ReturnDate.Value);
            if (overdueDays <= 0)
                return Result<CirculationFineDto>.Failure("Phiếu này chưa quá hạn nên không ghi nhận phí quá hạn.");

            var reason = $"{CirculationRules.OverdueReasonPrefix} {overdueDays} ngày";
            var duplicate = await FineDuplicateErrorAsync(loan.Id, reason, ct);
            if (duplicate is not null)
                return Result<CirculationFineDto>.Failure(duplicate);

            var amount = CirculationRules.OverdueFineAmount(overdueDays, settings.FinePerDay);
            var fine = NewFine(loan.Id, loan.ReaderId, amount, reason);
            await _repository.AddFineAsync(fine, ct);
            await NotifyAsync(loan.ReaderId, "Khoản phí mới", $"Thư viện đã ghi nhận khoản phí {fine.Amount:0}đ. {fine.Reason}", "fine", ct, entityId: fine.Id);
            await _unitOfWork.SaveChangesAsync(ct);
            return Result<CirculationFineDto>.Success((await _repository.GetFineDtoAsync(fine.Id, ct))!);
        }, ct);
    }

    public Task<Result<CirculationFineDto>> PayFineAsync(Guid id, CancellationToken ct = default)
        => PayFineAsync(id, Guid.Empty, ct);

    public Task<Result<CirculationFineDto>> PayFineAsync(
        Guid id, Guid librarianId, CancellationToken ct = default)
        => _repository.InTransactionAsync(() => PayFineWithinTransactionAsync(id, librarianId, ct), ct);

    private async Task<Result<CirculationFineDto>> PayFineWithinTransactionAsync(
        Guid id, Guid librarianId, CancellationToken ct)
    {
        await _repository.LockFineAsync(id, ct);
        var fine = await _repository.GetTrackedFineAsync(id, ct);
        if (fine is null)
            return Result<CirculationFineDto>.Failure("Không tìm thấy khoản phạt.");
        if (fine.Status == FineStatus.Paid)
            return Result<CirculationFineDto>.Success((await _repository.GetFineDtoAsync(id, ct))!);
        if (fine.Status != FineStatus.Pending)
            return Result<CirculationFineDto>.Failure("Khoản phạt này không còn chờ thanh toán.");

        var pendingPayment = await _repository.GetPendingPayOSPaymentAsync(id, ct);
        if (pendingPayment is not null)
        {
            var isExpired = pendingPayment.ExpiresAt.HasValue && pendingPayment.ExpiresAt <= DateTime.UtcNow;
            if (!isExpired && pendingPayment.OrderCode.HasValue)
                await _payOS.CancelCheckoutAsync(pendingPayment.OrderCode.Value, "Thanh toán tiền mặt tại quầy", ct);
            pendingPayment.Status = isExpired ? FinePaymentStatus.Expired : FinePaymentStatus.Cancelled;
        }

        var now = DateTime.UtcNow;
        fine.Status = FineStatus.Paid;
        fine.PaidAt = now;
        fine.PaymentMethod = "Cash";
        fine.PaymentReference = null;
        fine.RecordedById = librarianId == Guid.Empty ? null : librarianId;
        await _repository.AddFinePaymentAsync(new FinePayment
        {
            FineId = fine.Id,
            Method = "Cash",
            Status = FinePaymentStatus.Paid,
            Amount = fine.Amount,
            InitiatedById = librarianId == Guid.Empty ? null : librarianId,
            RecordedById = librarianId == Guid.Empty ? null : librarianId,
            PaidAt = now
        }, ct);
        await TryResolveIncidentAfterPaymentAsync(fine.Id, ct);
        await NotifyAsync(fine.ReaderId, "Đã thanh toán khoản phí",
            $"Khoản phí {fine.Amount:0}đ đã được ghi nhận thanh toán bằng tiền mặt.",
            "fine_paid", ct, entityId: fine.Id);
        await _unitOfWork.SaveChangesAsync(ct);
        return Result<CirculationFineDto>.Success((await _repository.GetFineDtoAsync(id, ct))!);
    }

    public async Task<Result<FinePaymentCheckoutDto>> CreatePayOSCheckoutAsync(
        Guid fineId, Guid initiatedById, Guid? readerId, CancellationToken ct = default)
    {
        if (!_payOS.IsConfigured)
            return Result<FinePaymentCheckoutDto>.Failure(
                "PayOS chưa được cấu hình trên máy chủ. Hãy cấu hình credentials và callback URLs rồi thử lại.");

        return await _repository.InTransactionAsync(async () =>
        {
            await _repository.LockFineAsync(fineId, ct);
            var fine = await _repository.GetTrackedFineAsync(fineId, ct);
            if (fine is null || (readerId.HasValue && fine.ReaderId != readerId.Value))
                return Result<FinePaymentCheckoutDto>.Failure("Không tìm thấy khoản phạt.");
            if (fine.Status != FineStatus.Pending)
                return Result<FinePaymentCheckoutDto>.Failure("Khoản phạt này không còn chờ thanh toán.");
            if (fine.Amount <= 0 || fine.Amount != decimal.Truncate(fine.Amount) || fine.Amount > 9_007_199_254_740_991m)
                return Result<FinePaymentCheckoutDto>.Failure("Số tiền phạt không hợp lệ để tạo thanh toán PayOS.");

            var pendingPayment = await _repository.GetPendingPayOSPaymentAsync(fineId, ct);
            if (pendingPayment is not null)
            {
                var stillActive = pendingPayment.ExpiresAt is null || pendingPayment.ExpiresAt > DateTime.UtcNow;
                if (stillActive && pendingPayment.OrderCode.HasValue)
                {
                    var providerStatus = await _payOS.GetCheckoutStatusAsync(pendingPayment.OrderCode.Value, ct);
                    if (providerStatus is "Pending" or "Processing" or "Paid" or "Underpaid")
                    {
                        if (string.IsNullOrWhiteSpace(pendingPayment.CheckoutUrl)
                            || string.IsNullOrWhiteSpace(pendingPayment.QrCode))
                            return Result<FinePaymentCheckoutDto>.Failure(
                                "PayOS đang xử lý liên kết cũ. Vui lòng tải lại trạng thái trước khi thử lại.");
                        return Result<FinePaymentCheckoutDto>.Success(new FinePaymentCheckoutDto(
                            fineId, pendingPayment.Amount, pendingPayment.CheckoutUrl,
                            pendingPayment.QrCode, pendingPayment.ExpiresAt));
                    }
                    if (providerStatus == "Cancelled")
                        pendingPayment.Status = FinePaymentStatus.Cancelled;
                    else if (providerStatus is "Expired" or "Failed")
                        pendingPayment.Status = FinePaymentStatus.Expired;
                    else
                        return Result<FinePaymentCheckoutDto>.Failure(
                            "PayOS trả về trạng thái liên kết không xác định; chưa tạo giao dịch mới.");
                }
                else
                {
                    pendingPayment.Status = FinePaymentStatus.Expired;
                }
            }

            var orderCode = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() * 1000 + Random.Shared.Next(0, 1000);
            var code = fine.Id.ToString("N")[..8].ToUpperInvariant();
            var checkout = await _payOS.CreateCheckoutAsync(
                fine.Id, orderCode, decimal.ToInt64(fine.Amount), $"FINE {code}", ct);
            if (!Uri.TryCreate(checkout.CheckoutUrl, UriKind.Absolute, out var checkoutUri)
                || checkoutUri.Scheme != Uri.UriSchemeHttps
                || string.IsNullOrWhiteSpace(checkout.PaymentLinkId)
                || string.IsNullOrWhiteSpace(checkout.QrCode))
                throw new InvalidOperationException("PayOS trả về thông tin liên kết thanh toán không hợp lệ.");

            var payment = new FinePayment
            {
                FineId = fine.Id,
                Method = "PayOS",
                Status = FinePaymentStatus.Pending,
                Amount = fine.Amount,
                InitiatedById = initiatedById == Guid.Empty ? null : initiatedById,
                OrderCode = orderCode,
                PaymentLinkId = checkout.PaymentLinkId,
                CheckoutUrl = checkout.CheckoutUrl,
                QrCode = checkout.QrCode,
                ExpiresAt = checkout.ExpiresAt ?? DateTime.UtcNow.AddMinutes(15)
            };
            await _repository.AddFinePaymentAsync(payment, ct);
            await _unitOfWork.SaveChangesAsync(ct);
            return Result<FinePaymentCheckoutDto>.Success(new FinePaymentCheckoutDto(
                fineId, payment.Amount, payment.CheckoutUrl, payment.QrCode, payment.ExpiresAt));
        }, ct);
    }

    public async Task<Result<bool>> ProcessPayOSWebhookAsync(
        PayOSWebhookEnvelope webhook, CancellationToken ct = default)
    {
        var data = await _payOS.VerifyWebhookAsync(webhook, ct);
        if (!webhook.Success || webhook.Code != "00" || data.Code != "00" || data.Currency != "VND")
            return Result<bool>.Success(true);

        var fineId = await _repository.GetFineIdForPaymentOrderAsync(data.OrderCode, ct);
        if (!fineId.HasValue)
            return Result<bool>.Failure("Không tìm thấy yêu cầu thanh toán PayOS tương ứng.");

        return await _repository.InTransactionAsync(async () =>
        {
            await _repository.LockFineAsync(fineId.Value, ct);
            var payment = await _repository.GetTrackedFinePaymentByOrderCodeAsync(data.OrderCode, ct);
            var fine = await _repository.GetTrackedFineAsync(fineId.Value, ct);
            if (payment is null || fine is null || payment.FineId != fine.Id)
                return Result<bool>.Failure("Không tìm thấy khoản phạt của giao dịch PayOS.");
            if (payment.Status is FinePaymentStatus.Paid or FinePaymentStatus.PaidAfterSettlement)
                return Result<bool>.Success(true);
            if (payment.Status is FinePaymentStatus.Cancelled or FinePaymentStatus.Expired)
                return Result<bool>.Success(true);
            if (payment.Status != FinePaymentStatus.Pending
                || payment.Amount != data.Amount
                || fine.Amount != data.Amount
                || !string.Equals(payment.PaymentLinkId, data.PaymentLinkId, StringComparison.Ordinal))
                return Result<bool>.Failure("Thông tin giao dịch PayOS không khớp khoản phạt.");

            var now = DateTime.UtcNow;
            payment.ProviderReference = data.Reference;
            payment.PaidAt = now;
            if (fine.Status == FineStatus.Paid)
            {
                payment.Status = FinePaymentStatus.PaidAfterSettlement;
                await NotifyAsync(fine.ReaderId, "Cần đối soát khoản phí",
                    "PayOS báo đã nhận thêm một khoản thanh toán cho phí đã được ghi nhận trước đó. Vui lòng liên hệ thủ thư để đối soát.",
                    "fine_payment_reconciliation", ct, entityId: fine.Id);
            }
            else if (fine.Status == FineStatus.Pending)
            {
                payment.Status = FinePaymentStatus.Paid;
                fine.Status = FineStatus.Paid;
                fine.PaidAt = now;
                fine.PaymentMethod = "PayOS";
                fine.PaymentReference = data.Reference;
                fine.RecordedById = null;
                await TryResolveIncidentAfterPaymentAsync(fine.Id, ct);
                await NotifyAsync(fine.ReaderId, "Đã thanh toán khoản phí",
                    $"Khoản phí {fine.Amount:0}đ đã được PayOS xác nhận thanh toán.",
                    "fine_paid", ct, entityId: fine.Id);
            }
            else
            {
                return Result<bool>.Failure("Khoản phạt không còn ở trạng thái có thể thanh toán.");
            }

            await _unitOfWork.SaveChangesAsync(ct);
            return Result<bool>.Success(true);
        }, ct);
    }

    public async Task<IReadOnlyList<CirculationIncidentDto>> GetIncidentsAsync(CancellationToken ct = default)
    {
        var settings = await _repository.GetSettingsAsync(ct);
        return await _repository.GetIncidentsAsync(settings.FinePerDay, ct);
    }

    public async Task<Result<CirculationIncidentDto>> ConfirmIncidentAsync(
        Guid id, ConfirmIncidentRequest request, Guid librarianId, CancellationToken ct = default)
    {
        if (!CirculationRules.TryParseSeverity(request.Severity, out var severity))
            return Result<CirculationIncidentDto>.Failure("Chọn mức độ: Light, Severe hoặc Lost.");
        if (request.Notes?.Length > 2000) return Result<CirculationIncidentDto>.Failure("Ghi chú tối đa 2000 ký tự.");

        var settings = await _repository.GetSettingsAsync(ct);
        return await _repository.InTransactionAsync(async () =>
        {
            var incident = await LockIncidentWithLoanAsync(id, ct);
            if (incident is null)
                return Result<CirculationIncidentDto>.Failure("Không tìm thấy hồ sơ mất/hỏng sách.");
            if (incident.BorrowRecord is not null && incident.BorrowRecord.Status != BorrowStatus.Returned)
                return Result<CirculationIncidentDto>.Failure("Cần ghi nhận trả hoặc thất lạc trên phiếu trước khi xác nhận hồ sơ.");

            if (await _repository.HasActiveLoanAsync(incident.BookCopyId, null, ct))
                return Result<CirculationIncidentDto>.Failure("Bản sao đang có phiếu mở khác. Hãy kiểm tra lại trước khi xác nhận.");
            var error = CirculationRules.ValidateIncidentConfirmation(
                incident.Kind, incident.Status, severity,
                settings.LightDamageCompensationFactor, settings.SevereDamageCompensationFactor,
                settings.LostBookCompensationFactor,
                incident.BookCopy?.Book?.Price);
            if (error is not null)
                return Result<CirculationIncidentDto>.Failure(error);
            if (await _repository.HasCompensationFineAsync(incident.BorrowRecordId, ct) || incident.CompensationFineId.HasValue)
                return Result<CirculationIncidentDto>.Failure("Hồ sơ này đã có khoản bồi thường. Không tính hai lần.");
            if (!await _repository.TryClaimIncidentAsync(incident.Id, librarianId == Guid.Empty ? null : librarianId, ct))
                return Result<CirculationIncidentDto>.Failure("Hồ sơ này đã được xác nhận hoặc không còn chờ xác nhận.");

            if (severity == BookIncidentSeverity.Lost)
                incident.Kind = BookIncidentKind.Lost;

            var now = DateTime.UtcNow;
            var bookPrice = incident.BookCopy?.Book?.Price ?? 0m;
            var compensationFactor = CirculationRules.CompensationFactor(settings, severity);
            var compensation = CirculationRules.CalculateCompensation(bookPrice, compensationFactor);
            var compensationFine = NewFine(
                incident.BorrowRecordId, incident.ReaderId, compensation,
                CirculationRules.CompensationReason(severity), $"incident:{incident.Id}");
            await _repository.AddFineAsync(compensationFine, ct);

            // Older records may already have an overdue fine. Keep that liability linked
            // without charging it again, even when no additional overdue fee is requested.
            Fine? overdueFine = await _repository.GetOverdueFineAsync(incident.BorrowRecordId, ct);
            var overdueDays = CirculationRules.CalendarOverdueDays(
                incident.BorrowRecord?.DueDate, incident.BorrowRecord?.ReturnDate ?? now);
            if (overdueFine is null && request.ApplyOverdue && overdueDays > 0 && settings.FinePerDay > 0
                && !await _repository.HasOverdueFineAsync(incident.BorrowRecordId, ct))
            {
                overdueFine = NewFine(
                    incident.BorrowRecordId, incident.ReaderId,
                    CirculationRules.OverdueFineAmount(overdueDays, settings.FinePerDay),
                    $"{CirculationRules.OverdueReasonPrefix} {overdueDays} ngày",
                    $"incident:{incident.Id}");
                await _repository.AddFineAsync(overdueFine, ct);
            }

            incident.Severity = severity;
            incident.ReplacementValue = severity == BookIncidentSeverity.Lost ? bookPrice : null;
            incident.AssessedFee = severity == BookIncidentSeverity.Lost ? null : compensation;
            incident.IncludeOverdue = overdueFine is not null;
            incident.CompensationFineId = compensationFine.Id;
            incident.OverdueFineId = overdueFine?.Id;
            incident.ConfirmedBy = librarianId == Guid.Empty ? null : librarianId;
            incident.ConfirmedAt = now;
            incident.Status = BookIncidentStatus.CompensationPending;
            incident.Description = AppendNote(incident.Description, string.IsNullOrWhiteSpace(request.Notes)
                ? $"Đã xác nhận {severity}. Mệnh giá {bookPrice:0}đ × hệ số {compensationFactor:0.##} = bồi thường {compensation:0}đ. Không tự khóa tài khoản."
                : request.Notes.Trim());
            if (incident.BookCopy != null)
                SetCopyAvailability(
                    incident.BookCopy,
                    CirculationRules.CopyConditionAfterConfirm(severity),
                    CirculationRules.CopyAvailableAfterConfirm(severity));

            await NotifyAsync(incident.ReaderId, "Bồi thường tài liệu",
                $"Thư viện đã xác nhận bồi thường {compensation:0}đ (mệnh giá {bookPrice:0}đ × hệ số {compensationFactor:0.##})"
                + (overdueFine is null ? "." : $" và phí quá hạn {overdueFine.Amount:0}đ."),
                "return", ct, entityId: incident.BorrowRecordId);
            await _unitOfWork.SaveChangesAsync(ct);
            var saved = await _repository.GetIncidentDtoAsync(incident.Id, settings.FinePerDay, ct);
            return saved is null
                ? Result<CirculationIncidentDto>.Failure("Không đọc được hồ sơ sau khi xác nhận.")
                : Result<CirculationIncidentDto>.Success(saved);
        }, ct);
    }

    public async Task<Result<CirculationIncidentDto>> RejectIncidentAsync(
        Guid id, RejectIncidentRequest request, Guid librarianId, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(request.Notes) || request.Notes.Length > 2000)
            return Result<CirculationIncidentDto>.Failure("Nhập kết luận xác minh, tối đa 2000 ký tự.");
        if (request.RestoreCopy && !IsRestorableCondition(request.Condition))
            return Result<CirculationIncidentDto>.Failure("Chọn rõ tình trạng thực tế trước khi cho sách sử dụng lại.");
        return await _repository.InTransactionAsync(async () =>
        {
            var incident = await LockIncidentWithLoanAsync(id, ct);
            if (incident is null) return Result<CirculationIncidentDto>.Failure("Không tìm thấy hồ sơ mất/hỏng sách.");
            if (incident.Status != BookIncidentStatus.PendingReview)
                return Result<CirculationIncidentDto>.Failure("Chỉ từ chối hồ sơ đang chờ xác nhận.");
            if (request.RestoreCopy && incident.BorrowRecord.Status != BorrowStatus.Returned)
                return Result<CirculationIncidentDto>.Failure("Sách chưa được ghi nhận trả. Không thể xác nhận đưa về kho.");
            if (request.RestoreCopy && await _repository.HasActiveLoanAsync(incident.BookCopyId, null, ct))
                return Result<CirculationIncidentDto>.Failure("Bản sao đang có phiếu mở. Hãy tải lại trạng thái.");
            if (!await _repository.TryClaimIncidentAsync(id, librarianId == Guid.Empty ? null : librarianId, ct))
                return Result<CirculationIncidentDto>.Failure("Hồ sơ vừa được người khác xử lý. Hãy tải lại.");
            incident.Status = BookIncidentStatus.Rejected;
            incident.ConfirmedBy = librarianId == Guid.Empty ? null : librarianId;
            incident.ConfirmedAt = DateTime.UtcNow;
            incident.Description = AppendNote(incident.Description, $"Từ chối hồ sơ {FormatPickup(DateTime.UtcNow)}: {request.Notes.Trim()}");
            if (request.RestoreCopy && incident.BookCopy is not null)
            {
                SetCopyAvailability(incident.BookCopy, ParseCondition(request.Condition), true);
                incident.BookCopy.Location = null;
                incident.Description = AppendNote(incident.Description, $"Đã kiểm tra bản sao: {request.Condition}. Trong kho chờ xếp kệ.");
            }
            // Rejecting responsibility does not erase overdue time, even when no compensation applies.
            var settings = await _repository.GetSettingsAsync(ct);
            if (incident.BorrowRecord.Status == BorrowStatus.Returned)
                await AddOverdueFineIfNeededAsync(incident.BorrowRecord,
                    CirculationRules.CalendarOverdueDays(incident.BorrowRecord.DueDate, incident.BorrowRecord.ReturnDate ?? DateTime.UtcNow), settings.FinePerDay, ct);
            await NotifyAsync(incident.ReaderId, "Hồ sơ sự cố đã được từ chối", request.Notes.Trim(), "return", ct, entityId: incident.BorrowRecordId);
            await _unitOfWork.SaveChangesAsync(ct);
            var saved = await _repository.GetIncidentDtoAsync(id, settings.FinePerDay, ct);
            return saved is null ? Result<CirculationIncidentDto>.Failure("Không đọc được hồ sơ sau xử lý.") : Result<CirculationIncidentDto>.Success(saved);
        }, ct);
    }

    private async Task<BookIncident?> LockIncidentWithLoanAsync(Guid id, CancellationToken ct)
    {
        var incident = await _repository.GetTrackedIncidentAsync(id, ct);
        if (incident is null) return null;
        // Receiving a return locks the loan before updating its incident. Keep the same
        // order for assessment/recovery to avoid a loan <-> incident deadlock.
        await _repository.LockBorrowRequestAsync(incident.BorrowRecordId, ct);
        await _repository.ReloadTrackedLoanAsync(incident.BorrowRecordId, ct);
        await _repository.LockIncidentAsync(id, ct);
        return await _repository.GetTrackedIncidentAsync(id, ct);
    }

    private static bool IsRestorableCondition(string? value)
        => Enum.TryParse<BookCondition>(value, true, out var condition)
           && condition is BookCondition.Good or BookCondition.Fair or BookCondition.LightDamaged;

    public async Task<Result<CirculationIncidentDto>> RestoreIncidentCopyAsync(
        Guid id, RestoreIncidentCopyRequest request, Guid librarianId, CancellationToken ct = default)
    {
        if (!IsRestorableCondition(request.Condition) || string.IsNullOrWhiteSpace(request.Notes) || request.Notes.Length > 2000)
            return Result<CirculationIncidentDto>.Failure("Chọn tình trạng đủ điều kiện sử dụng và ghi kết quả kiểm tra, tối đa 2000 ký tự.");
        return await _repository.InTransactionAsync(async () =>
        {
            var incident = await LockIncidentWithLoanAsync(id, ct);
            if (incident is null) return Result<CirculationIncidentDto>.Failure("Không tìm thấy hồ sơ.");
            if (incident.Status == BookIncidentStatus.PendingReview || incident.BorrowRecord.Status != BorrowStatus.Returned)
                return Result<CirculationIncidentDto>.Failure("Cần xử lý hồ sơ và ghi nhận trả trước khi khôi phục bản sao.");
            if (incident.BookCopy.Condition is not (BookCondition.Damaged or BookCondition.Lost))
                return Result<CirculationIncidentDto>.Failure("Bản sao đã đủ điều kiện sử dụng; không xác nhận lần nữa.");
            if (await _repository.HasActiveLoanAsync(incident.BookCopyId, null, ct))
                return Result<CirculationIncidentDto>.Failure("Bản sao đang có phiếu mở; không thể khôi phục.");
            var settings = await _repository.GetSettingsAsync(ct);
            var history = await _repository.GetCopyHistoryAsync(incident.BookCopyId, settings.FinePerDay, ct);
            if (history.Incidents.FirstOrDefault()?.Id != incident.Id)
                return Result<CirculationIncidentDto>.Failure("Có hồ sơ mới hơn cho bản sao này. Hãy mở hồ sơ mới nhất.");
            SetCopyAvailability(incident.BookCopy, ParseCondition(request.Condition), true);
            incident.BookCopy.Location = null;
            incident.Description = AppendNote(incident.Description,
                $"Kiểm tra/khôi phục {FormatPickup(DateTime.UtcNow)} bởi {librarianId}: {request.Notes.Trim()} · Tình trạng {request.Condition}. Trong kho chờ xếp kệ.");
            await _unitOfWork.SaveChangesAsync(ct);
            var saved = await _repository.GetIncidentDtoAsync(id, settings.FinePerDay, ct);
            return saved is null ? Result<CirculationIncidentDto>.Failure("Không đọc được hồ sơ.") : Result<CirculationIncidentDto>.Success(saved);
        }, ct);
    }

    public async Task<CirculationIncidentDto?> GetIncidentAsync(Guid id, CancellationToken ct = default)
        => await _repository.GetIncidentDtoAsync(id, (await _repository.GetSettingsAsync(ct)).FinePerDay, ct);

    public async Task<CopyCirculationHistoryDto> GetCopyHistoryAsync(Guid id, CancellationToken ct = default)
        => await _repository.GetCopyHistoryAsync(id, (await _repository.GetSettingsAsync(ct)).FinePerDay, ct);

    public async Task<StaffLoanDetailDto?> GetLoanDetailAsync(Guid id, CancellationToken ct = default)
        => await _repository.GetLoanDetailAsync(id, (await _repository.GetSettingsAsync(ct)).FinePerDay, ct);

    // Called in the same transaction as shelving, after copies have been saved.
    public async Task ReadyReservationsAfterShelvingAsync(IEnumerable<Guid> bookIds, CancellationToken ct = default)
    {
        var settings = await _repository.GetSettingsAsync(ct);
        foreach (var bookId in bookIds.Distinct().OrderBy(id => id))
        {
            await _repository.LockReservationBookAsync(bookId, ct);
            while (await ReadyNextReservationAsync(bookId, settings, ct) is not null)
                await _unitOfWork.SaveChangesAsync(ct);
        }
    }

    public async Task<IReadOnlyList<CirculationLoanDto>> GetPendingAsync(CancellationToken ct = default)
    {
        await ExpireUncollectedPickupsAsync(ct);
        var settings = await _repository.GetSettingsAsync(ct);
        return await _repository.GetPendingAsync(settings.FinePerDay, ct);
    }

    public async Task<IReadOnlyList<CirculationLoanDto>> ExpireUncollectedPickupsAsync(CancellationToken ct = default)
    {
        const int pickupGraceMinutes = 30;
        var nowUtc = DateTime.UtcNow;
        var ids = await _repository.GetExpiredPickupRequestIdsAsync(nowUtc, 100, ct);
        var expired = new List<CirculationLoanDto>();
        var settings = await _repository.GetSettingsAsync(ct);

        foreach (var id in ids)
        {
            var result = await _repository.InTransactionAsync(async () =>
            {
                await _repository.LockBorrowRequestAsync(id, ct);
                var loan = await _repository.GetTrackedLoanAsync(id, ct);
                if (loan is null)
                    return null;
                await _repository.ReloadTrackedLoanAsync(id, ct);
                if (loan.Status is not (BorrowStatus.Pending or BorrowStatus.Approved)
                    || loan.PickupAt is null)
                    return null;

                var deadlineUtc = CirculationRules.GetPickupDeadlineUtc(loan.PickupAt.Value, settings);
                if (nowUtc <= deadlineUtc.AddMinutes(pickupGraceMinutes))
                    return null;

                loan.Status = BorrowStatus.Rejected;
                loan.Notes = AppendNote(loan.Notes, "Tự hủy vì độc giả không đến trong buổi đã hẹn (sau 30 phút).");
                if (loan.BookCopy is not null)
                    SetCopyAvailability(loan.BookCopy, loan.BookCopy.Condition, loan.BookCopy.Condition is not (BookCondition.Damaged or BookCondition.Lost));
                await NotifyAsync(loan.ReaderId, "Yêu cầu mượn đã hết hạn",
                    $"Yêu cầu nhận “{loan.BookCopy?.Book?.Title}” đã tự hủy vì bạn không đến trong buổi hẹn. Bản sao đã được bỏ giữ; vị trí sách được giữ nguyên.",
                    "borrow", ct, entityId: loan.Id);
                await _unitOfWork.SaveChangesAsync(ct);
                if (loan.BookCopy is not null)
                {
                    await _repository.NotifyShelfRestockIfNeededAsync(loan.BookCopy.BookId, loan.BookCopy.Book?.Title, ct);
                    await _unitOfWork.SaveChangesAsync(ct);
                }
                return await _repository.GetLoanAsync(id, settings.FinePerDay, ct);
            }, ct);
            if (result is not null)
                expired.Add(result);
        }

        return expired;
    }

    public async Task<IReadOnlyList<CirculationReservationDto>> GetReservationsAsync(CancellationToken ct = default)
    {
        await ExpireAndReadyReservationsAsync(ct);
        return await _repository.GetReservationsAsync(ct);
    }

    public async Task<Result<IReadOnlyList<CirculationReservationDto>>> GetMyReservationsAsync(
        Guid readerId, CancellationToken ct = default)
    {
        if (readerId == Guid.Empty)
            return Result<IReadOnlyList<CirculationReservationDto>>.Failure("Không xác định được tài khoản.");
        await ExpireAndReadyReservationsAsync(ct);
        return Result<IReadOnlyList<CirculationReservationDto>>.Success(
            await _repository.GetReservationsForReaderAsync(readerId, ct));
    }

    public Task<Result<CirculationReservationDto>> CreateReservationAsync(
        CreateReservationRequest request, CancellationToken ct = default)
        => CreateReservationCoreAsync(request.ReaderKey, request.Barcode, ct);

    public Task<Result<CirculationReservationDto>> CreateMyReservationAsync(
        Guid readerId, string? barcode, CancellationToken ct = default)
        => CreateReservationCoreAsync(readerId.ToString(), barcode, ct);

    public async Task<Result<CirculationReservationDto>> CreateLibrarianReservationAsync(
        CreateLibrarianReservationRequest request, CancellationToken ct = default)
    {
        if (request.ReaderId == Guid.Empty || request.BookId == Guid.Empty)
            return Result<CirculationReservationDto>.Failure("Chọn độc giả và đầu sách hợp lệ.");

        await ExpireAndReadyReservationsAsync(ct);
        var settings = await _repository.GetSettingsAsync(ct);
        if (!settings.AllowReservation)
            return Result<CirculationReservationDto>.Failure("Chính sách hiện không cho đặt trước.");
        var title = await _repository.GetBookTitleAsync(request.BookId, ct);
        if (title is null)
            return Result<CirculationReservationDto>.Failure("Không tìm thấy đầu sách.");

        return await _repository.InTransactionAsync(async () =>
        {
            await _repository.LockReservationBookAsync(request.BookId, ct);
            var reader = await _repository.FindReaderAccountAsync(request.ReaderId, ct);
            if (reader is null)
                return Result<CirculationReservationDto>.Failure("Không tìm thấy độc giả.");
            var accountError = CirculationRules.ValidateBorrower(
                reader.Status, reader.IsActive, reader.MembershipExpiresAt, DateTime.UtcNow);
            if (accountError is not null)
                return Result<CirculationReservationDto>.Failure(accountError);
            if (await _repository.HasOpenReservationAsync(request.ReaderId, request.BookId, ct))
                return Result<CirculationReservationDto>.Failure("Độc giả đã có yêu cầu đặt trước cho sách này.");
            if (await _repository.HasActiveLoanForBookAsync(request.ReaderId, request.BookId, ct))
                return Result<CirculationReservationDto>.Failure("Độc giả đã có phiếu mượn đang mở cho sách này.");

            var available = await _repository.CountAvailableCopiesAsync(request.BookId, ct);
            var held = await _repository.CountReadyReservationsAsync(request.BookId, Guid.Empty, ct);
            if (available > held)
                return Result<CirculationReservationDto>.Failure("Sách vẫn còn bản sao có thể mượn, không cần đặt trước.");

            var reservation = new Reservation
            {
                ReaderId = request.ReaderId,
                BookId = request.BookId,
                Status = CirculationRules.ReservationPending,
                ReservedAt = DateTime.UtcNow,
                Notes = "Đặt trước khi không còn bản sao có thể mượn."
            };
            await _repository.AddReservationAsync(reservation, ct);
            await NotifyAsync(request.ReaderId, "Đã đặt trước",
                $"Đã ghi nhận đặt trước “{title}”. Bạn sẽ được thông báo khi sách sẵn sàng để gửi yêu cầu mượn.",
                "reservation", ct, href: $"/books/{reservation.BookId}", entityId: reservation.Id);
            await _unitOfWork.SaveChangesAsync(ct);

            var saved = (await _repository.GetReservationsForReaderAsync(request.ReaderId, ct))
                .FirstOrDefault(item => item.Id == reservation.Id);
            return saved is null
                ? Result<CirculationReservationDto>.Failure("Không đọc được đặt chỗ vừa tạo.")
                : Result<CirculationReservationDto>.Success(saved);
        }, ct);
    }

    public async Task<Result<CirculationReservationDto>> CreateMyReservationForBookAsync(
        Guid readerId, Guid bookId, CancellationToken ct = default)
    {
        if (readerId == Guid.Empty || bookId == Guid.Empty)
            return Result<CirculationReservationDto>.Failure("Không xác định được độc giả hoặc sách.");

        await ExpireAndReadyReservationsAsync(ct);
        var settings = await _repository.GetSettingsAsync(ct);
        if (!settings.AllowReservation)
            return Result<CirculationReservationDto>.Failure("Chính sách hiện không cho đặt trước.");

        var title = await _repository.GetBookTitleAsync(bookId, ct);
        if (title is null)
            return Result<CirculationReservationDto>.Failure("Không tìm thấy đầu sách.");

        return await _repository.InTransactionAsync(async () =>
        {
            await _repository.LockReservationBookAsync(bookId, ct);
            var reader = await _repository.FindReaderAsync(readerId.ToString(), ct);
            if (reader is null)
                return Result<CirculationReservationDto>.Failure("Không tìm thấy độc giả.");
            var accountError = CirculationRules.ValidateBorrower(
                reader.Status, reader.IsActive, reader.MembershipExpiresAt, DateTime.UtcNow);
            if (accountError is not null)
                return Result<CirculationReservationDto>.Failure(accountError);
            if (await _repository.HasOpenReservationAsync(readerId, bookId, ct))
                return Result<CirculationReservationDto>.Failure("Bạn đã có yêu cầu đặt trước cho sách này.");
            if (await _repository.HasActiveLoanForBookAsync(readerId, bookId, ct))
                return Result<CirculationReservationDto>.Failure("Bạn đã có phiếu mượn đang mở cho sách này.");

            var available = await _repository.CountAvailableCopiesAsync(bookId, ct);
            var held = await _repository.CountReadyReservationsAsync(bookId, Guid.Empty, ct);
            if (available > held)
                return Result<CirculationReservationDto>.Failure("Sách vẫn còn bản sao có thể mượn. Hãy gửi yêu cầu mượn sách.");

            var reservation = new Reservation
            {
                ReaderId = readerId,
                BookId = bookId,
                Status = CirculationRules.ReservationPending,
                ReservedAt = DateTime.UtcNow,
                Notes = "Độc giả đặt trước khi không còn bản sao có thể mượn."
            };
            await _repository.AddReservationAsync(reservation, ct);
            await NotifyAsync(readerId, "Đã đặt trước",
                $"Đã ghi nhận đặt trước “{title}”. Bạn sẽ được thông báo khi sách sẵn sàng để gửi yêu cầu mượn.",
                "reservation", ct, href: $"/books/{reservation.BookId}", entityId: reservation.Id);
            await _unitOfWork.SaveChangesAsync(ct);

            var saved = (await _repository.GetReservationsForReaderAsync(readerId, ct))
                .FirstOrDefault(item => item.Id == reservation.Id);
            return saved is null
                ? Result<CirculationReservationDto>.Failure("Không đọc được đặt trước vừa tạo.")
                : Result<CirculationReservationDto>.Success(saved);
        }, ct);
    }

    public async Task<Result<bool>> CancelReservationAsync(Guid id, Guid actorId, bool byLibrarian, CancellationToken ct = default)
    {
        var reservation = await _repository.GetTrackedReservationAsync(id, ct);
        if (reservation is null)
            return Result<bool>.Failure("Không tìm thấy đặt trước.");
        if (!byLibrarian && actorId != reservation.ReaderId)
            return Result<bool>.Failure("Bạn chỉ được hủy đặt trước của mình.");
        if (reservation.Status is CirculationRules.ReservationFulfilled or CirculationRules.ReservationCancelled)
            return Result<bool>.Failure("Yêu cầu đặt trước này không còn hiệu lực.");

        var bookId = reservation.BookId;
        var wasReady = reservation.Status == CirculationRules.ReservationReady;
        reservation.Status = CirculationRules.ReservationCancelled;
        await NotifyAsync(reservation.ReaderId, "Đã hủy đặt trước",
            $"Yêu cầu đặt trước “{reservation.Book?.Title}” đã được hủy.",
            "reservation", ct, href: $"/books/{reservation.BookId}", entityId: reservation.Id);
        await _unitOfWork.SaveChangesAsync(ct);
        if (wasReady)
        {
            await ReadyNextReservationAsync(bookId, await _repository.GetSettingsAsync(ct), ct);
            await _unitOfWork.SaveChangesAsync(ct);
        }
        return Result<bool>.Success(true);
    }

    public async Task<Result<CirculationIncidentDto>> ReportIncidentAsync(
        Guid readerId, Guid loanId, ReportIncidentRequest request, CancellationToken ct = default)
    {
        if (readerId == Guid.Empty)
            return Result<CirculationIncidentDto>.Failure("Không xác định được tài khoản.");
        if (request.Notes?.Length > 2000)
            return Result<CirculationIncidentDto>.Failure("Ghi chú tối đa 2000 ký tự.");
        return await _repository.InTransactionAsync(async () =>
        {
            await _repository.LockBorrowRequestAsync(loanId, ct);
            var loan = await _repository.GetTrackedLoanAsync(loanId, ct);
            if (loan is null || loan.ReaderId != readerId)
                return Result<CirculationIncidentDto>.Failure("Không tìm thấy phiếu mượn của bạn.");
            await _repository.ReloadTrackedLoanAsync(loanId, ct);
            if (loan.Status is not (BorrowStatus.Borrowed or BorrowStatus.Overdue))
                return Result<CirculationIncidentDto>.Failure("Chỉ báo mất/hỏng trên phiếu đang mượn.");
            if (await _repository.HasOpenIncidentAsync(loan.Id, ct) || await _repository.HasCompensationFineAsync(loan.Id, ct))
                return Result<CirculationIncidentDto>.Failure("Phiếu này đã có hồ sơ sự cố. Chờ thủ thư xác minh, chưa tính bồi thường.");

            var condition = request.Kind.Equals("Lost", StringComparison.OrdinalIgnoreCase)
                ? BookCondition.Lost
                : BookCondition.Damaged;
            var incident = CirculationRules.CreatePendingIncident(loan.Id, loan.BookCopyId, loan.ReaderId, condition, readerId);
            incident.Description = AppendNote(incident.Description,
                string.IsNullOrWhiteSpace(request.Notes)
                    ? "Độc giả tự báo cáo. Chưa xác nhận mất/hỏng và chưa lập bồi thường."
                    : request.Notes.Trim());
            loan.Notes = AppendNote(loan.Notes, "Độc giả báo cáo sự cố. Chờ thủ thư đối chiếu.");
            await _repository.AddIncidentAsync(incident, ct);
            await _unitOfWork.SaveChangesAsync(ct);

            var settings = await _repository.GetSettingsAsync(ct);
            var saved = await _repository.GetIncidentDtoAsync(incident.Id, settings.FinePerDay, ct);
            return saved is null
                ? Result<CirculationIncidentDto>.Failure("Không đọc được hồ sơ vừa tạo.")
                : Result<CirculationIncidentDto>.Success(saved);
        }, ct);
    }

    public Task<IReadOnlyList<CirculationActivityDto>> GetRecentActivityAsync(CancellationToken ct = default)
        => _repository.GetRecentActivityAsync(ct);

    public Task<IReadOnlyList<CirculationCopyIssueDto>> GetCopyIssuesAsync(CancellationToken ct = default)
        => _repository.GetCopyIssuesAsync(ct);

    public static Guid ReadUserId(ClaimsPrincipal user)
    {
        var value = user.FindFirstValue(ClaimTypes.NameIdentifier) ?? user.FindFirstValue("sub");
        return Guid.TryParse(value, out var id) ? id : Guid.Empty;
    }

    private async Task<Result<(UserProfile Reader, BookCopy Copy, CirculationSettings Settings)>> PrepareBorrowAsync(
        string? readerKeyRaw, string? barcodeRaw, string emptyMessage, CancellationToken ct)
    {
        var readerKey = readerKeyRaw?.Trim() ?? string.Empty;
        var barcode = barcodeRaw?.Trim() ?? string.Empty;
        if (readerKey.Length == 0 || barcode.Length == 0)
            return Result<(UserProfile, BookCopy, CirculationSettings)>.Failure(emptyMessage);

        await ExpireAndReadyReservationsAsync(ct);
        var reader = await _repository.FindReaderAsync(readerKey, ct);
        if (reader is null)
            return Result<(UserProfile, BookCopy, CirculationSettings)>.Failure("Không tìm thấy độc giả. Hãy nhập email hoặc mã sinh viên.");

        var now = DateTime.UtcNow;
        var settings = await _repository.GetSettingsAsync(ct);
        var readerError = await CheckReaderAsync(reader, settings, now, ct);
        if (readerError is not null)
            return Result<(UserProfile, BookCopy, CirculationSettings)>.Failure(readerError);

        var copy = await _repository.FindCopyByBarcodeAsync(barcode, ct);
        var copyError = await CheckCopyAsync(copy, reader.Id, ct);
        if (copyError is not null)
            return Result<(UserProfile, BookCopy, CirculationSettings)>.Failure(copyError);

        return Result<(UserProfile, BookCopy, CirculationSettings)>.Success((reader, copy!, settings));
    }

    private async Task<Result<CirculationLoanDto>> CreateBorrowRequestAsync(
        Guid readerId, Guid bookId, DateTimeOffset pickupAt, CancellationToken ct)
    {
        if (readerId == Guid.Empty)
            return Result<CirculationLoanDto>.Failure("Không xác định được tài khoản.");

        var settings = await _repository.GetSettingsAsync(ct);
        if (!CirculationRules.IsPickupSlot(settings, pickupAt, DateTimeOffset.UtcNow))
            return Result<CirculationLoanDto>.Failure("Khung giờ nhận sách không hợp lệ hoặc đã hết hạn. Vui lòng chọn lại.");

        var reader = await _repository.FindReaderAsync(readerId.ToString(), ct);
        if (reader is null)
            return Result<CirculationLoanDto>.Failure("Không tìm thấy độc giả.");
        var readerError = await CheckReaderAsync(reader, settings, DateTime.UtcNow, ct);
        if (readerError is not null)
        {
            await NotifyAsync(reader.Id, "Yêu cầu mượn bị từ chối", readerError, "borrow", ct);
            await _unitOfWork.SaveChangesAsync(ct);
            return Result<CirculationLoanDto>.Failure(readerError);
        }

        return await _repository.InTransactionAsync(async () =>
        {
            await _repository.LockBorrowReaderAsync(readerId, ct);

            var currentSettings = await _repository.GetSettingsAsync(ct);
            var currentReader = await _repository.FindReaderAsync(readerId.ToString(), ct);
            if (currentReader is null)
                return Result<CirculationLoanDto>.Failure("Không tìm thấy độc giả.");
            var currentTime = DateTime.UtcNow;
            var currentReaderError = await CheckReaderAsync(currentReader, currentSettings, currentTime, ct);
            if (currentReaderError is not null)
            {
                await NotifyAsync(readerId, "Yêu cầu mượn bị từ chối", currentReaderError, "borrow", ct);
                await _unitOfWork.SaveChangesAsync(ct);
                return Result<CirculationLoanDto>.Failure(currentReaderError);
            }
            if (!CirculationRules.IsPickupSlot(currentSettings, pickupAt, DateTimeOffset.UtcNow))
                return Result<CirculationLoanDto>.Failure("Khung giờ nhận sách không còn hợp lệ. Vui lòng chọn lại.");

            await _repository.LockPickupSlotAsync(pickupAt.UtcDateTime, ct);
            var pickupRequests = await _repository.CountPickupRequestsAsync(pickupAt.UtcDateTime, ct);
            if (pickupRequests >= Math.Max(1, currentSettings.PickupCapacityPerSlot))
                return Result<CirculationLoanDto>.Failure("Khung giờ nhận sách đã đủ số lượt. Vui lòng chọn khung giờ khác.");

            var copy = await _repository.FindAvailableCopyForBookAsync(bookId, ct);
            var copyError = await CheckCopyAsync(copy, readerId, ct);
            if (copyError is not null)
                return Result<CirculationLoanDto>.Failure(copyError);
            if (!await _repository.TryClaimCopyAsync(copy!.Id, ct))
                return Result<CirculationLoanDto>.Failure("Bản sao vừa được độc giả khác đặt. Vui lòng thử lại.");

            // A request holds the copy on its shelf; only physical handoff removes it.
            copy.IsAvailable = false;
            var isMorning = CirculationRules.IsMorning(pickupAt.UtcDateTime, currentSettings);
            var borrowDays = CirculationRules.BorrowDays(currentSettings, copy.Book?.Language);
            var expectedDueDate = borrowDays > 0 ? CirculationRules.CalculateDueDate(pickupAt.UtcDateTime, borrowDays, isMorning, currentSettings) : (DateTime?)null;
            var loan = new BorrowRecord
            {
                ReaderId = readerId,
                BookCopyId = copy.Id,
                PickupAt = pickupAt.UtcDateTime,
                DueDate = expectedDueDate,
                Status = BorrowStatus.Pending,
                PickupQrToken = GeneratePickupQrToken(),
                Notes = "Độc giả gửi yêu cầu và đã giữ bản sao. Chờ thủ thư tiếp nhận."
            };
            await _repository.AddLoanAsync(loan, ct);
            await NotifyAsync(readerId, "Đã gửi yêu cầu mượn",
                $"Yêu cầu mượn “{copy.Book.Title}” đã được gửi. Lịch nhận: {FormatPickup(loan.PickupAt)}. Bản sao {copy.Barcode} đang được giữ cho bạn.",
                "borrow", ct, entityId: loan.Id);
            await _unitOfWork.SaveChangesAsync(ct);
            await _repository.NotifyShelfRestockIfNeededAsync(copy.BookId, copy.Book.Title, ct);
            await _unitOfWork.SaveChangesAsync(ct);
            var result = await _repository.GetLoanAsync(loan.Id, currentSettings.FinePerDay, ct);
            return result is null
                ? Result<CirculationLoanDto>.Failure("Không đọc được yêu cầu mượn vừa tạo.")
                : Result<CirculationLoanDto>.Success(result);
        }, ct);
    }

    private async Task<Result<CirculationReservationDto>> CreateReservationCoreAsync(
        string? readerKeyRaw, string? barcodeRaw, CancellationToken ct)
    {
        var reader = await _repository.FindReaderAsync(readerKeyRaw?.Trim() ?? string.Empty, ct);
        if (reader is null)
            return Result<CirculationReservationDto>.Failure("Không tìm thấy độc giả.");
        var copy = await _repository.FindCopyByBarcodeAsync(barcodeRaw?.Trim() ?? string.Empty, ct);
        if (copy is null)
            return Result<CirculationReservationDto>.Failure("Không tìm thấy sách theo mã vạch.");
        return await CreateLibrarianReservationAsync(
            new CreateLibrarianReservationRequest(reader.Id, copy.BookId), ct);
    }

    private async Task<string?> CheckReaderAsync(
        UserProfile reader, CirculationSettings settings, DateTime now, CancellationToken ct, Guid? exceptLoanId = null)
    {
        var accountError = CirculationRules.ValidateBorrower(reader.Status, reader.IsActive, reader.MembershipExpiresAt, now);
        if (accountError is not null)
            return accountError;
        if (settings.RestrictIfUnpaid && await _repository.HasUnpaidFinesAsync(reader.Id, ct, exceptLoanId))
            return "Độc giả còn phí chưa thanh toán nên bị hạn chế mượn. Vẫn có thể xem khoản phí.";
        if (settings.BlockBorrowIfOverdue && await _repository.HasOverdueLoansAsync(reader.Id, now, ct))
            return "Độc giả còn sách quá hạn nên chưa thể mượn thêm.";
        var maxBooks = CirculationRules.MaxBooksFor(settings, reader.ReaderType);
        if (maxBooks is > 0 && await _repository.CountActiveLoansAsync(reader.Id, exceptLoanId, ct) >= maxBooks.Value)
            return $"Đã đạt hạn mức mượn ({maxBooks.Value} tài liệu).";
        return null;
    }

    private async Task<string?> CheckCopyAsync(
        BookCopy? copy, Guid readerId, CancellationToken ct, Guid? exceptLoanId = null)
    {
        if (copy is null)
            return "Không tìm thấy bản sao sách.";
        if (copy.Condition is BookCondition.Damaged or BookCondition.Lost)
            return "Bản sao đang hư hỏng hoặc thất lạc, không cho mượn.";
        if (!copy.IsAvailable || await _repository.HasActiveLoanAsync(copy.Id, exceptLoanId, ct))
            return "Bản sao này hiện không sẵn sàng để mượn.";
        if (string.IsNullOrWhiteSpace(copy.Location))
            return "Bản sao đang ở kho. Thủ thư cần chuyển bản sao lên kệ trước khi cho độc giả mượn.";
        if (await _repository.HasOtherBorrowRequestAsync(copy.Id, exceptLoanId ?? Guid.Empty, ct))
            return "Bản sao đang được giữ cho một yêu cầu mượn khác.";
        var readyCount = await _repository.CountReadyReservationsAsync(copy.BookId, readerId, ct);
        if (readyCount > 0 && await _repository.CountAvailableCopiesAsync(copy.BookId, ct) <= readyCount)
            return "Bản sao đang được giữ cho độc giả đặt trước.";
        return null;
    }

    private async Task<bool> OpenIncidentIfNeededAsync(
        BorrowRecord loan, BookCondition condition, Guid librarianId, CancellationToken ct,
        string? returnNotes = null, BookIncidentSeverity severity = BookIncidentSeverity.Unknown)
    {
        loan.Notes = AppendNote(loan.Notes, condition == BookCondition.Lost
            ? CirculationRules.LostNote
            : CirculationRules.DamagedNote);
        if (await _repository.HasOpenIncidentAsync(loan.Id, ct) || await _repository.HasCompensationFineAsync(loan.Id, ct))
            return false;
        var incident = CirculationRules.CreatePendingIncident(loan.Id, loan.BookCopyId, loan.ReaderId, condition, librarianId, severity);
        incident.Description = AppendNote(incident.Description, $"Nhận trả {FormatPickup(DateTime.UtcNow)}: {returnNotes?.Trim()}");
        await _repository.AddIncidentAsync(incident, ct);
        return true;
    }

    private async Task<decimal?> AddOverdueFineIfNeededAsync(
        BorrowRecord loan, int overdueDays, int feePerDay, CancellationToken ct)
    {
        if (overdueDays <= 0 || feePerDay <= 0)
            return null;
        if (await _repository.HasOverdueFineAsync(loan.Id, ct))
            return null;
        var amount = CirculationRules.OverdueFineAmount(overdueDays, feePerDay);
        await _repository.AddFineAsync(
            NewFine(loan.Id, loan.ReaderId, amount, $"{CirculationRules.OverdueReasonPrefix} {overdueDays} ngày"), ct);
        return amount;
    }

    private async Task<string?> FineDuplicateErrorAsync(Guid loanId, string reason, CancellationToken ct)
    {
        if (CirculationRules.IsCompensationReason(reason))
        {
            if (await _repository.HasCompensationFineAsync(loanId, ct))
                return "Phiếu này đã có khoản bồi thường. Không tính hai lần.";
            if (await _repository.HasOpenIncidentAsync(loanId, ct))
                return "Hồ sơ mất/hỏng đang chờ xác nhận. Thủ thư xác minh rồi mới lập bồi thường.";
            return null;
        }
        if (CirculationRules.IsOverdueReason(reason) && await _repository.HasOverdueFineAsync(loanId, ct))
            return "Phiếu này đã có phí quá hạn.";
        if (!CirculationRules.IsOverdueReason(reason) && await _repository.HasOpenFineAsync(loanId, ct))
            return "Phiếu này đã có khoản phạt chưa thanh toán.";
        return null;
    }

    private async Task ExpireAndReadyReservationsAsync(CancellationToken ct)
    {
        var settings = await _repository.GetSettingsAsync(ct);
        var expiredReservations = await _repository.ExpireReadyReservationsAsync(ct);
        foreach (var reservation in expiredReservations)
        {
            await NotifyAsync(reservation.ReaderId, "Đặt trước đã hết hạn",
                $"Thời gian giữ “{reservation.BookTitle}” đã kết thúc. Bạn có thể đặt trước lại nếu vẫn cần sách.",
                "reservation", ct, href: $"/books/{reservation.BookId}", entityId: reservation.Id);
        }
        foreach (var bookId in expiredReservations.Select(item => item.BookId).Distinct())
            await ReadyNextReservationAsync(bookId, settings, ct);
        if (expiredReservations.Count > 0)
            await _unitOfWork.SaveChangesAsync(ct);
    }

    public Task ProcessReservationExpirationsAsync(CancellationToken ct = default)
        => ExpireAndReadyReservationsAsync(ct);

    private async Task<Reservation?> ReadyNextReservationAsync(Guid bookId, CirculationSettings settings, CancellationToken ct)
    {
        if (bookId == Guid.Empty) return null;
        var available = await _repository.CountAvailableCopiesAsync(bookId, ct);
        if (available <= 0) return null;
        var ready = await _repository.CountReadyReservationsAsync(bookId, Guid.Empty, ct);
        if (available <= ready) return null;
        var next = await _repository.ReadyNextReservationAsync(bookId, CirculationRules.PickupHours(settings), ct);
        if (next is null) return null;
        await NotifyAsync(next.ReaderId, "Sách sẵn sàng nhận",
            $"“{next.Book.Title}” đã sẵn sàng. Hãy gửi yêu cầu mượn trước {next.ExpiresAt:dd/MM/yyyy HH:mm}.", "reservation", ct, href: $"/books/{bookId}", entityId: next.Id);
        return next;
    }

    private async Task CompleteReservationAsync(Guid readerId, Guid bookId, DateTime now, CancellationToken ct)
    {
        if (bookId == Guid.Empty) return;
        var reservation = await _repository.FindOpenReservationAsync(readerId, bookId, ct);
        if (reservation is null) return;
        reservation.Status = CirculationRules.ReservationFulfilled;
        reservation.FulfilledAt = now;
    }

    private async Task TryResolveIncidentAfterPaymentAsync(Guid fineId, CancellationToken ct)
    {
        var incident = await _repository.FindIncidentByFineIdAsync(fineId, ct);
        if (incident is null || incident.Status != BookIncidentStatus.CompensationPending)
            return;
        var compensationPaid = incident.CompensationFine is null
            || incident.CompensationFine.Status is FineStatus.Paid or FineStatus.Waived;
        var overduePaid = incident.OverdueFine is null
            || incident.OverdueFine.Status is FineStatus.Paid or FineStatus.Waived;
        if (!compensationPaid || !overduePaid)
            return;
        incident.Status = BookIncidentStatus.Resolved;
        incident.Description = AppendNote(incident.Description, "Đã thanh toán bồi thường. Không tự mở khóa tài khoản nếu còn hạn chế khác.");
    }

    private Task NotifyAsync(
        Guid userId,
        string title,
        string message,
        string type,
        CancellationToken ct,
        string? href = null,
        Guid? entityId = null)
        => _repository.AddNotificationAsync(new Notification
        {
            UserId = userId,
            Title = title,
            Message = message,
            Type = type,
            Metadata = JsonSerializer.Serialize(new
            {
                href = href ?? type switch
                {
                    "borrow" or "return" or "renewal" or "due_soon" or "overdue" => "/history?tab=loans",
                    "fine" or "fine_paid" => "/history?tab=fines",
                    "reservation" => "/books",
                    _ => (string?)null
                },
                entityId
            })
        }, ct);

    private static Fine NewFine(Guid loanId, Guid readerId, decimal amount, string reason, string? notes = null)
        => new()
        {
            BorrowRecordId = loanId,
            ReaderId = readerId,
            Amount = amount,
            Reason = reason,
            Status = FineStatus.Pending,
            Notes = notes
        };

    private async Task AddExternalServiceFeeAsync(
        BorrowRecord loan, UserProfile reader, CirculationSettings settings, bool renewal, CancellationToken ct)
    {
        var amount = CirculationRules.ServiceFee(settings, reader.ReaderType, renewal);
        if (amount <= 0) return;
        var reason = renewal ? CirculationRules.RenewalServiceFeeReason : CirculationRules.BorrowServiceFeeReason;
        var unit = renewal ? "lần gia hạn" : "lượt mượn";
        var policyKey = renewal ? "external_renewal_fee" : "external_borrow_fee";
        await _repository.AddFineAsync(NewFine(
            loan.Id,
            reader.Id,
            amount,
            reason,
            $"Phí dịch vụ {unit} cho độc giả bên ngoài trường. Mức phí tại thời điểm phát sinh: {amount:0.##}đ ({policyKey})."), ct);
        await NotifyAsync(reader.Id, "Khoản phí dịch vụ thư viện mới",
            $"{reason} là {amount:0.##}đ. Bạn có thể thanh toán trong mục Lịch sử mượn.",
            "fine", ct, entityId: loan.Id);
    }

    private static void MarkBorrowed(BookCopy copy)
    {
        copy.IsAvailable = false;
        copy.Location = null;
    }

    private static void MarkReturned(BookCopy copy, BookCondition condition, bool keepUnavailable)
    {
        copy.Condition = condition;
        copy.IsAvailable = !keepUnavailable;
        // A returned copy is not available to borrow until physically placed on a shelf.
        copy.Location = null;
    }

    private static void SetCopyAvailability(BookCopy copy, BookCondition condition, bool available)
    {
        var wasAvailable = copy.IsAvailable;
        copy.Condition = condition;
        copy.IsAvailable = available;
        if (copy.Book is null) return;
        if (!wasAvailable && available && copy.Location is not null)
            copy.Book.AvailableCopies += 1;
        if (wasAvailable && !available && copy.Location is not null && copy.Book.AvailableCopies > 0)
            copy.Book.AvailableCopies -= 1;
    }

    private static string ReturnMessage(
        string? title,
        int overdueDays,
        decimal? fine,
        bool incidentOpened,
        bool overdueFeeConfigured,
        bool overdueFineAlreadyExists,
        bool pastDue)
    {
        var book = string.IsNullOrWhiteSpace(title) ? "sách" : $"“{title}”";
        if (incidentOpened)
            return $"Đã lập hồ sơ sự cố cho {book}. Thủ thư sẽ xác minh trước khi tính bồi thường.";
        if (fine is > 0)
            return $"Đã trả {book} quá hạn {overdueDays} ngày. Phí quá hạn {fine:0}đ.";
        if (overdueDays > 0 && !overdueFeeConfigured)
            return $"Đã trả {book} quá hạn {overdueDays} ngày. Chưa lập phí vì Admin chưa cấu hình mức phạt quá hạn.";
        if (overdueDays > 0 && overdueFineAlreadyExists)
            return $"Đã trả {book} quá hạn {overdueDays} ngày. Phí quá hạn đã được ghi nhận trước đó, không lập trùng.";
        if (overdueDays > 0)
            return $"Đã trả {book} quá hạn {overdueDays} ngày. Chưa lập được phí, vui lòng kiểm tra danh sách phí phạt.";
        return pastDue ? $"Đã trả {book} sau giờ hạn trả. Không tính phí quá hạn trong cùng ngày." : $"Đã trả {book} đúng hạn.";
    }

    private static BookCondition ParseCondition(string? value)
        => Enum.TryParse<BookCondition>(value, true, out var parsed) ? parsed : BookCondition.Good;

    private static bool TryParseReturnCondition(
        string? value, out BookCondition condition, out BookIncidentSeverity severity)
    {
        severity = BookIncidentSeverity.Unknown;
        switch (value?.Trim().ToLowerInvariant())
        {
            case "light":
            case "hư hỏng nhẹ":
                condition = BookCondition.Damaged;
                severity = BookIncidentSeverity.Light;
                return true;
            case "severe":
            case "hư hỏng nặng":
                condition = BookCondition.Damaged;
                severity = BookIncidentSeverity.Severe;
                return true;
            case "lost":
            case "thất lạc":
                condition = BookCondition.Lost;
                severity = BookIncidentSeverity.Lost;
                return true;
            default:
                if (string.IsNullOrWhiteSpace(value))
                {
                    condition = BookCondition.Good;
                    return true;
                }
                return Enum.TryParse(value, true, out condition) && Enum.IsDefined(condition);
        }
    }

    private static string FormatDue(DateTime? value)
        => FormatPickup(value);

    private static string FormatPickup(DateTime? value)
        => value.HasValue
            ? new DateTimeOffset(DateTime.SpecifyKind(value.Value, DateTimeKind.Utc))
                .ToOffset(TimeSpan.FromHours(7)).ToString("dd/MM/yyyy HH:mm")
            : "—";

    private static string AppendNote(string? current, string extra)
        => string.IsNullOrWhiteSpace(current) ? extra : $"{current.Trim()} | {extra}";
}
