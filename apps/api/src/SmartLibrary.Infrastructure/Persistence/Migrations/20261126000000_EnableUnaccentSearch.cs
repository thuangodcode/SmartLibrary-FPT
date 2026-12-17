using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SmartLibrary.Infrastructure.Persistence.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261126000000_EnableUnaccentSearch")]
public sealed class EnableUnaccentSearch : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
        => migrationBuilder.Sql("CREATE EXTENSION IF NOT EXISTS unaccent;");

    protected override void Down(MigrationBuilder migrationBuilder)
        => migrationBuilder.Sql("DROP EXTENSION IF EXISTS unaccent;");
}
