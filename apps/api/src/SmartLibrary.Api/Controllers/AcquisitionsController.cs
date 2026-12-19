using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using SmartLibrary.Application.Common;
using SmartLibrary.Application.Features.Notifications;
using SmartLibrary.Application.Interfaces;
using SmartLibrary.Domain.Entities;
using SmartLibrary.Domain.Enums;
using SmartLibrary.Domain.Rules;
using SmartLibrary.Infrastructure.Persistence;

namespace SmartLibrary.Api.Controllers;

[ApiController]
[Route("api/v1/acquisitions")]
[Authorize(Roles = "Librarian,Admin")]
public sealed class AcquisitionsController : ControllerBase
{
    private readonly AppDbContext _db;
    private readonly IStorageService _storage;
    private readonly INotificationRealtimePublisher _notificationPublisher;
    private readonly List<InboxNotificationDto> _pendingRealtimeNotifications = [];

    public AcquisitionsController(AppDbContext db, IStorageService storage, INotificationRealtimePublisher notificationPublisher)
    {
        _db = db;
        _storage = storage;
        _notificationPublisher = notificationPublisher;
    }

    private Guid CurrentUserId =>
        Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier) ?? User.FindFirstValue("sub"), out var id)
            ? id
            : Guid.Empty;

    private async Task<string> GetActorNameAsync(Guid actorId, CancellationToken ct)
    {
        var name = await _db.UserProfiles.AsNoTracking()
            .Where(u => u.Id == actorId)
            .Select(u => u.FullName)
            .FirstOrDefaultAsync(ct);
        return string.IsNullOrWhiteSpace(name) ? (User.IsInRole("Admin") ? "Quản trị viên" : "Thủ thư") : name;
    }

    [HttpGet("/api/v1/acquisition-suppliers")]
    public async Task<IActionResult> ListSuppliers(CancellationToken ct = default)
    {
        var suppliers = await _db.AcquisitionSuppliers.AsNoTracking()
            .Where(x => !x.IsDeleted)
            .OrderBy(x => x.Name)
            .Select(x => new { x.Id, x.Name, x.Country, x.WebsiteUrl, x.Channel })
            .ToListAsync(ct);
        return Ok(ApiResponse<object>.Ok(suppliers));
    }

    [HttpPost("/api/v1/acquisition-suppliers")]
    public async Task<IActionResult> CreateSupplier([FromBody] SupplierDto dto, CancellationToken ct = default)
    {
        var name = dto.Name?.Trim() ?? string.Empty;
        if (name.Length == 0 || name.Length > 200) return BadRequest(ApiResponse<object>.Fail("Tên nhà cung cấp là bắt buộc và tối đa 200 ký tự."));
        var normalized = name.ToLower();
        if (await _db.AcquisitionSuppliers.AnyAsync(x => !x.IsDeleted && x.Name.ToLower() == normalized, ct))
            return Conflict(ApiResponse<object>.Fail("Nhà cung cấp này đã tồn tại."));
        var supplier = new AcquisitionSupplier
        {
            Name = name,
            Country = string.IsNullOrWhiteSpace(dto.Country) ? "Việt Nam" : dto.Country.Trim(),
            WebsiteUrl = NormalizeWebsite(dto.WebsiteUrl),
            Channel = ValidSupplierChannel(dto.Channel) ? dto.Channel! : "DirectSupplier"
        };
        _db.AcquisitionSuppliers.Add(supplier);
        await _db.SaveChangesAsync(ct);
        return Ok(ApiResponse<object>.Ok(new { supplier.Id, supplier.Name, supplier.Country, supplier.WebsiteUrl, supplier.Channel }));
    }

    [HttpPut("/api/v1/acquisition-suppliers/{id:guid}")]
    public async Task<IActionResult> UpdateSupplier(Guid id, [FromBody] SupplierDto dto, CancellationToken ct = default)
    {
        var supplier = await _db.AcquisitionSuppliers.FirstOrDefaultAsync(x => x.Id == id && !x.IsDeleted, ct);
        if (supplier is null) return NotFound(ApiResponse<object>.Fail("Không tìm thấy nhà cung cấp."));
        var name = dto.Name?.Trim() ?? string.Empty;
        if (name.Length == 0 || name.Length > 200) return BadRequest(ApiResponse<object>.Fail("Tên nhà cung cấp là bắt buộc và tối đa 200 ký tự."));
        var normalized = name.ToLower();
        if (await _db.AcquisitionSuppliers.AnyAsync(x => x.Id != id && !x.IsDeleted && x.Name.ToLower() == normalized, ct))
            return Conflict(ApiResponse<object>.Fail("Nhà cung cấp này đã tồn tại."));
        supplier.Name = name;
        supplier.Country = string.IsNullOrWhiteSpace(dto.Country) ? "Việt Nam" : dto.Country.Trim();
        supplier.WebsiteUrl = NormalizeWebsite(dto.WebsiteUrl);
        supplier.Channel = ValidSupplierChannel(dto.Channel) ? dto.Channel! : "DirectSupplier";
        supplier.UpdatedAt = DateTime.UtcNow;
        await _db.SaveChangesAsync(ct);
        return Ok(ApiResponse<object>.Ok(new { supplier.Id, supplier.Name, supplier.Country, supplier.WebsiteUrl, supplier.Channel }));
    }

    [HttpDelete("/api/v1/acquisition-suppliers/{id:guid}")]
    public async Task<IActionResult> DeleteSupplier(Guid id, CancellationToken ct = default)
    {
        var supplier = await _db.AcquisitionSuppliers.FirstOrDefaultAsync(x => x.Id == id && !x.IsDeleted, ct);
        if (supplier is null) return NotFound(ApiResponse<object>.Fail("Không tìm thấy nhà cung cấp."));
        supplier.IsDeleted = true;
        supplier.UpdatedAt = DateTime.UtcNow;
        await _db.SaveChangesAsync(ct);
        return Ok(ApiResponse<object>.Ok(new { supplier.Id }));
    }

    private static string NormalizeWebsite(string? value)
    {
        var website = value?.Trim() ?? string.Empty;
        if (website.Length == 0) return string.Empty;
        return website.StartsWith("http://", StringComparison.OrdinalIgnoreCase) || website.StartsWith("https://", StringComparison.OrdinalIgnoreCase)
            ? website : $"https://{website}";
    }

    private static bool ValidSupplierChannel(string? channel) => channel is "DirectSupplier" or "EcommerceWebsite" or "PublisherWebsite" or "Intermediary";

    private async Task NotifyRoleAsync(string roleName, string title, string message, Guid entityId, string href, CancellationToken ct)
    {
        var roleId = await _db.Database
            .SqlQuery<Guid>($"SELECT id AS \"Value\" FROM roles WHERE LOWER(name) = {roleName.ToLower()} LIMIT 1")
            .SingleOrDefaultAsync(ct);
        if (roleId == Guid.Empty) return;

        var userIds = await _db.UserProfiles.AsNoTracking()
            .Where(u => u.RoleId == roleId && u.IsActive && u.Status == AccountStatus.Active)
            .Select(u => u.Id)
            .ToListAsync(ct);

        var metadata = JsonSerializer.Serialize(new { href, entityId });
        foreach (var uid in userIds)
        {
            var notificationId = Guid.NewGuid();
            var now = DateTime.UtcNow;
            _db.Notifications.Add(new Notification
            {
                Id = notificationId,
                UserId = uid,
                Title = title,
                Message = message,
                Type = "acquisition",
                Metadata = metadata,
                CreatedAt = now
            });
            _pendingRealtimeNotifications.Add(new InboxNotificationDto { Id = notificationId, UserId = uid, Title = title, Message = message, Type = "acquisition", Href = href, CreatedAt = now });
        }
    }

    private void NotifyUser(Guid userId, string title, string message, Guid entityId, string href)
    {
        if (userId == Guid.Empty) return;
        var notificationId = Guid.NewGuid();
        var now = DateTime.UtcNow;
        _db.Notifications.Add(new Notification
        {
            Id = notificationId,
            UserId = userId,
            Title = title,
            Message = message,
            Type = "acquisition",
            Metadata = JsonSerializer.Serialize(new { href, entityId }),
            CreatedAt = now
        });
        _pendingRealtimeNotifications.Add(new InboxNotificationDto { Id = notificationId, UserId = userId, Title = title, Message = message, Type = "acquisition", Href = href, CreatedAt = now });
    }

    private async Task PublishPendingNotificationsAsync(CancellationToken ct)
    {
        foreach (var notification in _pendingRealtimeNotifications)
            await _notificationPublisher.PublishCreatedAsync(notification, ct);
        _pendingRealtimeNotifications.Clear();
    }

    [HttpGet]
    public async Task<IActionResult> List(
        [FromQuery] string? search = null,
        [FromQuery] string? status = null,
        [FromQuery] string? paymentStatus = null,
        [FromQuery] string? type = null,
        [FromQuery] string? source = null,
        [FromQuery] DateTime? from = null,
        [FromQuery] DateTime? to = null,
        CancellationToken ct = default)
    {
        var query = _db.AcquisitionRequests.AsNoTracking()
            .Include(x => x.Items)
            .AsQueryable();

        if (!string.IsNullOrWhiteSpace(status) && Enum.TryParse<AcquisitionStatus>(status, true, out var parsedStatus))
            query = query.Where(x => x.Status == parsedStatus);
        if (!string.IsNullOrWhiteSpace(paymentStatus) && Enum.TryParse<AcquisitionPaymentStatus>(paymentStatus, true, out var parsedPayStatus))
            query = query.Where(x => x.PaymentStatus == parsedPayStatus);
        if (!string.IsNullOrWhiteSpace(type) && Enum.TryParse<AcquisitionType>(type, true, out var parsedType))
            query = query.Where(x => x.Type == parsedType);
        if (!string.IsNullOrWhiteSpace(source) && Enum.TryParse<AcquisitionSource>(source, true, out var parsedSource))
            query = query.Where(x => x.Source == parsedSource);
        if (from.HasValue)
            query = query.Where(x => x.CreatedAt >= DateTime.SpecifyKind(from.Value.Date, DateTimeKind.Utc));
        if (to.HasValue)
            query = query.Where(x => x.CreatedAt < DateTime.SpecifyKind(to.Value.Date.AddDays(1), DateTimeKind.Utc));

        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim().ToLower();
            query = query.Where(x =>
                x.Code.ToLower().Contains(term) ||
                x.Title.ToLower().Contains(term) ||
                x.SupplierName.ToLower().Contains(term) ||
                (x.WebsiteName != null && x.WebsiteName.ToLower().Contains(term)) ||
                (x.DonorName != null && x.DonorName.ToLower().Contains(term)) ||
                (x.OrderCode != null && x.OrderCode.ToLower().Contains(term)));
        }

        var rows = await query.OrderByDescending(x => x.CreatedAt).ToListAsync(ct);
        var userIds = rows.SelectMany(x => new[] { x.CreatedById, x.ApprovedById ?? Guid.Empty })
            .Where(id => id != Guid.Empty)
            .Distinct()
            .ToList();
        var userNames = userIds.Count == 0
            ? new Dictionary<Guid, string>()
            : await _db.UserProfiles.AsNoTracking()
                .Where(u => userIds.Contains(u.Id))
                .ToDictionaryAsync(u => u.Id, u => u.FullName, ct);

        var items = rows.Select(x => new
        {
            x.Id,
            x.Code,
            x.Title,
            Type = x.Type.ToString(),
            Source = x.Source.ToString(),
            Channel = x.Channel.ToString(),
            x.SupplierName,
            x.SellerCountry,
            x.WebsiteName,
            x.OrderCode,
            x.DonorName,
            x.Currency,
            x.ExchangeRate,
            x.EstimatedTotalVnd,
            x.ApprovedTotalVnd,
            x.ActualPaidVnd,
            x.RefundRequiredVnd,
            x.RefundReceivedVnd,
            NetPaidVnd = Math.Max(0, x.ActualPaidVnd - x.RefundReceivedVnd),
            x.Priority,
            Status = x.Status.ToString(),
            x.CreatedById,
            PaymentStatus = x.PaymentStatus.ToString(),
            PaymentTerms = x.PaymentTerms.ToString(),
            x.ParentRequestId,
            x.ExpectedDeliveryDate,
            x.CreatedAt,
            x.ApprovedAt,
            CreatedByName = userNames.GetValueOrDefault(x.CreatedById, "Thủ thư"),
            ApprovedByName = x.ApprovedById.HasValue ? userNames.GetValueOrDefault(x.ApprovedById.Value, "Admin") : null,
            ItemCount = x.Items.Count,
            TotalProposedQuantity = x.Items.Sum(i => i.ProposedQuantity),
            TotalApprovedQuantity = x.Items.Sum(i => i.ApprovedQuantity),
            TotalReceivedQuantity = x.Items.Sum(i => i.ReceivedQuantity),
            TotalCancelledQuantity = x.Items.Sum(i => i.CancelledQuantity)
        }).ToList();

        var financiallyApprovedStatuses = new[]
        {
            AcquisitionStatus.Approved,
            AcquisitionStatus.InTransit,
            AcquisitionStatus.Receiving,
            AcquisitionStatus.WaitingSupplement,
            AcquisitionStatus.Completed,
            AcquisitionStatus.PartiallyCompleted
        };
        var financiallyApprovedRows = rows.Where(x =>
            x.Type == AcquisitionType.Purchase && financiallyApprovedStatuses.Contains(x.Status)).ToList();
        var monthStartUtc = new DateTime(DateTime.UtcNow.Year, DateTime.UtcNow.Month, 1, 0, 0, 0, DateTimeKind.Utc);
        var nextMonthStartUtc = monthStartUtc.AddMonths(1);
        var rowIds = rows.Select(x => x.Id).ToArray();
        var booksReceivedFromReceiptBatches = rowIds.Length == 0 ? 0
            : (await _db.AcquisitionReceiptItems.AsNoTracking()
                .Where(x => rowIds.Contains(x.AcquisitionRequestItem.AcquisitionRequestId)
                    && x.AcquisitionReceipt.ReceivedAt >= monthStartUtc
                    && x.AcquisitionReceipt.ReceivedAt < nextMonthStartUtc)
                .SumAsync(x => (int?)x.AcceptedQuantity, ct) ?? 0);
        var booksReceivedThisMonth = booksReceivedFromReceiptBatches > 0
            ? booksReceivedFromReceiptBatches
            : rows.Where(x => x.CreatedAt >= monthStartUtc && x.CreatedAt < nextMonthStartUtc)
                .Sum(x => x.Items.Sum(item => item.ReceivedQuantity));
        var approvedCostThisMonthVnd = rows
            .Where(x => x.Type == AcquisitionType.Purchase && x.ApprovedAt.HasValue && x.ApprovedAt.Value >= monthStartUtc && x.ApprovedAt.Value < nextMonthStartUtc)
            .Sum(x => x.ApprovedTotalVnd);
        if (approvedCostThisMonthVnd == 0)
            approvedCostThisMonthVnd = financiallyApprovedRows
                .Where(x => x.CreatedAt >= monthStartUtc && x.CreatedAt < nextMonthStartUtc)
                .Sum(x => x.ApprovedTotalVnd);

        var summary = new
        {
            totalCount = rows.Count,
            booksReceivedThisMonth,
            approvedCostThisMonthVnd,
            pendingApprovalCount = rows.Count(x => x.Status == AcquisitionStatus.PendingApproval),
            receivingCount = rows.Count(x => x.Status is AcquisitionStatus.Approved or AcquisitionStatus.InTransit or AcquisitionStatus.Receiving or AcquisitionStatus.WaitingSupplement),
            completedCount = rows.Count(x => x.Status is AcquisitionStatus.Completed or AcquisitionStatus.PartiallyCompleted),
            totalEstimatedVnd = financiallyApprovedRows.Sum(x => x.EstimatedTotalVnd),
            totalApprovedVnd = financiallyApprovedRows.Sum(x => x.ApprovedTotalVnd),
            totalActualPaidVnd = rows.Sum(x => x.ActualPaidVnd),
            totalRefundRequiredVnd = rows.Sum(x => x.RefundRequiredVnd),
            totalRefundReceivedVnd = rows.Sum(x => x.RefundReceivedVnd),
            netSpentVnd = rows.Sum(x => Math.Max(0, x.ActualPaidVnd - x.RefundReceivedVnd))
        };

        return Ok(ApiResponse<object>.Ok(new { summary, items }));
    }

    [HttpGet("{id:guid}")]
    public async Task<IActionResult> Detail(Guid id, CancellationToken ct = default)
    {
        var req = await _db.AcquisitionRequests.AsNoTracking()
            .Include(x => x.Items)
            .Include(x => x.Receipts).ThenInclude(r => r.Items)
            .Include(x => x.Payments)
            .Include(x => x.FundHandovers)
            .Include(x => x.Histories)
            .FirstOrDefaultAsync(x => x.Id == id, ct);
        if (req is null)
            return NotFound(ApiResponse<object>.Fail("Không tìm thấy phiếu nhập sách."));

        var categoryMap = await _db.Categories.AsNoTracking()
            .ToDictionaryAsync(c => c.Id, c => c.Name, ct);

        var actorIds = new HashSet<Guid> { req.CreatedById };
        if (req.ApprovedById.HasValue) actorIds.Add(req.ApprovedById.Value);
        foreach (var r in req.Receipts) actorIds.Add(r.ReceivedById);
        foreach (var p in req.Payments) actorIds.Add(p.RecordedById);
        foreach (var handover in req.FundHandovers)
        {
            actorIds.Add(handover.AdminId);
            actorIds.Add(handover.LibrarianId);
        }
        var actorIdList = actorIds.ToList();
        var userNames = await _db.UserProfiles.AsNoTracking()
            .Where(u => actorIdList.Contains(u.Id))
            .ToDictionaryAsync(u => u.Id, u => u.FullName, ct);

        return Ok(ApiResponse<object>.Ok(new
        {
            req.Id,
            req.Code,
            req.Title,
            Type = req.Type.ToString(),
            Source = req.Source.ToString(),
            Channel = req.Channel.ToString(),
            req.SupplierName,
            req.SellerCountry,
            req.WebsiteName,
            req.ProductUrl,
            req.OrderCode,
            req.DonorName,
            req.Currency,
            req.ExchangeRate,
            req.ShippingFee,
            req.TaxFee,
            req.EstimatedTotalVnd,
            req.ApprovedTotalVnd,
            req.ActualPaidVnd,
            TotalFundTransferredVnd = req.FundHandovers.Sum(h => h.AmountVnd),
            req.RefundRequiredVnd,
            req.RefundReceivedVnd,
            NetPaidVnd = Math.Max(0, req.ActualPaidVnd - req.RefundReceivedVnd),
            req.QuoteUrl,
            req.Reason,
            req.Priority,
            req.ExpectedDeliveryDate,
            Status = req.Status.ToString(),
            req.CreatedById,
            PaymentStatus = req.PaymentStatus.ToString(),
            PaymentTerms = req.PaymentTerms.ToString(),
            req.AdminNote,
            req.ParentRequestId,
            req.CreatedAt,
            req.UpdatedAt,
            req.ApprovedAt,
            CreatedByName = userNames.GetValueOrDefault(req.CreatedById, "Thủ thư"),
            ApprovedByName = req.ApprovedById.HasValue ? userNames.GetValueOrDefault(req.ApprovedById.Value, "Admin") : null,
            Items = req.Items.Select(i => new
            {
                i.Id,
                i.BookId,
                i.BookTitle,
                i.Author,
                i.Isbn,
                i.Publisher,
                i.PublishYear,
                i.Edition,
                i.CategoryId,
                CategoryName = i.CategoryId.HasValue ? categoryMap.GetValueOrDefault(i.CategoryId.Value, "") : "",
                i.Language,
                i.Description,
                i.CoverImageUrl,
                i.ProposedQuantity,
                i.ApprovedQuantity,
                i.ReceivedQuantity,
                i.CancelledQuantity,
                RemainingQuantity = Math.Max(0, i.ApprovedQuantity - i.ReceivedQuantity - i.CancelledQuantity),
                i.UnitPrice,
                i.UnitPriceVnd,
                i.CancelReason,
                i.Notes
            }).ToList(),
            Receipts = req.Receipts.OrderByDescending(r => r.BatchNumber).Select(r => new
            {
                r.Id,
                r.BatchNumber,
                r.ReceivedAt,
                ReceivedByName = userNames.GetValueOrDefault(r.ReceivedById, "Thủ thư"),
                r.DeliveryNoteCode,
                r.Notes,
                r.ProofUrl,
                Items = r.Items.Select(ri => new
                {
                    ri.Id,
                    ri.AcquisitionRequestItemId,
                    BookTitle = req.Items.FirstOrDefault(i => i.Id == ri.AcquisitionRequestItemId)?.BookTitle ?? "",
                    ri.DeliveredQuantity,
                    ri.AcceptedQuantity,
                    ri.DamagedQuantity,
                    ri.WrongItemQuantity,
                    ri.Notes
                }).ToList()
            }).ToList(),
            Payments = req.Payments.OrderByDescending(p => p.TransactionDate).Select(p => new
            {
                p.Id,
                PaymentType = p.PaymentType.ToString(),
                p.AmountVnd,
                p.OriginalAmount,
                p.Currency,
                p.PaymentMethod,
                p.ReferenceCode,
                p.ProofUrl,
                p.Notes,
                p.TransactionDate,
                RecordedByName = userNames.GetValueOrDefault(p.RecordedById, "Admin")
            }).ToList(),
            FundHandovers = req.FundHandovers.OrderByDescending(h => h.HandedOverAt).Select(h => new
            {
                h.Id,
                h.AmountVnd,
                h.PaymentMethod,
                h.ReferenceCode,
                h.ProofUrl,
                h.Notes,
                h.HandedOverAt,
                AdminName = userNames.GetValueOrDefault(h.AdminId, "Admin"),
                LibrarianName = userNames.GetValueOrDefault(h.LibrarianId, "Thủ thư")
            }).ToList(),
            Histories = req.Histories.OrderByDescending(h => h.CreatedAt).Select(h => new
            {
                h.Id,
                h.ActorName,
                h.Action,
                h.FromStatus,
                h.ToStatus,
                h.Note,
                h.CreatedAt
            }).ToList()
        }));
    }

    [HttpPost]
    [Authorize(Roles = "Librarian")]
    public async Task<IActionResult> Create([FromBody] SaveAcquisitionRequestDto dto, CancellationToken ct = default)
    {
        var validationError = ValidateSaveDto(dto);
        if (validationError is not null)
            return BadRequest(ApiResponse<object>.Fail(validationError));

        var actorId = CurrentUserId;
        var actorName = await GetActorNameAsync(actorId, ct);
        var now = DateTime.UtcNow;
        var prefix = dto.Type == AcquisitionType.Donation ? $"TB-{now:yyyyMM}" : $"NK-{now:yyyyMM}";
        var existingCount = await _db.AcquisitionRequests.IgnoreQueryFilters()
            .CountAsync(x => x.Code.StartsWith(prefix), ct);
        var code = $"{prefix}-{existingCount + 1:D3}";

        var rate = string.Equals(dto.Currency?.Trim(), "VND", StringComparison.OrdinalIgnoreCase) || string.IsNullOrWhiteSpace(dto.Currency)
            ? 1m
            : Math.Max(1m, dto.ExchangeRate);
        var currency = string.IsNullOrWhiteSpace(dto.Currency) ? "VND" : dto.Currency.Trim().ToUpperInvariant();

        var request = new AcquisitionRequest
        {
            Id = Guid.NewGuid(),
            Code = code,
            Title = dto.Title.Trim(),
            Type = dto.Type,
            Source = dto.Source,
            Channel = dto.Channel,
            SupplierName = dto.Type == AcquisitionType.Donation ? string.Empty : (dto.SupplierName?.Trim() ?? string.Empty),
            SellerCountry = dto.SellerCountry?.Trim(),
            WebsiteName = dto.WebsiteName?.Trim(),
            ProductUrl = dto.ProductUrl?.Trim(),
            OrderCode = dto.OrderCode?.Trim(),
            DonorName = dto.Type == AcquisitionType.Donation ? dto.DonorName?.Trim() : null,
            Currency = currency,
            ExchangeRate = rate,
            ShippingFee = Math.Max(0, dto.ShippingFee),
            TaxFee = Math.Max(0, dto.TaxFee),
            QuoteUrl = dto.QuoteUrl?.Trim(),
            Reason = dto.Reason?.Trim(),
            Priority = string.IsNullOrWhiteSpace(dto.Priority) ? "Normal" : dto.Priority.Trim(),
            ExpectedDeliveryDate = dto.ExpectedDeliveryDate.HasValue
                ? DateTime.SpecifyKind(dto.ExpectedDeliveryDate.Value, DateTimeKind.Utc)
                : null,
            CreatedById = actorId,
            ParentRequestId = dto.ParentRequestId,
            CreatedAt = now,
            UpdatedAt = now
        };

        foreach (var itemDto in dto.Items)
        {
            var unitVnd = dto.Type == AcquisitionType.Donation ? 0m : Math.Round(Math.Max(0, itemDto.UnitPrice) * rate, 0);
            request.Items.Add(new AcquisitionRequestItem
            {
                Id = Guid.NewGuid(),
                AcquisitionRequestId = request.Id,
                BookId = itemDto.BookId,
                BookTitle = itemDto.BookTitle.Trim(),
                Author = itemDto.Author?.Trim(),
                Isbn = itemDto.Isbn?.Trim(),
                Publisher = itemDto.Publisher?.Trim(),
                PublishYear = itemDto.PublishYear,
                Edition = itemDto.Edition?.Trim(),
                CategoryId = itemDto.CategoryId,
                Language = string.IsNullOrWhiteSpace(itemDto.Language) ? "vi" : itemDto.Language.Trim(),
                Description = itemDto.Description?.Trim(),
                CoverImageUrl = itemDto.CoverImageUrl?.Trim(),
                ProposedQuantity = itemDto.ProposedQuantity,
                ApprovedQuantity = dto.Type == AcquisitionType.Donation ? itemDto.ProposedQuantity : 0,
                ReceivedQuantity = 0,
                CancelledQuantity = 0,
                UnitPrice = dto.Type == AcquisitionType.Donation ? 0m : Math.Max(0, itemDto.UnitPrice),
                UnitPriceVnd = unitVnd,
                Notes = itemDto.Notes?.Trim()
            });
        }

        if (dto.Type == AcquisitionType.Donation)
        {
            request.EstimatedTotalVnd = 0;
            request.ApprovedTotalVnd = 0;
            request.Status = AcquisitionStatus.Completed;
            request.PaymentStatus = AcquisitionPaymentStatus.Paid;
            request.ApprovedById = actorId;
            request.ApprovedAt = now;

            await using var tx = await _db.Database.BeginTransactionAsync(ct);
            _db.AcquisitionRequests.Add(request);

            var receipt = new AcquisitionReceipt
            {
                Id = Guid.NewGuid(),
                AcquisitionRequestId = request.Id,
                BatchNumber = 1,
                ReceivedById = actorId,
                ReceivedAt = now,
                Notes = $"Tiếp nhận trực tiếp sách tặng/biếu từ {request.DonorName}.",
                ProofUrl = request.QuoteUrl
            };
            _db.AcquisitionReceipts.Add(receipt);

            foreach (var item in request.Items)
            {
                item.ReceivedQuantity = item.ProposedQuantity;
                receipt.Items.Add(new AcquisitionReceiptItem
                {
                    Id = Guid.NewGuid(),
                    AcquisitionReceiptId = receipt.Id,
                    AcquisitionRequestItemId = item.Id,
                    DeliveredQuantity = item.ProposedQuantity,
                    AcceptedQuantity = item.ProposedQuantity,
                    Notes = item.Notes
                });
                await IntakeAcceptedCopiesToWarehouseAsync(item, item.ProposedQuantity, ct);
            }

            request.Histories.Add(new AcquisitionHistory
            {
                Id = Guid.NewGuid(),
                AcquisitionRequestId = request.Id,
                ActorId = actorId,
                ActorName = actorName,
                Action = "Nhập sách Tặng/Biếu vào kho",
                FromStatus = null,
                ToStatus = AcquisitionStatus.Completed.ToString(),
                Note = $"Nguồn tặng: {request.DonorName}. Lý do: {request.Reason}",
                CreatedAt = now
            });

            await _db.SaveChangesAsync(ct);
        await PublishPendingNotificationsAsync(ct);
            await tx.CommitAsync(ct);
            return Ok(ApiResponse<object>.Ok(new { request.Id, request.Code, Status = request.Status.ToString() }));
        }

        request.EstimatedTotalVnd = CalculateTotalVnd(request.Items.Sum(i => i.ProposedQuantity * i.UnitPriceVnd), request.ShippingFee, request.TaxFee, rate);
        request.Status = dto.SubmitNow ? AcquisitionStatus.PendingApproval : AcquisitionStatus.Draft;
        request.PaymentStatus = AcquisitionPaymentStatus.Unpaid;
        request.Histories.Add(new AcquisitionHistory
        {
            Id = Guid.NewGuid(),
            AcquisitionRequestId = request.Id,
            ActorId = actorId,
            ActorName = actorName,
            Action = dto.SubmitNow ? "Tạo và gửi duyệt phiếu nhập sách" : "Tạo bản nháp phiếu nhập sách",
            FromStatus = null,
            ToStatus = request.Status.ToString(),
            Note = request.Reason,
            CreatedAt = now
        });

        _db.AcquisitionRequests.Add(request);
        if (dto.SubmitNow)
        {
            await NotifyRoleAsync(
                "Admin",
                "Có yêu cầu nhập sách mới chờ duyệt",
                $"{actorName} vừa gửi phiếu {request.Code} ({request.Title}) với dự kiến {request.EstimatedTotalVnd:N0} đ.",
                request.Id,
                $"/admin/acquisitions?id={request.Id}",
                ct);
        }

        await _db.SaveChangesAsync(ct);
        await PublishPendingNotificationsAsync(ct);
        return Ok(ApiResponse<object>.Ok(new { request.Id, request.Code, Status = request.Status.ToString() }));
    }

    [HttpPut("{id:guid}")]
    [Authorize(Roles = "Librarian")]
    public async Task<IActionResult> Update(Guid id, [FromBody] SaveAcquisitionRequestDto dto, CancellationToken ct = default)
    {
        var req = await _db.AcquisitionRequests
            .Include(x => x.Items)
            .FirstOrDefaultAsync(x => x.Id == id, ct);
        if (req is null)
            return NotFound(ApiResponse<object>.Fail("Không tìm thấy phiếu nhập sách."));

        if (req.CreatedById != CurrentUserId)
            return Forbid();

        // Librarians may correct their own request while it is awaiting review.
        // Once approved, the request content is locked.
        if (req.Status is not (AcquisitionStatus.Draft or AcquisitionStatus.NeedsRevision or AcquisitionStatus.PendingApproval))
            return Conflict(ApiResponse<object>.Fail("Chỉ có thể chỉnh sửa phiếu nháp, cần chỉnh sửa hoặc đang chờ duyệt. Phiếu đã được Admin duyệt nên không thể thay đổi."));

        var validationError = ValidateSaveDto(dto);
        if (validationError is not null)
            return BadRequest(ApiResponse<object>.Fail(validationError));

        var actorId = CurrentUserId;
        var actorName = await GetActorNameAsync(actorId, ct);
        var now = DateTime.UtcNow;
        var rate = string.Equals(dto.Currency?.Trim(), "VND", StringComparison.OrdinalIgnoreCase) || string.IsNullOrWhiteSpace(dto.Currency)
            ? 1m
            : Math.Max(1m, dto.ExchangeRate);
        var currency = string.IsNullOrWhiteSpace(dto.Currency) ? "VND" : dto.Currency.Trim().ToUpperInvariant();

        var prevStatus = req.Status;
        req.Title = dto.Title.Trim();
        req.Source = dto.Source;
        req.Channel = dto.Channel;
        req.SupplierName = dto.SupplierName?.Trim() ?? string.Empty;
        req.SellerCountry = dto.SellerCountry?.Trim();
        req.WebsiteName = dto.WebsiteName?.Trim();
        req.ProductUrl = dto.ProductUrl?.Trim();
        req.OrderCode = dto.OrderCode?.Trim();
        req.Currency = currency;
        req.ExchangeRate = rate;
        req.ShippingFee = Math.Max(0, dto.ShippingFee);
        req.TaxFee = Math.Max(0, dto.TaxFee);
        req.QuoteUrl = dto.QuoteUrl?.Trim();
        req.Reason = dto.Reason?.Trim();
        req.Priority = string.IsNullOrWhiteSpace(dto.Priority) ? "Normal" : dto.Priority.Trim();
        req.ExpectedDeliveryDate = dto.ExpectedDeliveryDate.HasValue
            ? DateTime.SpecifyKind(dto.ExpectedDeliveryDate.Value, DateTimeKind.Utc)
            : null;
        req.UpdatedAt = now;

        _db.AcquisitionRequestItems.RemoveRange(req.Items);
        req.Items.Clear();
        var newItems = new List<AcquisitionRequestItem>();
        foreach (var itemDto in dto.Items)
        {
            var unitVnd = Math.Round(Math.Max(0, itemDto.UnitPrice) * rate, 0);
            var newItem = new AcquisitionRequestItem
            {
                Id = Guid.NewGuid(),
                AcquisitionRequestId = req.Id,
                BookId = itemDto.BookId,
                BookTitle = itemDto.BookTitle.Trim(),
                Author = itemDto.Author?.Trim(),
                Isbn = itemDto.Isbn?.Trim(),
                Publisher = itemDto.Publisher?.Trim(),
                PublishYear = itemDto.PublishYear,
                Edition = itemDto.Edition?.Trim(),
                CategoryId = itemDto.CategoryId,
                Language = string.IsNullOrWhiteSpace(itemDto.Language) ? "vi" : itemDto.Language.Trim(),
                Description = itemDto.Description?.Trim(),
                CoverImageUrl = itemDto.CoverImageUrl?.Trim(),
                ProposedQuantity = itemDto.ProposedQuantity,
                ApprovedQuantity = 0,
                ReceivedQuantity = 0,
                CancelledQuantity = 0,
                UnitPrice = Math.Max(0, itemDto.UnitPrice),
                UnitPriceVnd = unitVnd,
                Notes = itemDto.Notes?.Trim()
            };
            newItems.Add(newItem);
            _db.AcquisitionRequestItems.Add(newItem);
        }

        req.EstimatedTotalVnd = CalculateTotalVnd(newItems.Sum(i => i.ProposedQuantity * i.UnitPriceVnd), req.ShippingFee, req.TaxFee, rate);
        if (dto.SubmitNow || prevStatus == AcquisitionStatus.PendingApproval)
            req.Status = AcquisitionStatus.PendingApproval;

        _db.AcquisitionHistories.Add(new AcquisitionHistory
        {
            Id = Guid.NewGuid(),
            AcquisitionRequestId = req.Id,
            ActorId = actorId,
            ActorName = actorName,
            Action = dto.SubmitNow ? "Cập nhật và gửi duyệt lại" : "Cập nhật bản nháp",
            FromStatus = prevStatus.ToString(),
            ToStatus = req.Status.ToString(),
            Note = req.Reason,
            CreatedAt = now
        });

        if (dto.SubmitNow)
        {
            await NotifyRoleAsync(
                "Admin",
                "Phiếu nhập sách đã được gửi duyệt lại",
                $"{actorName} vừa cập nhật và gửi lại phiếu {req.Code} ({req.Title}).",
                req.Id,
                $"/admin/acquisitions?id={req.Id}",
                ct);
        }

        await _db.SaveChangesAsync(ct);
        await PublishPendingNotificationsAsync(ct);
        return Ok(ApiResponse<object>.Ok(new { req.Id, req.Code, Status = req.Status.ToString() }));
    }

    [HttpPost("{id:guid}/submit")]
    [Authorize(Roles = "Librarian")]
    public async Task<IActionResult> Submit(Guid id, CancellationToken ct = default)
    {
        var req = await _db.AcquisitionRequests.Include(x => x.Items).FirstOrDefaultAsync(x => x.Id == id, ct);
        if (req is null) return NotFound(ApiResponse<object>.Fail("Không tìm thấy phiếu nhập sách."));
        if (req.Status is not (AcquisitionStatus.Draft or AcquisitionStatus.NeedsRevision))
            return Conflict(ApiResponse<object>.Fail("Chỉ phiếu ở trạng thái Bản nháp hoặc Cần chỉnh sửa mới có thể gửi duyệt."));
        if (req.Items.Count == 0)
            return BadRequest(ApiResponse<object>.Fail("Phiếu phải có ít nhất 1 đầu sách."));
        if (string.IsNullOrWhiteSpace(req.SupplierName) && string.IsNullOrWhiteSpace(req.WebsiteName))
            return BadRequest(ApiResponse<object>.Fail("Vui lòng chọn nhà cung cấp hoặc website mua hàng trước khi gửi duyệt."));

        var actorId = CurrentUserId;
        var actorName = await GetActorNameAsync(actorId, ct);
        var prev = req.Status;
        req.Status = AcquisitionStatus.PendingApproval;
        req.UpdatedAt = DateTime.UtcNow;
        _db.AcquisitionHistories.Add(new AcquisitionHistory
        {
            Id = Guid.NewGuid(),
            AcquisitionRequestId = req.Id,
            ActorId = actorId,
            ActorName = actorName,
            Action = "Gửi duyệt phiếu nhập sách",
            FromStatus = prev.ToString(),
            ToStatus = req.Status.ToString(),
            CreatedAt = DateTime.UtcNow
        });

        await NotifyRoleAsync(
            "Admin",
            "Yêu cầu nhập sách chờ duyệt",
            $"{actorName} gửi duyệt phiếu {req.Code} ({req.Title}) — dự kiến {req.EstimatedTotalVnd:N0} đ.",
            req.Id,
            $"/admin/acquisitions?id={req.Id}",
            ct);

        await _db.SaveChangesAsync(ct);
        await PublishPendingNotificationsAsync(ct);
        return Ok(ApiResponse<object>.Ok(new { req.Id, Status = req.Status.ToString() }));
    }

    [HttpPost("{id:guid}/review")]
    [Authorize(Roles = "Admin")]
    public async Task<IActionResult> Review(Guid id, [FromBody] ReviewAcquisitionDto dto, CancellationToken ct = default)
    {
        var req = await _db.AcquisitionRequests.Include(x => x.Items).FirstOrDefaultAsync(x => x.Id == id, ct);
        if (req is null) return NotFound(ApiResponse<object>.Fail("Không tìm thấy phiếu nhập sách."));
        if (req.Status != AcquisitionStatus.PendingApproval)
            return Conflict(ApiResponse<object>.Fail("Phiếu không ở trạng thái Chờ duyệt."));

        var decision = dto.Decision?.Trim();
        var actorId = CurrentUserId;
        var actorName = await GetActorNameAsync(actorId, ct);
        var now = DateTime.UtcNow;
        var prevStatus = req.Status;

        if (string.Equals(decision, "Approve", StringComparison.OrdinalIgnoreCase))
        {
            if (!Enum.TryParse<AcquisitionPaymentTerms>(dto.PaymentTerms, true, out var paymentTerms))
                return BadRequest(ApiResponse<object>.Fail("Vui lòng chọn phương thức thanh toán."));
            var overrides = dto.ItemApprovals?.ToDictionary(x => x.ItemId, x => x.ApprovedQuantity) ?? new Dictionary<Guid, int>();
            var totalApprovedQty = 0;
            foreach (var item in req.Items)
            {
                var approvedQty = overrides.TryGetValue(item.Id, out var q) ? q : item.ProposedQuantity;
                if (approvedQty < 0 || approvedQty > item.ProposedQuantity)
                    return BadRequest(ApiResponse<object>.Fail($"Số lượng duyệt cho '{item.BookTitle}' phải từ 0 đến {item.ProposedQuantity}."));
                item.ApprovedQuantity = approvedQty;
                totalApprovedQty += approvedQty;
            }
            if (totalApprovedQty <= 0)
                return BadRequest(ApiResponse<object>.Fail("Cần duyệt ít nhất 1 cuốn sách hoặc chọn Từ chối phiếu."));

            req.ApprovedTotalVnd = CalculateTotalVnd(
                req.Items.Sum(i => i.ApprovedQuantity * i.UnitPriceVnd),
                req.ShippingFee,
                req.TaxFee,
                req.ExchangeRate);
            req.Status = AcquisitionStatus.Approved;
            req.PaymentTerms = paymentTerms;
            req.ApprovedById = actorId;
            req.ApprovedAt = now;
            req.AdminNote = dto.Note?.Trim();
            req.UpdatedAt = now;

            _db.AcquisitionHistories.Add(new AcquisitionHistory
            {
                Id = Guid.NewGuid(),
                AcquisitionRequestId = req.Id,
                ActorId = actorId,
                ActorName = actorName,
                Action = "Phê duyệt phiếu nhập sách",
                FromStatus = prevStatus.ToString(),
                ToStatus = req.Status.ToString(),
                Note = string.IsNullOrWhiteSpace(req.AdminNote)
                    ? $"Duyệt {totalApprovedQty} cuốn · Tổng duyệt {req.ApprovedTotalVnd:N0} đ."
                    : req.AdminNote,
                CreatedAt = now
            });

            NotifyUser(
                req.CreatedById,
                "Phiếu nhập sách đã được phê duyệt",
                $"Admin đã duyệt phiếu {req.Code} ({totalApprovedQty} cuốn, {req.ApprovedTotalVnd:N0} đ). Bạn có thể tiến hành đặt hàng và tiếp nhận sách.",
                req.Id,
                $"/librarian/books/acquisitions?id={req.Id}");
        }
        else if (string.Equals(decision, "RequestRevision", StringComparison.OrdinalIgnoreCase))
        {
            if (string.IsNullOrWhiteSpace(dto.Note))
                return BadRequest(ApiResponse<object>.Fail("Vui lòng nhập nội dung yêu cầu chỉnh sửa."));
            req.Status = AcquisitionStatus.NeedsRevision;
            req.AdminNote = dto.Note.Trim();
            req.UpdatedAt = now;
            _db.AcquisitionHistories.Add(new AcquisitionHistory
            {
                Id = Guid.NewGuid(),
                AcquisitionRequestId = req.Id,
                ActorId = actorId,
                ActorName = actorName,
                Action = "Yêu cầu chỉnh sửa",
                FromStatus = prevStatus.ToString(),
                ToStatus = req.Status.ToString(),
                Note = req.AdminNote,
                CreatedAt = now
            });
            NotifyUser(
                req.CreatedById,
                "Phiếu nhập sách cần chỉnh sửa",
                $"Admin yêu cầu chỉnh sửa phiếu {req.Code}: {req.AdminNote}",
                req.Id,
                $"/librarian/books/acquisitions?id={req.Id}");
        }
        else if (string.Equals(decision, "Reject", StringComparison.OrdinalIgnoreCase))
        {
            if (string.IsNullOrWhiteSpace(dto.Note))
                return BadRequest(ApiResponse<object>.Fail("Vui lòng ghi rõ lý do từ chối."));
            req.Status = AcquisitionStatus.Rejected;
            req.AdminNote = dto.Note.Trim();
            req.UpdatedAt = now;
            _db.AcquisitionHistories.Add(new AcquisitionHistory
            {
                Id = Guid.NewGuid(),
                AcquisitionRequestId = req.Id,
                ActorId = actorId,
                ActorName = actorName,
                Action = "Từ chối phiếu nhập sách",
                FromStatus = prevStatus.ToString(),
                ToStatus = req.Status.ToString(),
                Note = req.AdminNote,
                CreatedAt = now
            });
            NotifyUser(
                req.CreatedById,
                "Phiếu nhập sách bị từ chối",
                $"Phiếu {req.Code} bị từ chối: {req.AdminNote}",
                req.Id,
                $"/librarian/books/acquisitions?id={req.Id}");
        }
        else
        {
            return BadRequest(ApiResponse<object>.Fail("Quyết định duyệt không hợp lệ (Approve, RequestRevision, Reject)."));
        }

        await _db.SaveChangesAsync(ct);
        await PublishPendingNotificationsAsync(ct);
        return Ok(ApiResponse<object>.Ok(new { req.Id, Status = req.Status.ToString(), req.ApprovedTotalVnd }));
    }

    [HttpPost("{id:guid}/request-payment-meeting")]
    [Authorize(Roles = "Admin")]
    public async Task<IActionResult> RequestPaymentMeeting(Guid id, CancellationToken ct = default)
    {
        var req = await _db.AcquisitionRequests.FirstOrDefaultAsync(x => x.Id == id, ct);
        if (req is null) return NotFound(ApiResponse<object>.Fail("Không tìm thấy phiếu nhập sách."));
        if (req.Type != AcquisitionType.Purchase || req.PaymentTerms != AcquisitionPaymentTerms.Prepay || req.Status is not (AcquisitionStatus.Approved or AcquisitionStatus.InTransit or AcquisitionStatus.Receiving or AcquisitionStatus.WaitingSupplement))
            return Conflict(ApiResponse<object>.Fail("Chỉ có thể mời thủ thư nhận tiền cho phiếu mua sách đã duyệt theo phương thức thanh toán trước."));

        var totalHandedOver = await _db.AcquisitionFundHandovers
            .Where(x => x.AcquisitionRequestId == req.Id)
            .SumAsync(x => (decimal?)x.AmountVnd, ct) ?? 0m;
        var remainingAmount = Math.Max(0m, req.ApprovedTotalVnd - totalHandedOver - req.ActualPaidVnd);
        if (remainingAmount <= 0)
            return Conflict(ApiResponse<object>.Fail("Phiếu này đã được thanh toán đủ."));

        var roleId = await _db.Database
            .SqlQuery<Guid>($"SELECT id AS \"Value\" FROM roles WHERE LOWER(name) = {"librarian"} LIMIT 1")
            .SingleOrDefaultAsync(ct);
        if (roleId == Guid.Empty) return Conflict(ApiResponse<object>.Fail("Không tìm thấy vai trò thủ thư."));

        var recipientId = await _db.UserProfiles.AsNoTracking()
            .Where(user => user.Id == req.CreatedById && user.RoleId == roleId && user.IsActive && user.Status == AccountStatus.Active)
            .Select(user => (Guid?)user.Id)
            .FirstOrDefaultAsync(ct);
        if (!recipientId.HasValue) return Conflict(ApiResponse<object>.Fail("Thủ thư tạo phiếu không còn hoạt động để nhận thông báo."));
        var recipientIds = new[] { recipientId.Value };

        var now = DateTime.UtcNow;
        var href = $"/librarian/books/acquisitions?id={id}";
        var title = "Mời đến văn phòng nhận tiền nhập sách";
        var message = $"Vui lòng đến văn phòng Admin nhận {remainingAmount:N0} VND để thanh toán phiếu {req.Code} · {req.Title}.";
        var notifications = recipientIds.Select(userId => new Notification
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            Title = title,
            Message = message,
            Type = "acquisition-payment-meeting",
            Metadata = JsonSerializer.Serialize(new { href, entityId = id }),
            CreatedAt = now
        }).ToList();
        _db.Notifications.AddRange(notifications);
        _db.AcquisitionHistories.Add(new AcquisitionHistory
        {
            Id = Guid.NewGuid(),
            AcquisitionRequestId = id,
            ActorId = CurrentUserId,
            ActorName = await GetActorNameAsync(CurrentUserId, ct),
            Action = "Mời thủ thư đến văn phòng nhận tiền",
            FromStatus = req.Status.ToString(),
            ToStatus = req.Status.ToString(),
            Note = $"Đã gửi thông báo nhận {remainingAmount:N0} VND đến {recipientIds.Length} thủ thư.",
            CreatedAt = now
        });
        await _db.SaveChangesAsync(ct);

        foreach (var notification in notifications)
        {
            await _notificationPublisher.PublishCreatedAsync(new InboxNotificationDto
            {
                Id = notification.Id,
                UserId = notification.UserId,
                Title = notification.Title,
                Message = notification.Message,
                Type = notification.Type,
                IsRead = false,
                Href = href,
                CreatedAt = notification.CreatedAt
            }, ct);
        }

        return Ok(ApiResponse<object>.Ok(new { recipientCount = notifications.Count, amountVnd = remainingAmount }));
    }

    [HttpPost("{id:guid}/payments")]
    [Authorize(Roles = "Admin,Librarian")]
    public async Task<IActionResult> RecordPayment(Guid id, [FromBody] RecordAcquisitionPaymentDto dto, CancellationToken ct = default)
    {
        var req = await _db.AcquisitionRequests.Include(x => x.Items).Include(x => x.Payments).FirstOrDefaultAsync(x => x.Id == id, ct);
        if (req is null) return NotFound(ApiResponse<object>.Fail("Không tìm thấy phiếu nhập sách."));
        var isLibrarian = User.IsInRole("Librarian");
        if (isLibrarian && (req.CreatedById != CurrentUserId
            || dto.PaymentType != AcquisitionPaymentType.Payment))
            return Forbid();
        if (!isLibrarian && dto.PaymentType == AcquisitionPaymentType.Payment)
            return Forbid();
        if (req.Type == AcquisitionType.Donation)
            return BadRequest(ApiResponse<object>.Fail("Phiếu sách tặng/biếu không phát sinh thanh toán."));
        if (req.Status is AcquisitionStatus.Draft or AcquisitionStatus.PendingApproval or AcquisitionStatus.NeedsRevision or AcquisitionStatus.Rejected)
            return Conflict(ApiResponse<object>.Fail("Chỉ ghi nhận thanh toán/hoàn tiền cho phiếu đã được phê duyệt."));
        if (dto.PaymentType == AcquisitionPaymentType.Payment && req.PaymentTerms == AcquisitionPaymentTerms.PayAfterInspection && req.Status is not (AcquisitionStatus.Receiving or AcquisitionStatus.Completed))
            return Conflict(ApiResponse<object>.Fail("Chỉ thanh toán sau khi thủ thư đã nhận và kiểm tra đủ hàng."));
        if (dto.AmountVnd <= 0)
            return BadRequest(ApiResponse<object>.Fail("Số tiền phải lớn hơn 0."));
        if (dto.PaymentType == AcquisitionPaymentType.Payment && string.IsNullOrWhiteSpace(dto.ProofUrl))
            return BadRequest(ApiResponse<object>.Fail("Cần đính kèm ảnh biên lai/chuyển khoản thanh toán cho nhà cung cấp."));
        if (isLibrarian && req.PaymentTerms == AcquisitionPaymentTerms.Prepay)
        {
            var handedOver = await _db.AcquisitionFundHandovers
                .Where(x => x.AcquisitionRequestId == req.Id)
                .SumAsync(x => (decimal?)x.AmountVnd, ct) ?? 0m;
            var availableFunds = Math.Max(0m, handedOver - req.ActualPaidVnd);
            if (dto.AmountVnd > availableFunds)
                return BadRequest(ApiResponse<object>.Fail($"Số tiền thanh toán vượt quá khoản Admin đã bàn giao còn lại {availableFunds:N0} VND."));
        }
        if (dto.PaymentType == AcquisitionPaymentType.Payment && dto.AmountVnd > Math.Max(0m, req.ApprovedTotalVnd - req.ActualPaidVnd))
            return BadRequest(ApiResponse<object>.Fail($"Số tiền thanh toán vượt quá khoản còn phải trả {Math.Max(0m, req.ApprovedTotalVnd - req.ActualPaidVnd):N0} VND."));

        var actorId = CurrentUserId;
        var actorName = await GetActorNameAsync(actorId, ct);
        var now = DateTime.UtcNow;
        var prevPayStatus = req.PaymentStatus;

        var payment = new AcquisitionPayment
        {
            Id = Guid.NewGuid(),
            AcquisitionRequestId = req.Id,
            PaymentType = dto.PaymentType,
            AmountVnd = Math.Round(dto.AmountVnd, 0),
            OriginalAmount = dto.OriginalAmount > 0 ? dto.OriginalAmount : Math.Round(dto.AmountVnd, 0),
            Currency = string.IsNullOrWhiteSpace(dto.Currency) ? req.Currency : dto.Currency.Trim().ToUpperInvariant(),
            PaymentMethod = string.IsNullOrWhiteSpace(dto.PaymentMethod) ? "Chuyển khoản" : dto.PaymentMethod.Trim(),
            ReferenceCode = dto.ReferenceCode?.Trim(),
            ProofUrl = dto.ProofUrl?.Trim(),
            Notes = dto.Notes?.Trim(),
            TransactionDate = dto.TransactionDate.HasValue
                ? DateTime.SpecifyKind(dto.TransactionDate.Value, DateTimeKind.Utc)
                : now,
            RecordedById = actorId,
            CreatedAt = now
        };

        _db.AcquisitionPayments.Add(payment);

        if (dto.PaymentType == AcquisitionPaymentType.Payment)
        {
            req.ActualPaidVnd += payment.AmountVnd;
        }
        else
        {
            req.RefundReceivedVnd += payment.AmountVnd;
            if (req.RefundRequiredVnd < req.RefundReceivedVnd)
                req.RefundRequiredVnd = req.RefundReceivedVnd;
        }

        RecalculatePaymentStatus(req);
        req.UpdatedAt = now;
        var autoCompleted = dto.PaymentType == AcquisitionPaymentType.Payment
            && CanAutoCompletePaidPurchase(req, payment);
        if (autoCompleted)
        {
            var previousStatus = req.Status;
            req.Status = AcquisitionStatus.Completed;
            _db.AcquisitionHistories.Add(new AcquisitionHistory
            {
                Id = Guid.NewGuid(),
                AcquisitionRequestId = req.Id,
                ActorId = actorId,
                ActorName = actorName,
                Action = "Tự động hoàn tất phiếu sau khi đã nhận đủ sách và lưu chứng từ thanh toán",
                FromStatus = previousStatus.ToString(),
                ToStatus = AcquisitionStatus.Completed.ToString(),
                Note = "Đã nhận đủ số lượng đạt chuẩn vào kho và đã lưu chứng từ thanh toán nhà cung cấp.",
                CreatedAt = now
            });
        }

        _db.AcquisitionHistories.Add(new AcquisitionHistory
        {
            Id = Guid.NewGuid(),
            AcquisitionRequestId = req.Id,
            ActorId = actorId,
            ActorName = actorName,
            Action = dto.PaymentType == AcquisitionPaymentType.Payment ? "Ghi nhận thanh toán" : "Ghi nhận hoàn tiền",
            FromStatus = prevPayStatus.ToString(),
            ToStatus = req.PaymentStatus.ToString(),
            Note = $"{payment.AmountVnd:N0} đ ({payment.PaymentMethod}){(string.IsNullOrWhiteSpace(payment.ReferenceCode) ? "" : $" · Mã GD: {payment.ReferenceCode}")}",
            CreatedAt = now
        });

        if (isLibrarian)
        {
            await NotifyRoleAsync("Admin", "Thủ thư đã thanh toán nhà cung cấp", $"Thủ thư đã ghi nhận thanh toán {payment.AmountVnd:N0} VND cho phiếu {req.Code} và đính kèm chứng từ.", req.Id, $"/admin/acquisitions?id={req.Id}", ct);
        }
        if (autoCompleted)
        {
            await NotifyRoleAsync("Admin", "Phiếu nhập sách đã hoàn tất", $"Phiếu {req.Code} đã nhận đủ sách đạt chuẩn, có chứng từ thanh toán và được tự động hoàn tất.", req.Id, $"/admin/acquisitions?id={req.Id}", ct);
        }

        await _db.SaveChangesAsync(ct);
        await PublishPendingNotificationsAsync(ct);
        return Ok(ApiResponse<object>.Ok(new
        {
            payment.Id,
            req.ActualPaidVnd,
            req.RefundRequiredVnd,
            req.RefundReceivedVnd,
            PaymentStatus = req.PaymentStatus.ToString()
        }));
    }

    [HttpPost("{id:guid}/fund-handovers")]
    [Authorize(Roles = "Admin")]
    public async Task<IActionResult> RecordFundHandover(Guid id, [FromBody] RecordAcquisitionFundHandoverDto dto, CancellationToken ct = default)
    {
        var req = await _db.AcquisitionRequests.FirstOrDefaultAsync(x => x.Id == id, ct);
        if (req is null) return NotFound(ApiResponse<object>.Fail("Không tìm thấy phiếu nhập sách."));
        if (req.Type != AcquisitionType.Purchase || req.PaymentTerms != AcquisitionPaymentTerms.Prepay)
            return Conflict(ApiResponse<object>.Fail("Chỉ ghi nhận bàn giao tiền cho phiếu mua sách đã chọn phương thức thanh toán trước."));
        if (req.Status is not (AcquisitionStatus.Approved or AcquisitionStatus.InTransit or AcquisitionStatus.Receiving or AcquisitionStatus.WaitingSupplement))
            return Conflict(ApiResponse<object>.Fail("Phiếu cần được Admin duyệt trước khi bàn giao tiền cho thủ thư."));
        if (dto.AmountVnd <= 0)
            return BadRequest(ApiResponse<object>.Fail("Số tiền bàn giao phải lớn hơn 0."));
        if (dto.AmountVnd != Math.Round(dto.AmountVnd, 0))
            return BadRequest(ApiResponse<object>.Fail("Số tiền VND phải là số nguyên, không có phần thập phân."));
        if (dto.PaymentMethod is not ("Cash" or "BankTransfer"))
            return BadRequest(ApiResponse<object>.Fail("Chọn tiền mặt hoặc chuyển khoản ngân hàng."));
        if (dto.PaymentMethod == "BankTransfer" && string.IsNullOrWhiteSpace(dto.ProofUrl))
            return BadRequest(ApiResponse<object>.Fail("Cần tải ảnh biên lai khi bàn giao tiền bằng chuyển khoản."));

        var handedOver = await _db.AcquisitionFundHandovers
            .Where(x => x.AcquisitionRequestId == req.Id)
            .SumAsync(x => (decimal?)x.AmountVnd, ct) ?? 0m;
        var remaining = Math.Max(0m, req.ApprovedTotalVnd - handedOver);
        if (dto.AmountVnd > remaining)
            return BadRequest(ApiResponse<object>.Fail($"Số tiền bàn giao vượt quá phần còn lại {remaining:N0} VND."));

        var now = DateTime.UtcNow;
        var transfer = new AcquisitionFundHandover
        {
            AcquisitionRequestId = req.Id,
            LibrarianId = req.CreatedById,
            AdminId = CurrentUserId,
            AmountVnd = Math.Round(dto.AmountVnd, 0),
            PaymentMethod = dto.PaymentMethod,
            ReferenceCode = dto.ReferenceCode?.Trim(),
            ProofUrl = dto.ProofUrl?.Trim(),
            Notes = dto.Notes?.Trim(),
            HandedOverAt = now,
            CreatedAt = now
        };
        _db.AcquisitionFundHandovers.Add(transfer);
        _db.AcquisitionHistories.Add(new AcquisitionHistory
        {
            Id = Guid.NewGuid(),
            AcquisitionRequestId = req.Id,
            ActorId = CurrentUserId,
            ActorName = await GetActorNameAsync(CurrentUserId, ct),
            Action = "Bàn giao tiền cho thủ thư",
            FromStatus = req.Status.ToString(),
            ToStatus = req.Status.ToString(),
            Note = $"Đã bàn giao {transfer.AmountVnd:N0} VND bằng {(dto.PaymentMethod == "Cash" ? "tiền mặt" : "chuyển khoản")}.{(string.IsNullOrWhiteSpace(transfer.ReferenceCode) ? "" : $" Mã giao dịch: {transfer.ReferenceCode}.")}",
            CreatedAt = now
        });
        NotifyUser(req.CreatedById,
            "Admin đã bàn giao tiền nhập sách",
            $"Admin đã bàn giao {transfer.AmountVnd:N0} VND ({(dto.PaymentMethod == "Cash" ? "tiền mặt" : "chuyển khoản")}) cho phiếu {req.Code} · {req.Title}.",
            req.Id,
            $"/librarian/books/acquisitions?id={req.Id}");

        await _db.SaveChangesAsync(ct);
        await PublishPendingNotificationsAsync(ct);
        return Ok(ApiResponse<object>.Ok(new
        {
            transfer.Id,
            transfer.AmountVnd,
            TotalFundTransferredVnd = handedOver + transfer.AmountVnd,
            RemainingVnd = Math.Max(0m, req.ApprovedTotalVnd - handedOver - transfer.AmountVnd)
        }));
    }

    [HttpPost("{id:guid}/shipping")]
    [Authorize(Roles = "Librarian")]
    public async Task<IActionResult> MarkInTransit(Guid id, CancellationToken ct = default)
    {
        var req = await _db.AcquisitionRequests.FirstOrDefaultAsync(x => x.Id == id, ct);
        if (req is null) return NotFound(ApiResponse<object>.Fail("Không tìm thấy phiếu nhập sách."));
        if (req.Type == AcquisitionType.Donation)
            return Conflict(ApiResponse<object>.Fail("Donation acquisition requests cannot be shipped."));
        if (req.Status != AcquisitionStatus.Approved)
            return Conflict(ApiResponse<object>.Fail("Chỉ phiếu đã được Admin duyệt mới có thể chuyển sang Đang vận chuyển."));
        var totalHandedOver = await _db.AcquisitionFundHandovers
            .Where(x => x.AcquisitionRequestId == req.Id)
            .SumAsync(x => (decimal?)x.AmountVnd, ct) ?? 0m;
        if (!AcquisitionWorkflowRules.CanMarkInTransit(req.Status, req.PaymentTerms, req.ApprovedTotalVnd, totalHandedOver))
            return Conflict(ApiResponse<object>.Fail("Phiếu yêu cầu thanh toán trước. Admin cần ghi nhận đủ khoản thanh toán trước khi cập nhật vận chuyển."));

        var actorId = CurrentUserId;
        var actorName = await GetActorNameAsync(actorId, ct);
        var previous = req.Status;
        req.Status = AcquisitionStatus.InTransit;
        req.UpdatedAt = DateTime.UtcNow;
        _db.AcquisitionHistories.Add(new AcquisitionHistory { Id = Guid.NewGuid(), AcquisitionRequestId = id, ActorId = actorId, ActorName = actorName, Action = "Cập nhật đang vận chuyển", FromStatus = previous.ToString(), ToStatus = req.Status.ToString(), Note = "Thủ thư đã đặt hàng và nhà cung cấp bắt đầu giao hàng.", CreatedAt = req.UpdatedAt });
        await NotifyRoleAsync("Admin", "Phiếu nhập sách đang vận chuyển", $"Phiếu {req.Code} đã được thủ thư cập nhật sang Đang vận chuyển.", id, $"/admin/acquisitions?id={id}", ct);
        await _db.SaveChangesAsync(ct);
        await PublishPendingNotificationsAsync(ct);
        return Ok(ApiResponse<object>.Ok(new { req.Id, Status = req.Status.ToString() }));
    }

    [HttpPost("{id:guid}/delivery-status")]
    [Authorize(Roles = "Librarian")]
    public async Task<IActionResult> UpdateDeliveryStatus(Guid id, [FromBody] UpdateAcquisitionDeliveryDto dto, CancellationToken ct = default)
    {
        var req = await _db.AcquisitionRequests.Include(x => x.Items).Include(x => x.Payments).FirstOrDefaultAsync(x => x.Id == id, ct);
        if (req is null) return NotFound(ApiResponse<object>.Fail("Không tìm thấy phiếu nhập sách."));
        if (req.Status is not (AcquisitionStatus.InTransit or AcquisitionStatus.Receiving or AcquisitionStatus.WaitingSupplement))
            return Conflict(ApiResponse<object>.Fail("Phiếu chưa ở trạng thái vận chuyển hoặc tiếp nhận."));

        var needsSupplement = string.Equals(dto.Decision, "WaitingSupplement", StringComparison.OrdinalIgnoreCase);
        if (!needsSupplement && !string.Equals(dto.Decision, "Completed", StringComparison.OrdinalIgnoreCase))
            return BadRequest(ApiResponse<object>.Fail("Chọn xác nhận hoàn tất hoặc báo chờ bổ sung."));
        if (needsSupplement && string.IsNullOrWhiteSpace(dto.Note))
            return BadRequest(ApiResponse<object>.Fail("Vui lòng ghi rõ vấn đề và số lượng cần nhà cung cấp bổ sung."));
        if (!needsSupplement && req.Items.Any(x => x.ReceivedQuantity + x.CancelledQuantity < x.ApprovedQuantity))
            return Conflict(ApiResponse<object>.Fail("Chưa thể hoàn tất: số lượng nhận đạt chưa đủ số đã duyệt. Hãy nhận bổ sung hoặc báo chờ bổ sung."));
        if (!needsSupplement && req.Type == AcquisitionType.Purchase && !CanAutoCompletePaidPurchase(req))
            return Conflict(ApiResponse<object>.Fail("Phiếu chỉ tự hoàn tất khi đã nhận đủ sách đạt chuẩn, thanh toán đủ cho nhà cung cấp và có chứng từ thanh toán."));
        var actorId = CurrentUserId;
        var actorName = await GetActorNameAsync(actorId, ct);
        var previous = req.Status;
        req.Status = needsSupplement ? AcquisitionStatus.WaitingSupplement : AcquisitionStatus.Completed;
        req.AdminNote = needsSupplement ? dto.Note!.Trim() : null;
        req.UpdatedAt = DateTime.UtcNow;
        var action = needsSupplement ? "Báo chờ nhà cung cấp bổ sung" : "Xác nhận giao hàng hoàn tất";
        _db.AcquisitionHistories.Add(new AcquisitionHistory { Id = Guid.NewGuid(), AcquisitionRequestId = id, ActorId = actorId, ActorName = actorName, Action = action, FromStatus = previous.ToString(), ToStatus = req.Status.ToString(), Note = dto.Note?.Trim(), CreatedAt = req.UpdatedAt });
        await NotifyRoleAsync("Admin", needsSupplement ? "Phiếu nhập sách đang chờ bổ sung" : "Phiếu nhập sách đã hoàn tất", needsSupplement ? $"Phiếu {req.Code}: {dto.Note}" : $"Thủ thư đã xác nhận phiếu {req.Code} nhận đủ hàng đạt chất lượng.", id, $"/admin/acquisitions?id={id}", ct);
        await _db.SaveChangesAsync(ct);
        await PublishPendingNotificationsAsync(ct);
        return Ok(ApiResponse<object>.Ok(new { req.Id, Status = req.Status.ToString() }));
    }

    [HttpPost("{id:guid}/receipts")]
    [Authorize(Roles = "Librarian")]
    public async Task<IActionResult> ReceiveBatch(Guid id, [FromBody] CreateAcquisitionReceiptDto dto, CancellationToken ct = default)
    {
        var req = await _db.AcquisitionRequests
            .Include(x => x.Items)
            .Include(x => x.Receipts)
            .Include(x => x.Payments)
            .FirstOrDefaultAsync(x => x.Id == id, ct);
        if (req is null) return NotFound(ApiResponse<object>.Fail("Không tìm thấy phiếu nhập sách."));

        // Rule 3: Independent of payment status! Can receive as soon as Approved or Receiving.
        if (req.Status is not (AcquisitionStatus.Approved or AcquisitionStatus.InTransit or AcquisitionStatus.Receiving or AcquisitionStatus.WaitingSupplement))
            return Conflict(ApiResponse<object>.Fail("Chỉ có thể tiếp nhận sách cho phiếu đã duyệt, đang vận chuyển, đang tiếp nhận hoặc chờ bổ sung."));
        if (!req.Items.Any(item => item.ApprovedQuantity - item.ReceivedQuantity - item.CancelledQuantity > 0))
            return Conflict(ApiResponse<object>.Fail("Phiếu đã nhận đủ số lượng được duyệt. Không còn sách chờ tiếp nhận."));
        if (dto.Items is null || dto.Items.Count == 0)
            return BadRequest(ApiResponse<object>.Fail("Cần nhập số lượng cho ít nhất 1 đầu sách trong đợt nhận."));

        var actorId = CurrentUserId;
        var actorName = await GetActorNameAsync(actorId, ct);
        var now = DateTime.UtcNow;
        var prevStatus = req.Status;

        var totalAcceptedInBatch = 0;
        var totalDeliveredInBatch = 0;

        await using var tx = await _db.Database.BeginTransactionAsync(ct);

        var receipt = new AcquisitionReceipt
        {
            Id = Guid.NewGuid(),
            AcquisitionRequestId = req.Id,
            BatchNumber = req.Receipts.Count + 1,
            ReceivedById = actorId,
            ReceivedAt = now,
            DeliveryNoteCode = dto.DeliveryNoteCode?.Trim(),
            Notes = dto.Notes?.Trim(),
            ProofUrl = dto.ProofUrl?.Trim()
        };
        _db.AcquisitionReceipts.Add(receipt);

        foreach (var line in dto.Items)
        {
            var reqItem = req.Items.FirstOrDefault(i => i.Id == line.AcquisitionRequestItemId);
            if (reqItem is null)
                return BadRequest(ApiResponse<object>.Fail("Không tìm thấy dòng sách tương ứng trong phiếu."));
            if (line.DeliveredQuantity < 0 || line.AcceptedQuantity < 0 || line.DamagedQuantity < 0 || line.WrongItemQuantity < 0)
                return BadRequest(ApiResponse<object>.Fail("Số lượng tiếp nhận không được âm."));

            var remainingAllowed = Math.Max(0, reqItem.ApprovedQuantity - reqItem.ReceivedQuantity - reqItem.CancelledQuantity);
            if (line.AcceptedQuantity > remainingAllowed)
                return BadRequest(ApiResponse<object>.Fail($"Sách '{reqItem.BookTitle}' chỉ còn tối đa {remainingAllowed} cuốn được phép nhập kho (không nhận vượt số đã duyệt)."));

            if (line.DeliveredQuantity == 0 && line.AcceptedQuantity == 0 && line.DamagedQuantity == 0 && line.WrongItemQuantity == 0)
                continue;

            totalDeliveredInBatch += line.DeliveredQuantity;
            totalAcceptedInBatch += line.AcceptedQuantity;

            receipt.Items.Add(new AcquisitionReceiptItem
            {
                Id = Guid.NewGuid(),
                AcquisitionReceiptId = receipt.Id,
                AcquisitionRequestItemId = reqItem.Id,
                DeliveredQuantity = Math.Max(line.DeliveredQuantity, line.AcceptedQuantity + line.DamagedQuantity + line.WrongItemQuantity),
                AcceptedQuantity = line.AcceptedQuantity,
                DamagedQuantity = line.DamagedQuantity,
                WrongItemQuantity = line.WrongItemQuantity,
                Notes = line.Notes?.Trim()
            });

            if (line.AcceptedQuantity > 0)
            {
                reqItem.ReceivedQuantity += line.AcceptedQuantity;
                await IntakeAcceptedCopiesToWarehouseAsync(reqItem, line.AcceptedQuantity, ct);
            }
        }

        if (receipt.Items.Count == 0)
            return BadRequest(ApiResponse<object>.Fail("Vui lòng nhập ít nhất 1 cuốn sách được giao trong đợt này."));

        var allFulfilled = req.Items.All(i => i.ReceivedQuantity + i.CancelledQuantity >= i.ApprovedQuantity);
        var hasDeliveryIssue = receipt.Items.Any(i => i.DamagedQuantity > 0 || i.WrongItemQuantity > 0);
        var hasOutstanding = !allFulfilled || hasDeliveryIssue;
        req.Status = hasOutstanding ? AcquisitionStatus.WaitingSupplement : AcquisitionStatus.Receiving;
        req.UpdatedAt = now;
        var autoCompleted = !hasOutstanding
            && (req.Type == AcquisitionType.Donation || CanAutoCompletePaidPurchase(req));
        if (autoCompleted)
            req.Status = AcquisitionStatus.Completed;

        _db.AcquisitionHistories.Add(new AcquisitionHistory
        {
            Id = Guid.NewGuid(),
            AcquisitionRequestId = req.Id,
            ActorId = actorId,
            ActorName = actorName,
            Action = $"Tiếp nhận đợt {receipt.BatchNumber}",
            FromStatus = prevStatus.ToString(),
            ToStatus = autoCompleted ? AcquisitionStatus.Receiving.ToString() : req.Status.ToString(),
            Note = $"Giao {totalDeliveredInBatch} cuốn · Nhập kho đạt chuẩn {totalAcceptedInBatch} cuốn.{(string.IsNullOrWhiteSpace(receipt.Notes) ? "" : $" {receipt.Notes}")}",
            CreatedAt = now
        });

        if (autoCompleted)
        {
            _db.AcquisitionHistories.Add(new AcquisitionHistory
            {
                Id = Guid.NewGuid(),
                AcquisitionRequestId = req.Id,
                ActorId = actorId,
                ActorName = actorName,
                Action = req.Type == AcquisitionType.Purchase
                    ? "Tự động hoàn tất phiếu sau khi nhận đủ sách và có chứng từ thanh toán"
                    : "Tự động hoàn tất phiếu sau khi nhập đủ sách tặng vào kho",
                FromStatus = AcquisitionStatus.Receiving.ToString(),
                ToStatus = AcquisitionStatus.Completed.ToString(),
                Note = req.Type == AcquisitionType.Purchase
                    ? "Đã nhận đủ số lượng đạt chuẩn vào kho và đã lưu chứng từ thanh toán nhà cung cấp."
                    : "Đã nhận đủ số lượng đạt chuẩn vào kho.",
                CreatedAt = now
            });
        }

        if (req.Status == AcquisitionStatus.WaitingSupplement)
        {
            var issue = string.IsNullOrWhiteSpace(receipt.Notes) ? "Thủ thư ghi nhận số lượng thiếu, hàng hỏng hoặc giao sai và đang yêu cầu nhà cung cấp xử lý/bổ sung." : receipt.Notes;
            req.AdminNote = issue;
            await NotifyRoleAsync("Admin", "Phiếu nhập sách cần bổ sung", $"Phiếu {req.Code}: {issue}", req.Id, $"/admin/acquisitions?id={req.Id}", ct);
        }
        else if (autoCompleted)
        {
            await NotifyRoleAsync("Admin", "Phiếu nhập sách đã tự hoàn tất", req.Type == AcquisitionType.Purchase
                ? $"Phiếu {req.Code} đã nhận đủ sách đạt chuẩn, có chứng từ thanh toán và được tự động hoàn tất."
                : $"Phiếu tặng sách {req.Code} đã nhận đủ sách đạt chuẩn và được tự động hoàn tất.", req.Id, $"/admin/acquisitions?id={req.Id}", ct);
        }

        await _db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        await PublishPendingNotificationsAsync(ct);

        return Ok(ApiResponse<object>.Ok(new
        {
            receipt.Id,
            receipt.BatchNumber,
            totalAcceptedInBatch,
            Status = req.Status.ToString()
        }));
    }

    [HttpPost("{id:guid}/supplement")]
    [Authorize(Roles = "Librarian")]
    public async Task<IActionResult> CreateSupplemental(Guid id, CancellationToken ct = default)
    {
        var source = await _db.AcquisitionRequests.AsNoTracking()
            .Include(x => x.Items)
            .FirstOrDefaultAsync(x => x.Id == id, ct);
        if (source is null) return NotFound(ApiResponse<object>.Fail("Không tìm thấy phiếu gốc."));

        var missingItems = source.Items.Where(i => i.CancelledQuantity > 0).ToList();
        if (missingItems.Count == 0)
            return BadRequest(ApiResponse<object>.Fail("Phiếu này không có đầu sách nào bị thiếu/hết hàng để tạo phiếu mua bù."));

        var actorId = CurrentUserId;
        var actorName = await GetActorNameAsync(actorId, ct);
        var now = DateTime.UtcNow;
        var prefix = $"NK-{now:yyyyMM}";
        var existingCount = await _db.AcquisitionRequests.IgnoreQueryFilters().CountAsync(x => x.Code.StartsWith(prefix), ct);
        var code = $"{prefix}-{existingCount + 1:D3}";

        var draft = new AcquisitionRequest
        {
            Id = Guid.NewGuid(),
            Code = code,
            Title = $"[Mua bù {source.Code}] {source.Title}",
            Type = AcquisitionType.Purchase,
            Source = source.Source,
            Channel = source.Channel,
            SupplierName = string.Empty,
            Currency = source.Currency,
            ExchangeRate = source.ExchangeRate,
            Reason = $"Tạo phiếu mua bù phần sách thiếu/hết hàng từ phiếu {source.Code}.",
            Priority = "High",
            Status = AcquisitionStatus.Draft,
            PaymentStatus = AcquisitionPaymentStatus.Unpaid,
            CreatedById = actorId,
            ParentRequestId = source.Id,
            CreatedAt = now,
            UpdatedAt = now
        };

        foreach (var m in missingItems)
        {
            draft.Items.Add(new AcquisitionRequestItem
            {
                Id = Guid.NewGuid(),
                AcquisitionRequestId = draft.Id,
                BookId = m.BookId,
                BookTitle = m.BookTitle,
                Author = m.Author,
                Isbn = m.Isbn,
                Publisher = m.Publisher,
                PublishYear = m.PublishYear,
                Edition = m.Edition,
                CategoryId = m.CategoryId,
                Language = m.Language,
                Description = m.Description,
                CoverImageUrl = m.CoverImageUrl,
                ProposedQuantity = m.CancelledQuantity,
                UnitPrice = m.UnitPrice,
                UnitPriceVnd = m.UnitPriceVnd,
                Notes = $"Mua bù {m.CancelledQuantity} cuốn từ phiếu {source.Code}."
            });
        }
        draft.EstimatedTotalVnd = draft.Items.Sum(i => i.ProposedQuantity * i.UnitPriceVnd);
        draft.Histories.Add(new AcquisitionHistory
        {
            Id = Guid.NewGuid(),
            AcquisitionRequestId = draft.Id,
            ActorId = actorId,
            ActorName = actorName,
            Action = "Tạo phiếu mua bù từ phiếu thiếu hàng",
            FromStatus = null,
            ToStatus = AcquisitionStatus.Draft.ToString(),
            Note = $"Tạo từ phiếu {source.Code} ({missingItems.Sum(x => x.CancelledQuantity)} cuốn thiếu).",
            CreatedAt = now
        });

        _db.AcquisitionRequests.Add(draft);
        await _db.SaveChangesAsync(ct);

        return Ok(ApiResponse<object>.Ok(new { draft.Id, draft.Code, Status = draft.Status.ToString() }));
    }

    [HttpPost("{id:guid}/cancel")]
    public async Task<IActionResult> Cancel(Guid id, [FromBody] CancelAcquisitionDto dto, CancellationToken ct = default)
    {
        var req = await _db.AcquisitionRequests.FirstOrDefaultAsync(x => x.Id == id, ct);
        if (req is null) return NotFound(ApiResponse<object>.Fail("Không tìm thấy phiếu nhập sách."));
        if (req.Status is AcquisitionStatus.Completed or AcquisitionStatus.PartiallyCompleted or AcquisitionStatus.Cancelled or AcquisitionStatus.Rejected)
            return Conflict(ApiResponse<object>.Fail("Không thể hủy phiếu ở trạng thái hiện tại."));
        if (req.Status == AcquisitionStatus.Receiving)
            return Conflict(ApiResponse<object>.Fail("Phiếu đã tiếp nhận một phần sách. Hãy dùng chức năng 'Kết thúc nhận hàng' thay vì hủy toàn bộ."));

        var actorId = CurrentUserId;
        var actorName = await GetActorNameAsync(actorId, ct);
        var now = DateTime.UtcNow;
        var prev = req.Status;
        req.Status = AcquisitionStatus.Cancelled;
        req.AdminNote = string.IsNullOrWhiteSpace(dto.Reason) ? "Đã hủy phiếu." : dto.Reason.Trim();
        if (req.ActualPaidVnd > req.RefundReceivedVnd)
        {
            req.RefundRequiredVnd = req.ActualPaidVnd;
            RecalculatePaymentStatus(req);
        }
        req.UpdatedAt = now;
        _db.AcquisitionHistories.Add(new AcquisitionHistory
        {
            Id = Guid.NewGuid(),
            AcquisitionRequestId = req.Id,
            ActorId = actorId,
            ActorName = actorName,
            Action = "Hủy phiếu nhập sách",
            FromStatus = prev.ToString(),
            ToStatus = req.Status.ToString(),
            Note = req.AdminNote,
            CreatedAt = now
        });

        await _db.SaveChangesAsync(ct);
        return Ok(ApiResponse<object>.Ok(new { req.Id, Status = req.Status.ToString(), PaymentStatus = req.PaymentStatus.ToString() }));
    }

    [HttpPost("upload-proof")]
    [Consumes("multipart/form-data")]
    public async Task<IActionResult> UploadProof(IFormFile file, CancellationToken ct = default)
    {
        if (file is null || file.Length == 0)
            return BadRequest(ApiResponse<object>.Fail("Vui lòng chọn tệp chứng từ hoặc báo giá."));
        if (file.Length > 10 * 1024 * 1024)
            return BadRequest(ApiResponse<object>.Fail("Dung lượng tệp tối đa là 10MB."));

        await using var stream = file.OpenReadStream();
        var url = await _storage.UploadFileAsync(stream, $"acquisitions/{Guid.NewGuid():N}-{file.FileName}", file.ContentType ?? "application/octet-stream", ct);
        return Ok(ApiResponse<object>.Ok(new { url }));
    }

    [HttpPost("upload-payment-receipt")]
    [Authorize(Roles = "Admin,Librarian")]
    [Consumes("multipart/form-data")]
    public async Task<IActionResult> UploadPaymentReceipt(IFormFile file, CancellationToken ct = default)
    {
        if (file is null || file.Length == 0)
            return BadRequest(ApiResponse<object>.Fail("Chọn ảnh biên lai chuyển khoản."));
        if (file.Length > 10 * 1024 * 1024)
            return BadRequest(ApiResponse<object>.Fail("Ảnh biên lai tối đa 10MB."));
        if (file.ContentType is not ("image/jpeg" or "image/png" or "image/webp"))
            return BadRequest(ApiResponse<object>.Fail("Biên lai chỉ nhận ảnh JPG, PNG hoặc WEBP."));

        await using var stream = file.OpenReadStream();
        var url = await _storage.UploadFileAsync(stream, $"acquisitions/payment-receipts/{Guid.NewGuid():N}-{Path.GetFileName(file.FileName)}", file.ContentType, ct);
        return Ok(ApiResponse<object>.Ok(new { url }));
    }

    private static string? ValidateSaveDto(SaveAcquisitionRequestDto dto)
    {
        if (string.IsNullOrWhiteSpace(dto.Title))
            return "Vui lòng nhập tiêu đề phiếu nhập sách.";
        if (dto.Items is null || dto.Items.Count == 0)
            return "Phiếu nhập phải có ít nhất 1 đầu sách.";
        if (dto.Type == AcquisitionType.Donation)
        {
            if (string.IsNullOrWhiteSpace(dto.DonorName))
                return "Sách tặng/biếu bắt buộc phải khai báo người/đơn vị tặng.";
        }
        else
        {
            // Rule 1: 1 request = 1 supplier/website selected right at creation
            if (string.IsNullOrWhiteSpace(dto.SupplierName) && string.IsNullOrWhiteSpace(dto.WebsiteName))
                return "Vui lòng nhập tên nhà cung cấp hoặc website mua hàng cho phiếu này.";
        }

        foreach (var item in dto.Items)
        {
            if (string.IsNullOrWhiteSpace(item.BookTitle))
                return "Tên sách không được để trống.";
            if (string.IsNullOrWhiteSpace(item.CoverImageUrl))
                return $"Vui lòng tải ảnh bìa cho '{item.BookTitle}'.";
            if (item.ProposedQuantity is < 1 or > 500)
                return $"Số lượng đề xuất của '{item.BookTitle}' phải từ 1 đến 500.";
            if (dto.Type == AcquisitionType.Purchase)
            {
                if (item.UnitPrice < 0)
                    return $"Đơn giá của '{item.BookTitle}' không được âm.";
                if (item.BookId is null && !item.CategoryId.HasValue)
                    return $"Vui lòng chọn danh mục cho đầu sách mới '{item.BookTitle}'.";
            }
        }
        return null;
    }

    private static decimal CalculateTotalVnd(decimal itemsVnd, decimal shippingFee, decimal taxFee, decimal exchangeRate)
        => Math.Round(itemsVnd + (shippingFee + taxFee) * exchangeRate, 0);

    private static void RecalculatePaymentStatus(AcquisitionRequest req)
    {
        if (req.RefundRequiredVnd > 0)
        {
            if (req.RefundReceivedVnd <= 0)
                req.PaymentStatus = AcquisitionPaymentStatus.RefundPending;
            else if (req.RefundReceivedVnd < req.RefundRequiredVnd)
                req.PaymentStatus = AcquisitionPaymentStatus.PartiallyRefunded;
            else
                req.PaymentStatus = AcquisitionPaymentStatus.Refunded;
            return;
        }

        if (req.ActualPaidVnd <= 0)
        {
            req.PaymentStatus = AcquisitionPaymentStatus.Unpaid;
            return;
        }

        var target = req.ApprovedTotalVnd > 0 ? req.ApprovedTotalVnd : req.EstimatedTotalVnd;
        req.PaymentStatus = target > 0 && req.ActualPaidVnd < target
            ? AcquisitionPaymentStatus.PartiallyPaid
            : AcquisitionPaymentStatus.Paid;
    }

    private static bool CanAutoCompletePaidPurchase(AcquisitionRequest req, AcquisitionPayment? pendingPayment = null)
        => req.Type == AcquisitionType.Purchase
            && req.Status == AcquisitionStatus.Receiving
            && req.Items.Count > 0
            && req.Items.All(item => item.ReceivedQuantity + item.CancelledQuantity >= item.ApprovedQuantity)
            && req.ActualPaidVnd >= req.ApprovedTotalVnd
            && (req.Payments.Any(payment => payment.PaymentType == AcquisitionPaymentType.Payment
                    && !string.IsNullOrWhiteSpace(payment.ProofUrl))
                || (pendingPayment?.PaymentType == AcquisitionPaymentType.Payment
                    && !string.IsNullOrWhiteSpace(pendingPayment.ProofUrl)));

    private async Task IntakeAcceptedCopiesToWarehouseAsync(AcquisitionRequestItem item, int quantity, CancellationToken ct)
    {
        if (quantity <= 0) return;
        Book? book = null;
        if (item.BookId.HasValue)
            book = await _db.Books.FirstOrDefaultAsync(b => b.Id == item.BookId.Value && !b.IsDeleted, ct);

        if (book is null)
        {
            Category? category = null;
            if (item.CategoryId.HasValue)
                category = await _db.Categories.FirstOrDefaultAsync(c => c.Id == item.CategoryId.Value && !c.IsDeleted, ct);
            category ??= await _db.Categories.FirstOrDefaultAsync(c => !c.IsDeleted, ct);

            var codePrefix = string.IsNullOrWhiteSpace(category?.Code) ? "ACQ" : category.Code.Trim().ToUpperInvariant();
            var existingCodes = await _db.Books.IgnoreQueryFilters()
                .Where(b => b.Code.StartsWith(codePrefix))
                .Select(b => b.Code)
                .ToListAsync(ct);
            // Include books created earlier in this same receipt. They are still only
            // tracked as Added, so a database query alone would assign the same code
            // to multiple new titles in one delivery batch and violate the unique index.
            existingCodes.AddRange(_db.ChangeTracker.Entries<Book>()
                .Where(entry => entry.State == EntityState.Added
                    && entry.Entity.Code.StartsWith(codePrefix, StringComparison.OrdinalIgnoreCase))
                .Select(entry => entry.Entity.Code));
            var maxSeq = existingCodes
                .Select(c => c.Length > codePrefix.Length && int.TryParse(c[codePrefix.Length..], out var n) ? n : 0)
                .DefaultIfEmpty(0)
                .Max();
            var newCode = $"{codePrefix}{maxSeq + 1:D5}";

            book = new Book
            {
                Id = Guid.NewGuid(),
                Code = newCode,
                CodeCategoryId = category?.Id,
                Title = item.BookTitle,
                Isbn = item.Isbn,
                PublishedYear = item.PublishYear,
                Language = string.IsNullOrWhiteSpace(item.Language) ? "vi" : item.Language,
                Price = item.UnitPriceVnd,
                Description = string.IsNullOrWhiteSpace(item.Description)
                    ? $"Nhập kho từ phiếu nhập sách ({item.Publisher ?? "Thư viện"})."
                    : item.Description.Trim(),
                CustomFieldsJson = System.Text.Json.JsonSerializer.Serialize(new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
                {
                    ["publisher"] = item.Publisher?.Trim() ?? string.Empty,
                    ["edition"] = item.Edition?.Trim() ?? string.Empty
                }.Where(pair => !string.IsNullOrWhiteSpace(pair.Value)).ToDictionary(pair => pair.Key, pair => pair.Value)),
                CoverImageUrl = item.CoverImageUrl?.Trim(),
                TotalCopies = 0,
                AvailableCopies = 0,
                CreatedAt = DateTime.UtcNow,
                UpdatedAt = DateTime.UtcNow
            };
            if (category is not null) book.Categories.Add(category);
            if (!string.IsNullOrWhiteSpace(item.Author))
            {
                var authorName = item.Author.Trim();
                var author = await _db.Authors.FirstOrDefaultAsync(a => a.Name.ToLower() == authorName.ToLower(), ct);
                if (author is null)
                {
                    author = new Author { Id = Guid.NewGuid(), Name = authorName };
                    _db.Authors.Add(author);
                }
                book.Authors.Add(author);
            }
            _db.Books.Add(book);
            item.BookId = book.Id;
        }
        else
        {
            // Reuse the catalog record selected in the proposal, filling only missing
            // bibliographic fields so receiving the request never overwrites catalog data.
            book.Isbn ??= item.Isbn?.Trim();
            book.PublishedYear ??= item.PublishYear;
            if (string.IsNullOrWhiteSpace(book.Description))
                book.Description = item.Description?.Trim();
            if (string.IsNullOrWhiteSpace(book.CoverImageUrl))
                book.CoverImageUrl = item.CoverImageUrl?.Trim();
            if (string.IsNullOrWhiteSpace(book.Language))
                book.Language = string.IsNullOrWhiteSpace(item.Language) ? "vi" : item.Language.Trim();
            if (string.IsNullOrWhiteSpace(book.CustomFieldsJson) || book.CustomFieldsJson == "{}")
            {
                book.CustomFieldsJson = System.Text.Json.JsonSerializer.Serialize(new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
                {
                    ["publisher"] = item.Publisher?.Trim() ?? string.Empty,
                    ["edition"] = item.Edition?.Trim() ?? string.Empty
                }.Where(pair => !string.IsNullOrWhiteSpace(pair.Value)).ToDictionary(pair => pair.Key, pair => pair.Value));
            }
            book.UpdatedAt = DateTime.UtcNow;
        }

        var existingBarcodes = await _db.BookCopies.AsNoTracking()
            .Where(c => c.BookId == book.Id)
            .Select(c => c.Barcode)
            .ToListAsync(ct);
        var nextNum = existingBarcodes
            .Select(b =>
            {
                var p = $"{book.Code}-";
                return b.StartsWith(p, StringComparison.OrdinalIgnoreCase) && int.TryParse(b[p.Length..], out var n) ? n : 0;
            })
            .DefaultIfEmpty(0)
            .Max() + 1;

        var newCopies = Enumerable.Range(0, quantity).Select(idx => new BookCopy
        {
            Id = Guid.NewGuid(),
            BookId = book.Id,
            Barcode = $"{book.Code}-{nextNum + idx:D2}",
            Condition = BookCondition.New,
            Location = null, // Goes into Warehouse awaiting shelf placement!
            IsAvailable = true,
            IsDeleted = false,
            CreatedAt = DateTime.UtcNow,
            UpdatedAt = DateTime.UtcNow
        }).ToList();

        _db.BookCopies.AddRange(newCopies);
        book.TotalCopies += newCopies.Count;
        book.UpdatedAt = DateTime.UtcNow;
    }

    public sealed record SaveAcquisitionItemDto(
        Guid? BookId,
        string BookTitle,
        string? Author,
        string? Isbn,
        string? Publisher,
        int? PublishYear,
        string? Edition,
        Guid? CategoryId,
        string? Language,
        int ProposedQuantity,
        decimal UnitPrice,
        string? Notes,
        string? Description,
        string? CoverImageUrl);

    public sealed record SaveAcquisitionRequestDto(
        string Title,
        AcquisitionType Type,
        AcquisitionSource Source,
        AcquisitionChannel Channel,
        string? SupplierName,
        string? SellerCountry,
        string? WebsiteName,
        string? ProductUrl,
        string? OrderCode,
        string? DonorName,
        string? Currency,
        decimal ExchangeRate,
        decimal ShippingFee,
        decimal TaxFee,
        string? QuoteUrl,
        string? Reason,
        string? Priority,
        DateTime? ExpectedDeliveryDate,
        Guid? ParentRequestId,
        bool SubmitNow,
        List<SaveAcquisitionItemDto> Items);

    public sealed record ItemApprovalDto(Guid ItemId, int ApprovedQuantity);
    public sealed record ReviewAcquisitionDto(string Decision, string? Note, List<ItemApprovalDto>? ItemApprovals, string? PaymentTerms);
    public sealed record UpdateAcquisitionDeliveryDto(string Decision, string? Note);

    public sealed record RecordAcquisitionPaymentDto(
        AcquisitionPaymentType PaymentType,
        decimal AmountVnd,
        decimal OriginalAmount,
        string? Currency,
        string? PaymentMethod,
        string? ReferenceCode,
        string? ProofUrl,
        string? Notes,
        DateTime? TransactionDate);

    public sealed record RecordAcquisitionFundHandoverDto(
        decimal AmountVnd,
        string PaymentMethod,
        string? ReferenceCode,
        string? ProofUrl,
        string? Notes);

    public sealed record ReceiptItemInputDto(
        Guid AcquisitionRequestItemId,
        int DeliveredQuantity,
        int AcceptedQuantity,
        int DamagedQuantity,
        int WrongItemQuantity,
        string? Notes);

    public sealed record CreateAcquisitionReceiptDto(
        string? DeliveryNoteCode,
        string? Notes,
        string? ProofUrl,
        List<ReceiptItemInputDto> Items);

    public sealed record ItemCancelReasonDto(Guid ItemId, string Reason);
    public sealed record FinishReceivingDto(string? Reason, List<ItemCancelReasonDto>? ItemReasons);
    public sealed record CancelAcquisitionDto(string? Reason);
    public sealed record SupplierDto(string? Name, string? Country, string? WebsiteUrl, string? Channel);
}
