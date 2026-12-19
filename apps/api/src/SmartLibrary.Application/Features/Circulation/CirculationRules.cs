using System.Globalization;
using SmartLibrary.Application.Features.Circulation.DTOs;
using SmartLibrary.Domain.Entities;
using SmartLibrary.Domain.Enums;

namespace SmartLibrary.Application.Features.Circulation;

/// <summary>
/// Pure circulation rules. Policy numbers come from PolicyRules; fallbacks are not official FPT TP.HCM regulations.
/// </summary>
public static class CirculationRules
{
    public static string RejectionReason(string? notes)
    {
        const string marker = "Yêu cầu bị từ chối/hủy bởi thủ thư.";
        var index = notes?.LastIndexOf(marker, StringComparison.Ordinal) ?? -1;
        if (index >= 0)
        {
            var reason = notes![(index + marker.Length)..].Trim();
            return string.IsNullOrWhiteSpace(reason) ? "Thủ thư chưa ghi lý do." : reason;
        }
        if (notes?.Contains("Tự hủy vì độc giả không đến", StringComparison.Ordinal) == true)
            return "Đã hết thời gian nhận sách theo lịch hẹn.";
        return "Chưa có lý do được ghi nhận.";
    }

    public const string OverdueReasonPrefix = "Phạt quá hạn";
    public const string CompensationLostPrefix = "Bồi thường mất sách";
    public const string CompensationDamagePrefix = "Bồi thường hư hỏng";
    public const string LostNote = "Đã lập hồ sơ thất lạc, chờ thủ thư xác minh bản sao và phiếu mượn. Chưa tính bồi thường.";
    public const string DamagedNote = "Đã lập hồ sơ hư hỏng, chờ thủ thư đánh giá mức độ. Chưa tính bồi thường.";
    public const string ReservationPendingApproval = "pending_approval";
    public const string ReservationPending = "pending";
    public const string ReservationReady = "ready";
    public const string ReservationFulfilled = "fulfilled";
    public const string ReservationCancelled = "cancelled";
    public const string ReservationExpired = "expired";
    public const int MaxOpenReservationsPerReader = 3;
    public const int ReservationHoldHours = 48;
    public const int ReservationReminderBeforeHours = 12;
    public const int ReservationBlockDays = 7;

    public static DateTime LibraryDate(DateTime utc)
        => TimeZoneInfo.ConvertTimeFromUtc(NormalizeUtc(utc), LibraryTimeZone()).Date;

    /// <summary>
    /// UTC instant of 00:00 on the Vietnam calendar date that contains <paramref name="utc"/>.
    /// Used for calendar-day fee calculation and date filters; overdue status uses the exact deadline.
    /// </summary>
    public static DateTime StartOfLibraryDateUtc(DateTime utc)
    {
        var localMidnight = DateTime.SpecifyKind(LibraryDate(utc), DateTimeKind.Unspecified);
        return TimeZoneInfo.ConvertTimeToUtc(localMidnight, LibraryTimeZone());
    }

    public static DateTime StartOfLibraryDateUtc(DateOnly date)
    {
        var localMidnight = DateTime.SpecifyKind(date.ToDateTime(TimeOnly.MinValue), DateTimeKind.Unspecified);
        return TimeZoneInfo.ConvertTimeToUtc(localMidnight, LibraryTimeZone());
    }

    // The deadline controls status; fees still start on the next Vietnam calendar day.
    public static bool IsPastDue(DateTime? dueUtc, DateTime nowUtc)
        => dueUtc.HasValue && NormalizeUtc(nowUtc) > NormalizeUtc(dueUtc.Value);

    public static DateTime StartOfLibraryWeekUtc(DateTime utc)
    {
        var today = LibraryDate(utc);
        var monday = today.AddDays(-(((int)today.DayOfWeek + 6) % 7));
        return StartOfLibraryDateUtc(DateOnly.FromDateTime(monday));
    }

    public const string BorrowServiceFeeReason = "Phí mượn sách";
    public const string RenewalServiceFeeReason = "Phí gia hạn sách";
    public static bool IsServiceFeeReason(string? reason)
        => reason is BorrowServiceFeeReason or RenewalServiceFeeReason;

    public static bool IsMorningDue(DateTime dueUtc)
        => TimeZoneInfo.ConvertTimeFromUtc(NormalizeUtc(dueUtc), LibraryTimeZone()).TimeOfDay <= TimeSpan.FromHours(12);

    public static bool IsMorningDue(DateTime dueUtc, CirculationSettings settings)
        => TimeOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(NormalizeUtc(dueUtc), LibraryTimeZone())) <= settings.PickupMorningEndTime;

    public static int CalendarOverdueDays(DateTime? dueUtc, DateTime returnedUtc)
    {
        if (!dueUtc.HasValue) return 0;
        var days = (LibraryDate(returnedUtc) - LibraryDate(dueUtc.Value)).Days;
        return days > 0 ? days : 0;
    }

    public static bool OccupiesCopy(BorrowStatus status)
        => status is BorrowStatus.Pending or BorrowStatus.Approved or BorrowStatus.Borrowed or BorrowStatus.Overdue;

    public static bool IsUnexpiredReadyHold(string? status, DateTime? expiresAt, DateTime nowUtc)
        => status == ReservationReady && (expiresAt == null || expiresAt >= nowUtc);

    public static decimal OverdueFineAmount(int overdueDays, int feePerDay)
    {
        if (overdueDays <= 0 || feePerDay <= 0) return 0;
        return overdueDays * feePerDay;
    }

    public static bool IsVietnamese(string? language)
    {
        if (string.IsNullOrWhiteSpace(language)) return true;
        var value = language.Trim().ToLowerInvariant();
        return value is "vi" or "vn" or "vie" or "vietnamese" or "tiếng việt" or "tieng viet";
    }

    public static bool IsTextbook(IEnumerable<string>? categoryNames)
    {
        if (categoryNames is null) return false;
        return categoryNames.Any(name =>
            name.Contains("giáo trình", StringComparison.OrdinalIgnoreCase) ||
            name.Contains("giao trinh", StringComparison.OrdinalIgnoreCase) ||
            name.Contains("textbook", StringComparison.OrdinalIgnoreCase));
    }

    public static int BorrowDays(CirculationSettings settings, string? language)
    {
        if (settings.BorrowDays > 0)
            return settings.BorrowDays;
        var specific = IsVietnamese(language) ? settings.BorrowDaysVi : settings.BorrowDaysForeign;
        return specific > 0 ? specific : 0;
    }

    public static int RenewalDays(CirculationSettings settings, string? language)
    {
        if (settings.RenewalDays > 0)
            return settings.RenewalDays;
        var specific = IsVietnamese(language) ? settings.RenewalDaysVi : settings.RenewalDaysForeign;
        if (specific > 0)
            return specific;
        return BorrowDays(settings, language);
    }

    public static decimal ServiceFee(CirculationSettings settings, ReaderType? readerType, bool renewal)
    {
        if ((readerType ?? ReaderType.External) != ReaderType.External) return 0m;
        return renewal ? settings.ExternalRenewalFee : settings.ExternalBorrowFee;
    }

    public static string? MissingBorrowDays(int days)
        => days <= 0
            ? "Chưa cấu hình thời hạn mượn. Admin hãy vào Chính sách > Thời hạn mượn và đặt số ngày."
            : null;

    public static string? MissingRenewalDays(int days)
        => days <= 0
            ? "Chưa cấu hình số ngày gia hạn. Admin hãy vào Chính sách > Gia hạn."
            : null;

    public static decimal CompensationFactor(CirculationSettings settings, BookIncidentSeverity severity)
        => severity switch
        {
            BookIncidentSeverity.Light => settings.LightDamageCompensationFactor,
            BookIncidentSeverity.Severe => settings.SevereDamageCompensationFactor,
            BookIncidentSeverity.Lost => settings.LostBookCompensationFactor,
            _ => 0m
        };

    public static decimal CalculateCompensation(decimal? bookPrice, decimal factor)
        => decimal.Round(Math.Max(0, bookPrice ?? 0) * factor, 0, MidpointRounding.AwayFromZero);

    public static int? MaxBooksFor(CirculationSettings settings, ReaderType? readerType)
        => readerType == ReaderType.Lecturer
            ? settings.MaxBooksLecturer ?? settings.MaxBooks
            : settings.MaxBooksStudent ?? settings.MaxBooks;

    public static int PickupHours(CirculationSettings settings)
        => settings.PickupDeadlineHours > 0
            ? settings.PickupDeadlineHours
            : settings.HoldHours is > 0 ? settings.HoldHours.Value : 24;

    public static IReadOnlyList<PickupSessionDto> PickupSessions(CirculationSettings settings) =>
    [
        new("morning", "Buổi sáng", settings.PickupMorningStartTime.ToString("HH:mm", CultureInfo.InvariantCulture), settings.PickupMorningEndTime.ToString("HH:mm", CultureInfo.InvariantCulture)),
        new("afternoon", "Buổi chiều", settings.PickupAfternoonStartTime.ToString("HH:mm", CultureInfo.InvariantCulture), settings.PickupAfternoonEndTime.ToString("HH:mm", CultureInfo.InvariantCulture))
    ];

    public static IReadOnlyList<PickupSlotDto> PickupSlots(CirculationSettings settings, DateTimeOffset now)
    {
        var zone = LibraryTimeZone();
        var today = TimeZoneInfo.ConvertTime(now, zone).Date;
        var slots = new List<PickupSlotDto>();

        var maxDaysAhead = Math.Clamp(settings.PickupDaysAhead, 1, 365);
        for (var offset = 0; offset <= maxDaysAhead; offset++)
        {
            var date = today.AddDays(offset);
            if (date.DayOfWeek == DayOfWeek.Sunday) continue;

            foreach (var session in PickupSessions(settings))
            {
                var start = TimeOnly.ParseExact(session.StartTime, "HH:mm", CultureInfo.InvariantCulture);
                var end = TimeOnly.ParseExact(session.EndTime, "HH:mm", CultureInfo.InvariantCulture);
                var pickupLocal = DateTime.SpecifyKind(date.Add(start.ToTimeSpan()), DateTimeKind.Unspecified);
                var pickupAt = new DateTimeOffset(pickupLocal, zone.GetUtcOffset(pickupLocal));
                var sessionEndLocal = DateTime.SpecifyKind(date.Add(end.ToTimeSpan()), DateTimeKind.Unspecified);
                var sessionEnd = new DateTimeOffset(sessionEndLocal, zone.GetUtcOffset(sessionEndLocal));
                if (now < sessionEnd)
                {
                    slots.Add(new PickupSlotDto(pickupAt, 0, 0, session.Key));
                }
            }
        }

        var capacity = Math.Max(1, settings.PickupCapacityPerSlot);
        return slots.Select(slot => slot with { RemainingCapacity = capacity, Capacity = capacity }).ToList();
    }

    public static bool IsPickupSlot(CirculationSettings settings, DateTimeOffset pickupAt, DateTimeOffset now)
        => PickupSlots(settings, now).Any(slot => slot.PickupAt == pickupAt);

    public static bool IsMorning(DateTime timeUtc)
    {
        var local = TimeZoneInfo.ConvertTimeFromUtc(timeUtc, LibraryTimeZone());
        return local.Hour < 12;
    }

    public static bool IsMorning(DateTime timeUtc, CirculationSettings settings)
    {
        var local = TimeZoneInfo.ConvertTimeFromUtc(NormalizeUtc(timeUtc), LibraryTimeZone());
        var time = TimeOnly.FromDateTime(local);
        return time >= settings.PickupMorningStartTime && time < settings.PickupMorningEndTime;
    }

    public static DateTime CalculateDueDate(DateTime baseDateUtc, int borrowDays, bool isMorning, CirculationSettings settings)
    {
        var zone = LibraryTimeZone();
        var baseDateLocal = TimeZoneInfo.ConvertTimeFromUtc(baseDateUtc, zone);
        var dueDay = baseDateLocal.Date.AddDays(borrowDays);
        var dueLocal = dueDay.Add((isMorning ? settings.PickupMorningEndTime : settings.PickupAfternoonEndTime).ToTimeSpan());
        return TimeZoneInfo.ConvertTimeToUtc(dueLocal, zone);
    }

    public static DateTime GetPickupDeadlineUtc(DateTime pickupAtUtc, CirculationSettings settings)
    {
        var zone = LibraryTimeZone();
        var local = TimeZoneInfo.ConvertTimeFromUtc(pickupAtUtc, zone);
        var time = TimeOnly.FromDateTime(local);
        var end = time < settings.PickupAfternoonStartTime ? settings.PickupMorningEndTime : settings.PickupAfternoonEndTime;
        var endLocal = local.Date.Add(end.ToTimeSpan());
        return TimeZoneInfo.ConvertTimeToUtc(endLocal, zone);
    }

    public static bool IsOpenReservation(string? status)
        => status is ReservationPendingApproval or ReservationPending or ReservationReady;

    public static string? ValidateReservationBlock(DateTime? blockedUntilUtc, DateTime nowUtc)
    {
        if (!blockedUntilUtc.HasValue) return null;
        var until = NormalizeUtc(blockedUntilUtc.Value);
        if (until <= NormalizeUtc(nowUtc)) return null;
        var local = TimeZoneInfo.ConvertTimeFromUtc(until, LibraryTimeZone());
        return $"Quyền đặt trước đang bị tạm khóa đến {local:dd/MM/yyyy HH:mm} do không nhận sách đặt trước 2 lần. Bạn vẫn có thể mượn sách trực tiếp tại thư viện.";
    }

    public static bool InSelfRenewWindow(DateTime? dueUtc, DateTime nowUtc, CirculationSettings settings)
    {
        if (!dueUtc.HasValue) return false;
        var due = LibraryDate(dueUtc.Value);
        var today = LibraryDate(nowUtc);
        var start = due.AddDays(-Math.Max(0, settings.SelfRenewBeforeDays));
        var end = due.AddDays(Math.Max(0, settings.SelfRenewAfterDays));
        return today >= start && today <= end;
    }

    public static string? ValidateRenewal(
        CirculationSettings settings,
        int renewalCount,
        DateTime? dueUtc,
        DateTime nowUtc,
        bool byLibrarian,
        bool isOverdue,
        bool hasReservation,
        bool isTextbook,
        bool hasUnpaidFines = false)
    {
        if (settings.BlockRenewIfOverdue && isOverdue)
            return CalendarOverdueDays(dueUtc, nowUtc) > 0
                ? $"Sách đã quá hạn {CalendarOverdueDays(dueUtc, nowUtc)} ngày. Cần nhận trả để chốt phí quá hạn."
                : "Sách đã qua giờ hạn trả. Chưa tính phí quá hạn trong cùng ngày; cần nhận trả trước khi tiếp tục.";
        if (!byLibrarian && settings.RestrictIfUnpaid && hasUnpaidFines)
            return "Còn phí chưa thanh toán nên chưa được tự gia hạn.";
        if (settings.MaxRenewals is null)
            return "Chưa cấu hình chính sách gia hạn. Vào Quản trị > Chính sách để thiết lập số lần gia hạn.";
        if (renewalCount >= settings.MaxRenewals.Value)
            return $"Đã hết số lần gia hạn ({settings.MaxRenewals.Value}).";
        if (settings.BlockRenewIfReserved && hasReservation)
            return "Không gia hạn vì đang có độc giả khác đặt trước (theo chính sách).";
        if (isTextbook && settings.TextbookRequiresApproval && !byLibrarian)
            return "Giáo trình theo học kỳ cần thủ thư phê duyệt gia hạn.";
        if (!byLibrarian && !InSelfRenewWindow(dueUtc, nowUtc, settings))
            return settings.BlockRenewIfOverdue
                ? settings.SelfRenewBeforeDays <= 0
                    ? "Ngoài cửa sổ tự gia hạn. Chỉ tự gia hạn trong ngày hạn trả; quá hạn cần nhận trả để chốt phí."
                    : $"Ngoài cửa sổ tự gia hạn. Chỉ tự gia hạn từ {settings.SelfRenewBeforeDays} ngày trước hạn đến giờ hạn trả."
                : $"Ngoài cửa sổ tự gia hạn: từ {Math.Max(0, settings.SelfRenewBeforeDays)} ngày trước đến {Math.Max(0, settings.SelfRenewAfterDays)} ngày sau hạn trả (theo chính sách).";
        return null;
    }

    public static string? ValidateBorrower(AccountStatus status, bool isActive, DateTime? membershipExpiresAt, DateTime nowUtc)
    {
        if (!isActive || status == AccountStatus.Suspended)
            return "Tài khoản đang bị đình chỉ hoặc khóa. Không tự mở khi chỉ thanh toán phí.";
        if (status != AccountStatus.Active)
            return "Thẻ độc giả chưa được kích hoạt.";
        if (membershipExpiresAt.HasValue && membershipExpiresAt.Value.Date < LibraryDate(nowUtc))
            return "Thẻ thành viên đã hết hạn.";
        return null;
    }

    public static bool IsCompensationReason(string? reason)
        => !string.IsNullOrWhiteSpace(reason)
           && (reason.StartsWith(CompensationLostPrefix, StringComparison.OrdinalIgnoreCase)
               || reason.StartsWith(CompensationDamagePrefix, StringComparison.OrdinalIgnoreCase));

    public static bool IsOverdueReason(string? reason)
        => !string.IsNullOrWhiteSpace(reason)
           && reason.StartsWith(OverdueReasonPrefix, StringComparison.OrdinalIgnoreCase);

    public static bool TryParseSeverity(string? value, out BookIncidentSeverity severity)
    {
        severity = BookIncidentSeverity.Unknown;
        if (string.IsNullOrWhiteSpace(value))
            return false;
        return Enum.TryParse(value, true, out severity) && severity != BookIncidentSeverity.Unknown;
    }

    public static string? ValidateIncidentConfirmation(
        BookIncidentKind kind,
        BookIncidentStatus status,
        BookIncidentSeverity severity,
        decimal lightDamageCompensationFactor,
        decimal severeDamageCompensationFactor,
        decimal lostBookCompensationFactor,
        decimal? bookPrice)
    {
        if (status != BookIncidentStatus.PendingReview)
            return "Hồ sơ này không còn chờ xác nhận.";
        if (kind == BookIncidentKind.Lost && severity != BookIncidentSeverity.Lost)
            return "Hồ sơ thất lạc: xác nhận mất sách sau khi đối chiếu bản sao và phiếu mượn, hoặc từ chối nếu tìm thấy sách.";
        if (severity is BookIncidentSeverity.Light or BookIncidentSeverity.Severe or BookIncidentSeverity.Lost
            && !bookPrice.HasValue)
            return "Chưa có mệnh giá sách hợp lệ. Hãy cập nhật giá sách trước khi xác nhận bồi thường.";
        return severity switch
        {
            BookIncidentSeverity.Light when lightDamageCompensationFactor <= 0
                => "Chưa cấu hình hệ số bồi thường hư hỏng nhẹ trong Chính sách > Phí phạt.",
            BookIncidentSeverity.Severe when severeDamageCompensationFactor <= 0
                => "Chưa cấu hình hệ số bồi thường hư hỏng nặng trong Chính sách > Phí phạt.",
            BookIncidentSeverity.Lost when lostBookCompensationFactor <= 0
                => "Chưa cấu hình hệ số bồi thường mất sách trong Chính sách > Phí phạt.",
            BookIncidentSeverity.Unknown
                => "Chọn mức độ: hư hỏng nhẹ, hư hỏng nặng hoặc mất sách.",
            _ => null
        };
    }

    public static decimal CompensationAmount(BookIncidentSeverity severity, decimal? replacementValue, decimal? assessedFee)
        => decimal.Round(severity switch
        {
            BookIncidentSeverity.Light => assessedFee ?? 0,
            // Older severe-damage incidents saved their computed fee in ReplacementValue.
            BookIncidentSeverity.Severe => assessedFee ?? replacementValue ?? 0,
            _ => replacementValue ?? 0
        }, 0);

    public static string CompensationReason(BookIncidentSeverity severity)
        => severity == BookIncidentSeverity.Lost ? CompensationLostPrefix : CompensationDamagePrefix;

    public static BookCondition CopyConditionAfterConfirm(BookIncidentSeverity severity)
        => severity switch { BookIncidentSeverity.Lost => BookCondition.Lost, BookIncidentSeverity.Light => BookCondition.LightDamaged, _ => BookCondition.Damaged };

    public static bool CopyAvailableAfterConfirm(BookIncidentSeverity severity)
        => severity == BookIncidentSeverity.Light;

    private static DateTime NormalizeUtc(DateTime utc)
        => utc.Kind == DateTimeKind.Unspecified
            ? DateTime.SpecifyKind(utc, DateTimeKind.Utc)
            : utc.ToUniversalTime();

    private static TimeZoneInfo LibraryTimeZone()
    {
        try
        {
            return TimeZoneInfo.FindSystemTimeZoneById(
                OperatingSystem.IsWindows() ? "SE Asia Standard Time" : "Asia/Ho_Chi_Minh");
        }
        catch (TimeZoneNotFoundException)
        {
            return TimeZoneInfo.Utc;
        }
    }

    public static BookIncident CreatePendingIncident(
        Guid loanId, Guid copyId, Guid readerId, BookCondition condition, Guid reportedBy,
        BookIncidentSeverity severity = BookIncidentSeverity.Unknown)
    {
        var lost = condition == BookCondition.Lost;
        return new BookIncident
        {
            BorrowRecordId = loanId,
            BookCopyId = copyId,
            ReaderId = readerId,
            Kind = lost ? BookIncidentKind.Lost : BookIncidentKind.Damage,
            Severity = lost ? BookIncidentSeverity.Lost : severity,
            Status = BookIncidentStatus.PendingReview,
            Description = lost ? LostNote : DamagedNote,
            ReportedBy = reportedBy == Guid.Empty ? null : reportedBy
        };
    }
}
