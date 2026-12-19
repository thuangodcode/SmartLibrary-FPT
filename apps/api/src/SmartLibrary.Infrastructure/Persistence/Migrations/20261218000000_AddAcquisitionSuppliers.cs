using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SmartLibrary.Infrastructure.Persistence.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261218000000_AddAcquisitionSuppliers")]
public sealed class AddAcquisitionSuppliers : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder) => migrationBuilder.Sql("""
        CREATE TABLE IF NOT EXISTS acquisition_suppliers (
            id UUID PRIMARY KEY,
            name VARCHAR(200) NOT NULL,
            country VARCHAR(120) NOT NULL DEFAULT 'Việt Nam',
            website_url VARCHAR(1000) NOT NULL DEFAULT '',
            channel VARCHAR(40) NOT NULL DEFAULT 'DirectSupplier',
            is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE UNIQUE INDEX IF NOT EXISTS ix_acquisition_suppliers_name_active
            ON acquisition_suppliers (name) WHERE is_deleted = FALSE;
        INSERT INTO acquisition_suppliers (id, name, country, website_url, channel)
        VALUES
            (gen_random_uuid(), 'Fahasa', 'Việt Nam', 'https://www.fahasa.com/', 'EcommerceWebsite'),
            (gen_random_uuid(), 'Amazon', 'Hoa Kỳ', 'https://www.amazon.com/', 'EcommerceWebsite'),
            (gen_random_uuid(), 'Blackwell''s', 'Vương quốc Anh', 'https://blackwells.co.uk/', 'PublisherWebsite')
        ON CONFLICT DO NOTHING;
        """);

    protected override void Down(MigrationBuilder migrationBuilder) => migrationBuilder.Sql("DROP TABLE IF EXISTS acquisition_suppliers;");
}
