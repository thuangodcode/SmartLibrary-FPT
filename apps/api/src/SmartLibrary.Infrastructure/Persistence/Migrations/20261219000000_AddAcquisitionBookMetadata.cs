using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using SmartLibrary.Infrastructure.Persistence;

namespace SmartLibrary.Infrastructure.Persistence.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261219000000_AddAcquisitionBookMetadata")]
public sealed class AddAcquisitionBookMetadata : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            ALTER TABLE acquisition_request_items
                ADD COLUMN IF NOT EXISTS description VARCHAR(4000),
                ADD COLUMN IF NOT EXISTS cover_image_url VARCHAR(1000);
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            ALTER TABLE acquisition_request_items
                DROP COLUMN IF EXISTS cover_image_url,
                DROP COLUMN IF EXISTS description;
            """);
    }
}
