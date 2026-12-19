using Serilog;
using SmartLibrary.Api.Extensions;
using SmartLibrary.Api.Filters;
using SmartLibrary.Api.Middlewares;
using SmartLibrary.Infrastructure;
using Microsoft.EntityFrameworkCore;
using SmartLibrary.Infrastructure.Persistence;
using SmartLibrary.Api.Hubs;
using SmartLibrary.Api.HostedServices;

// Load .env before configuration binds (repo root or API project folder)
static void LoadDotEnv()
{
    var candidates = new[]
    {
        Path.Combine(Directory.GetCurrentDirectory(), ".env"),
        Path.GetFullPath(Path.Combine(Directory.GetCurrentDirectory(), "../../../.env")),
        Path.GetFullPath(Path.Combine(Directory.GetCurrentDirectory(), "../../../../.env")),
        Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "../../../../../.env")),
        Path.Combine(AppContext.BaseDirectory, ".env"),
    };

    foreach (var path in candidates.Distinct(StringComparer.OrdinalIgnoreCase))
    {
        if (!File.Exists(path)) continue;
        DotNetEnv.Env.Load(path);
        Console.WriteLine($"[config] Loaded .env from {path}");
        return;
    }

    Console.WriteLine("[config] No .env file found. Using appsettings / process environment only.");
}

LoadDotEnv();

var builder = WebApplication.CreateBuilder(args);
// Ignored, opt-in settings for a private local demo. Never load this file in production.
if (builder.Environment.IsDevelopment())
    builder.Configuration.AddJsonFile("appsettings.Local.json", optional: true, reloadOnChange: false).AddCommandLine(args);
if (builder.Configuration.GetValue<bool>("Demo:Isolated"))
{
    var demoConnection = new Npgsql.NpgsqlConnectionStringBuilder(builder.Configuration.GetConnectionString("DefaultConnection"));
    if (demoConnection.Host is not ("127.0.0.1" or "localhost") || demoConnection.Database != "smartlibrary_demo")
        throw new InvalidOperationException("Isolated demo settings require the loopback smartlibrary_demo database.");
}

// ── Serilog ──
Log.Logger = new LoggerConfiguration()
    .ReadFrom.Configuration(builder.Configuration)
    .Enrich.FromLogContext()
    .WriteTo.Console()
    .WriteTo.File("logs/log-.txt", rollingInterval: RollingInterval.Day)
    .CreateLogger();

builder.Host.UseSerilog();

// ── Services ──
builder.Services.AddControllers(options =>
{
    options.Filters.Add<ValidationFilter>();
}).AddJsonOptions(options =>
{
    options.JsonSerializerOptions.Converters.Add(new System.Text.Json.Serialization.JsonStringEnumConverter());
});

builder.Services.AddEndpointsApiExplorer();
builder.Services.AddMemoryCache();
builder.Services.AddSignalR();
builder.Services.AddScoped<SmartLibrary.Application.Features.Notifications.INotificationRealtimePublisher,
    SmartLibrary.Api.Services.SignalRNotificationPublisher>();
builder.Services.AddHostedService<BorrowPickupExpirationWorker>();

// Application services (AutoMapper, FluentValidation, business services)
builder.Services.AddApplicationServices();

// Infrastructure (EF Core, Repositories, External services)
builder.Services.AddInfrastructure(builder.Configuration);

// Auth
builder.Services.AddJwtAuthentication(builder.Configuration);

// Swagger
builder.Services.AddSwaggerConfiguration();

// CORS
builder.Services.AddCorsConfiguration(builder.Configuration);

// Health checks
builder.Services.AddHealthChecks();

var app = builder.Build();

// ── Apply Migrations ──
try
{
    using (var scope = app.Services.CreateScope())
    {
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        if (!builder.Configuration.GetValue<bool>("Demo:Isolated"))
        {
        try
        {
            db.Database.ExecuteSqlRaw("ALTER TABLE categories ADD COLUMN IF NOT EXISTS image_url TEXT;");
            db.Database.ExecuteSqlRaw("""
                CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions;
                CREATE TABLE IF NOT EXISTS ai_settings (
                    id UUID PRIMARY KEY,
                    encrypted_api_key TEXT,
                    api_key_last4 VARCHAR(8),
                    provider VARCHAR(50) NOT NULL DEFAULT 'gemini',
                    chat_model VARCHAR(100) NOT NULL DEFAULT 'gemini-3.8-flash',
                    embedding_model VARCHAR(100) NOT NULL DEFAULT 'gemini-embedding-001',
                    is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
                    reader_ai_enabled BOOLEAN NOT NULL DEFAULT FALSE,
                    librarian_ai_enabled BOOLEAN NOT NULL DEFAULT FALSE,
                    last_tested_at TIMESTAMPTZ,
                    last_test_ok BOOLEAN,
                    last_test_message VARCHAR(500),
                    documents_synced_at TIMESTAMPTZ,
                    document_count INTEGER NOT NULL DEFAULT 0,
                    updated_by UUID,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );
                CREATE TABLE IF NOT EXISTS rag_documents (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    source_type VARCHAR(20) NOT NULL,
                    source_id UUID NOT NULL,
                    title VARCHAR(500) NOT NULL,
                    content TEXT NOT NULL,
                    content_hash VARCHAR(64) NOT NULL,
                    embedding extensions.vector(768),
                    indexed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    UNIQUE (source_type, source_id)
                );
                ALTER TABLE ai_settings ADD COLUMN IF NOT EXISTS base_url VARCHAR(500);
                ALTER TABLE ai_settings ADD COLUMN IF NOT EXISTS provider_keys_json TEXT;
                ALTER TABLE ai_settings ADD COLUMN IF NOT EXISTS recommend_enabled BOOLEAN NOT NULL DEFAULT FALSE;
                ALTER TABLE ai_settings ADD COLUMN IF NOT EXISTS trends_enabled BOOLEAN NOT NULL DEFAULT FALSE;
                ALTER TABLE ai_settings ADD COLUMN IF NOT EXISTS overdue_predict_enabled BOOLEAN NOT NULL DEFAULT FALSE;
                ALTER TABLE ai_settings ADD COLUMN IF NOT EXISTS librarian_criteria_json TEXT;

                CREATE TABLE IF NOT EXISTS news_articles (
                    id UUID PRIMARY KEY,
                    title VARCHAR(300) NOT NULL,
                    category VARCHAR(100) NOT NULL DEFAULT 'Thông báo',
                    summary VARCHAR(1000) NOT NULL,
                    content TEXT NOT NULL,
                    image_url TEXT,
                    is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
                    is_published BOOLEAN NOT NULL DEFAULT TRUE,
                    author_name VARCHAR(150) NOT NULL DEFAULT 'Ban Quản lý Thư viện FPT',
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );

                CREATE TABLE IF NOT EXISTS acquisition_requests (
                    id UUID PRIMARY KEY,
                    code VARCHAR(40) NOT NULL,
                    title VARCHAR(300) NOT NULL,
                    type VARCHAR(30) NOT NULL DEFAULT 'Purchase',
                    source VARCHAR(30) NOT NULL DEFAULT 'Domestic',
                    channel VARCHAR(40) NOT NULL DEFAULT 'DirectSupplier',
                    supplier_name VARCHAR(250) NOT NULL DEFAULT '',
                    seller_country VARCHAR(120),
                    website_name VARCHAR(150),
                    product_url VARCHAR(1000),
                    order_code VARCHAR(120),
                    donor_name VARCHAR(250),
                    currency VARCHAR(16) NOT NULL DEFAULT 'VND',
                    exchange_rate NUMERIC(18,4) NOT NULL DEFAULT 1,
                    shipping_fee NUMERIC(18,2) NOT NULL DEFAULT 0,
                    tax_fee NUMERIC(18,2) NOT NULL DEFAULT 0,
                    estimated_total_vnd NUMERIC(18,2) NOT NULL DEFAULT 0,
                    approved_total_vnd NUMERIC(18,2) NOT NULL DEFAULT 0,
                    actual_paid_vnd NUMERIC(18,2) NOT NULL DEFAULT 0,
                    refund_required_vnd NUMERIC(18,2) NOT NULL DEFAULT 0,
                    refund_received_vnd NUMERIC(18,2) NOT NULL DEFAULT 0,
                    quote_url VARCHAR(1000),
                    reason VARCHAR(2000),
                    priority VARCHAR(20) NOT NULL DEFAULT 'Normal',
                    expected_delivery_date TIMESTAMPTZ,
                    status VARCHAR(40) NOT NULL DEFAULT 'Draft',
                    payment_status VARCHAR(40) NOT NULL DEFAULT 'Unpaid',
                    created_by_id UUID NOT NULL,
                    approved_by_id UUID,
                    approved_at TIMESTAMPTZ,
                    admin_note VARCHAR(2000),
                    parent_request_id UUID,
                    is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );
                CREATE UNIQUE INDEX IF NOT EXISTS ix_acquisition_requests_code ON acquisition_requests(code);
                CREATE TABLE IF NOT EXISTS acquisition_request_items (
                    id UUID PRIMARY KEY,
                    acquisition_request_id UUID NOT NULL REFERENCES acquisition_requests(id) ON DELETE CASCADE,
                    book_id UUID,
                    book_title VARCHAR(400) NOT NULL,
                    author VARCHAR(300),
                    isbn VARCHAR(64),
                    publisher VARCHAR(250),
                    publish_year INTEGER,
                    edition VARCHAR(100),
                    category_id UUID,
                    language VARCHAR(20) NOT NULL DEFAULT 'vi',
                    proposed_quantity INTEGER NOT NULL DEFAULT 1,
                    approved_quantity INTEGER NOT NULL DEFAULT 0,
                    received_quantity INTEGER NOT NULL DEFAULT 0,
                    cancelled_quantity INTEGER NOT NULL DEFAULT 0,
                    unit_price NUMERIC(18,2) NOT NULL DEFAULT 0,
                    unit_price_vnd NUMERIC(18,2) NOT NULL DEFAULT 0,
                    cancel_reason VARCHAR(1000),
                    notes VARCHAR(1000)
                );
                CREATE TABLE IF NOT EXISTS acquisition_receipts (
                    id UUID PRIMARY KEY,
                    acquisition_request_id UUID NOT NULL REFERENCES acquisition_requests(id) ON DELETE CASCADE,
                    batch_number INTEGER NOT NULL DEFAULT 1,
                    received_by_id UUID NOT NULL,
                    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    delivery_note_code VARCHAR(120),
                    notes VARCHAR(2000),
                    proof_url VARCHAR(1000)
                );
                CREATE TABLE IF NOT EXISTS acquisition_receipt_items (
                    id UUID PRIMARY KEY,
                    acquisition_receipt_id UUID NOT NULL REFERENCES acquisition_receipts(id) ON DELETE CASCADE,
                    acquisition_request_item_id UUID NOT NULL REFERENCES acquisition_request_items(id) ON DELETE CASCADE,
                    delivered_quantity INTEGER NOT NULL DEFAULT 0,
                    accepted_quantity INTEGER NOT NULL DEFAULT 0,
                    damaged_quantity INTEGER NOT NULL DEFAULT 0,
                    wrong_item_quantity INTEGER NOT NULL DEFAULT 0,
                    notes VARCHAR(1000)
                );
                CREATE TABLE IF NOT EXISTS acquisition_payments (
                    id UUID PRIMARY KEY,
                    acquisition_request_id UUID NOT NULL REFERENCES acquisition_requests(id) ON DELETE CASCADE,
                    payment_type VARCHAR(30) NOT NULL DEFAULT 'Payment',
                    amount_vnd NUMERIC(18,2) NOT NULL DEFAULT 0,
                    original_amount NUMERIC(18,2) NOT NULL DEFAULT 0,
                    currency VARCHAR(16) NOT NULL DEFAULT 'VND',
                    payment_method VARCHAR(100) NOT NULL DEFAULT 'Chuyển khoản',
                    reference_code VARCHAR(120),
                    proof_url VARCHAR(1000),
                    notes VARCHAR(2000),
                    transaction_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    recorded_by_id UUID NOT NULL,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );
                CREATE TABLE IF NOT EXISTS acquisition_histories (
                    id UUID PRIMARY KEY,
                    acquisition_request_id UUID NOT NULL REFERENCES acquisition_requests(id) ON DELETE CASCADE,
                    actor_id UUID NOT NULL,
                    actor_name VARCHAR(200) NOT NULL DEFAULT '',
                    action VARCHAR(120) NOT NULL,
                    from_status VARCHAR(40),
                    to_status VARCHAR(40),
                    note VARCHAR(2000),
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );
                """);

            if (!db.NewsArticles.Any())
            {
                db.NewsArticles.AddRange(
                    new SmartLibrary.Domain.Entities.NewsArticle
                    {
                        Id = Guid.NewGuid(),
                        Title = "Thư viện SmartLibrary chính thức tích hợp AI Tìm kiếm Ngữ nghĩa",
                        Category = "Tính năng mới",
                        Summary = "Sinh viên giờ đây có thể tìm sách bằng các câu mô tả tự nhiên như 'Sách học vẽ sơ đồ tư duy cho dân IT' mà không cần biết chính xác tên tác giả.",
                        Content = "Hệ thống AI Tìm kiếm Ngữ nghĩa (RAG & Semantic Embedding) giúp kết nối nhu cầu học tập của sinh viên với kho tài liệu đồ sộ của thư viện FPT. Các bạn có thể tra cứu bằng ngôn ngữ tự nhiên, đặt câu hỏi về nội dung cuốn sách và nhận đề xuất chính xác từ hệ thống.",
                        ImageUrl = "https://images.unsplash.com/photo-1526374965328-7f61d4dc18c5?auto=format&fit=crop&w=1200&q=80",
                        IsPinned = true,
                        IsPublished = true,
                        AuthorName = "Bộ phận Kỹ thuật Thư viện",
                        CreatedAt = DateTime.UtcNow.AddDays(-2),
                        UpdatedAt = DateTime.UtcNow.AddDays(-2)
                    },
                    new SmartLibrary.Domain.Entities.NewsArticle
                    {
                        Id = Guid.NewGuid(),
                        Title = "Thông báo lịch mở cửa xuyên suốt kỳ thi Học kỳ 1 (2026 - 2027)",
                        Category = "Thông báo quan trọng",
                        Summary = "Phòng đọc tự học 24/7 tại tầng 2 sẽ phục vụ liên tục trong 2 tuần thi từ ngày 05/10 đến hết ngày 20/10/2026.",
                        Content = "Nhằm hỗ trợ tốt nhất cho sinh viên trong giai đoạn ôn thi cuối kỳ, Thư viện mở rộng khung giờ hoạt động khu vực tự học. Vui lòng mang theo thẻ sinh viên và tuân thủ quy định giữ gìn vệ sinh chung, trật tự trong phòng đọc.",
                        ImageUrl = "https://images.unsplash.com/photo-1521587760476-6c12a4b040da?auto=format&fit=crop&w=1200&q=80",
                        IsPinned = true,
                        IsPublished = true,
                        AuthorName = "Thủ thư Trưởng",
                        CreatedAt = DateTime.UtcNow.AddDays(-5),
                        UpdatedAt = DateTime.UtcNow.AddDays(-5)
                    },
                    new SmartLibrary.Domain.Entities.NewsArticle
                    {
                        Id = Guid.NewGuid(),
                        Title = "Cập nhật thêm 500+ đầu sách CNTT, AI và Kinh tế mới nhập kho",
                        Category = "Sách mới",
                        Summary = "Các giáo trình và tài liệu quốc tế cập nhật nhất về LLM, Prompt Engineering, React 19 và Phân tích tài chính đã sẵn sàng trên kệ sách.",
                        Content = "Kho tài liệu vừa được bổ sung đợt sách mới với các tựa sách bán chạy từ NXB O'Reilly, Pearson, McGraw-Hill và các tác giả hàng đầu trong nước. Bạn đọc có thể đặt mượn trực tiếp trên cổng SmartLibrary.",
                        ImageUrl = "https://images.unsplash.com/photo-1497633762265-9d179a990aa6?auto=format&fit=crop&w=1200&q=80",
                        IsPinned = false,
                        IsPublished = true,
                        AuthorName = "Bộ phận Biên mục Thư viện",
                        CreatedAt = DateTime.UtcNow.AddDays(-8),
                        UpdatedAt = DateTime.UtcNow.AddDays(-8)
                    },
                    new SmartLibrary.Domain.Entities.NewsArticle
                    {
                        Id = Guid.NewGuid(),
                        Title = "Hướng dẫn quy trình gia hạn và trả sách trực tuyến không cần tới quầy",
                        Category = "Hướng dẫn độc giả",
                        Summary = "Tính năng trả sách nhanh và gia hạn qua cổng thông tin cá nhân giúp tiết kiệm thời gian cho bạn đọc.",
                        Content = "Độc giả chỉ cần truy cập vào mục 'Lịch sử mượn sách' trên trang cá nhân để theo dõi ngày đến hạn và bấm gia hạn thêm thời gian mượn. Nếu có bất kỳ thắc mắc nào, hãy nhắn tin trực tiếp với thủ thư qua mục Hỗ trợ trực tuyến.",
                        ImageUrl = "https://images.unsplash.com/photo-1434030216411-0b793f4b4173?auto=format&fit=crop&w=1200&q=80",
                        IsPinned = false,
                        IsPublished = true,
                        AuthorName = "Ban Quản lý Dịch vụ",
                        CreatedAt = DateTime.UtcNow.AddDays(-12),
                        UpdatedAt = DateTime.UtcNow.AddDays(-12)
                    }
                );
                db.SaveChanges();
            }
        }
        catch (Exception exSql)
        {
            Log.Warning(exSql, "Could not ensure news_articles table or seed defaults.");
        }

        }
        db.Database.Migrate();
        db.Database.ExecuteSqlRaw("""
            CREATE TABLE IF NOT EXISTS circulation_reminder_settings (
                id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
                reminder_days INTEGER NOT NULL DEFAULT 4,
                updated_by UUID NULL,
                updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                CONSTRAINT ck_circulation_reminder_days CHECK (reminder_days IN (2, 4, 7, 14))
            );
            ALTER TABLE borrow_records ADD COLUMN IF NOT EXISTS pickup_qr_token VARCHAR(64) NULL;
            ALTER TABLE borrow_records ADD COLUMN IF NOT EXISTS pickup_qr_used_at TIMESTAMPTZ NULL;
            ALTER TABLE borrow_records ADD COLUMN IF NOT EXISTS pickup_qr_scanned_by_id UUID NULL;
            CREATE UNIQUE INDEX IF NOT EXISTS idx_borrow_records_pickup_qr_token
                ON borrow_records (pickup_qr_token) WHERE pickup_qr_token IS NOT NULL;
            UPDATE borrow_records
            SET pickup_qr_token = 'SLPK-' || UPPER(SUBSTR(REPLACE(id::text, '-', ''), 1, 12))
            WHERE pickup_qr_token IS NULL AND status IN ('pending', 'approved') AND is_deleted = FALSE;
            ALTER TABLE borrow_records ADD COLUMN IF NOT EXISTS return_qr_token VARCHAR(64) NULL;
            ALTER TABLE borrow_records ADD COLUMN IF NOT EXISTS return_qr_used_at TIMESTAMPTZ NULL;
            ALTER TABLE borrow_records ADD COLUMN IF NOT EXISTS return_qr_scanned_by_id UUID NULL;
            CREATE UNIQUE INDEX IF NOT EXISTS idx_borrow_records_return_qr_token
                ON borrow_records (return_qr_token) WHERE return_qr_token IS NOT NULL;
            UPDATE borrow_records
            SET return_qr_token = 'SLRT-' || UPPER(SUBSTR(REPLACE(id::text, '-', ''), 1, 12))
            WHERE return_qr_token IS NULL AND status IN ('borrowed', 'overdue') AND is_deleted = FALSE;
            """);
    }
}
catch (Exception ex)
{
    Log.Warning(ex, "Could not apply migrations at startup. The database may not be reachable yet.");
}

// ── Middleware pipeline ──

// Swagger MUST be before GlobalExceptionMiddleware so that swagger.json
// generation errors are not swallowed and turned into a generic 500 response.
app.UseSwagger();
app.UseSwaggerUI(c =>
{
    c.SwaggerEndpoint("/swagger/v1/swagger.json", "SmartLibrary API v1");
    c.RoutePrefix = "swagger";
});

app.UseMiddleware<RequestLoggingMiddleware>();
app.UseMiddleware<GlobalExceptionMiddleware>();

app.UseCors(CorsExtensions.PolicyName);
app.UseAuthentication();
app.Use(async (context, next) =>
{
    var user = context.User;
    var role = user.FindFirst(System.Security.Claims.ClaimTypes.Role)?.Value;
    var userId = user.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value;
    if (user.Identity?.IsAuthenticated == true && role == "Reader" && Guid.TryParse(userId, out var readerId))
    {
        var path = context.Request.Path.Value ?? string.Empty;
        var profileAccess = path.Equals("/api/v1/profile", StringComparison.OrdinalIgnoreCase)
            || path.Equals("/api/v1/auth/me", StringComparison.OrdinalIgnoreCase)
            || path.Equals("/api/v1/me/verification", StringComparison.OrdinalIgnoreCase)
            || path.Equals("/api/v1/me/verification/documents", StringComparison.OrdinalIgnoreCase);
        if (!profileAccess)
        {
            var db = context.RequestServices.GetRequiredService<AppDbContext>();
            var status = await db.UserProfiles.AsNoTracking()
                .Where(profile => profile.Id == readerId)
                .Select(profile => (SmartLibrary.Domain.Enums.AccountStatus?)profile.Status)
                .FirstOrDefaultAsync(context.RequestAborted);
            if (status != SmartLibrary.Domain.Enums.AccountStatus.Active)
            {
                context.Response.StatusCode = StatusCodes.Status403Forbidden;
                await context.Response.WriteAsJsonAsync(
                    SmartLibrary.Application.Common.ApiResponse<object>.Fail("Tài khoản cần được thủ thư duyệt trước khi sử dụng dịch vụ độc giả."),
                    context.RequestAborted);
                return;
            }
        }
    }
    await next();
});
app.UseAuthorization();
app.MapControllers();
app.MapHub<SupportChatHub>("/hubs/support-chat");
app.MapHub<NotificationHub>("/hubs/notifications");
app.MapHealthChecks("/api/health-check");
app.MapGet("/", () => Results.Redirect("/swagger"));

app.Run();
