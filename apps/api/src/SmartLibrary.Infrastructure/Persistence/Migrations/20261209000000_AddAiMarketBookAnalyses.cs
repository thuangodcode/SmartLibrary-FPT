using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SmartLibrary.Infrastructure.Persistence.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261209000000_AddAiMarketBookAnalyses")]
public sealed class AddAiMarketBookAnalyses : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
        => migrationBuilder.Sql("""
            CREATE TABLE IF NOT EXISTS ai_market_book_analyses (
                id UUID PRIMARY KEY,
                requested_by UUID NULL,
                category VARCHAR(120) NOT NULL,
                imported_record_count INTEGER NOT NULL,
                suggested_book_count INTEGER NOT NULL,
                result_json JSONB NOT NULL,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            );
            CREATE INDEX IF NOT EXISTS ix_ai_market_book_analyses_created_at
                ON ai_market_book_analyses(created_at DESC);
            CREATE INDEX IF NOT EXISTS ix_ai_market_book_analyses_requested_by
                ON ai_market_book_analyses(requested_by);
            """);

    protected override void Down(MigrationBuilder migrationBuilder)
        => migrationBuilder.Sql("DROP TABLE IF EXISTS ai_market_book_analyses;");
}
