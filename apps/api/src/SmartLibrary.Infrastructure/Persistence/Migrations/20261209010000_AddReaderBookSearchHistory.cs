using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SmartLibrary.Infrastructure.Persistence.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261209010000_AddReaderBookSearchHistory")]
public sealed class AddReaderBookSearchHistory : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
        => migrationBuilder.Sql("""
            CREATE TABLE IF NOT EXISTS reader_book_search_history (
                id UUID PRIMARY KEY,
                user_id UUID NOT NULL,
                topic VARCHAR(40) NOT NULL DEFAULT 'books',
                question VARCHAR(4000) NOT NULL,
                answer VARCHAR(20000) NOT NULL,
                sources_json JSONB NOT NULL DEFAULT '[]'::jsonb,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            );
            CREATE INDEX IF NOT EXISTS ix_reader_book_search_history_created_at
                ON reader_book_search_history(created_at DESC);
            CREATE INDEX IF NOT EXISTS ix_reader_book_search_history_user_id
                ON reader_book_search_history(user_id);
            """);

    protected override void Down(MigrationBuilder migrationBuilder)
        => migrationBuilder.Sql("DROP TABLE IF EXISTS reader_book_search_history;");
}
