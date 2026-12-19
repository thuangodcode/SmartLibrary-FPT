using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SmartLibrary.Infrastructure.Persistence.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261219000000_AddAcquisitionFundHandovers")]
public sealed class AddAcquisitionFundHandovers : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder) => migrationBuilder.Sql("""
        CREATE TABLE IF NOT EXISTS acquisition_fund_handovers (
            id UUID PRIMARY KEY,
            acquisition_request_id UUID NOT NULL REFERENCES acquisition_requests(id) ON DELETE CASCADE,
            librarian_id UUID NOT NULL,
            admin_id UUID NOT NULL,
            amount_vnd NUMERIC(18,2) NOT NULL CHECK (amount_vnd > 0),
            payment_method VARCHAR(30) NOT NULL CHECK (payment_method IN ('Cash', 'BankTransfer')),
            reference_code VARCHAR(120),
            proof_url VARCHAR(1000),
            notes VARCHAR(2000),
            handed_over_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS ix_acquisition_fund_handovers_request_id
            ON acquisition_fund_handovers(acquisition_request_id);
        """);

    protected override void Down(MigrationBuilder migrationBuilder)
        => migrationBuilder.Sql("DROP TABLE IF EXISTS acquisition_fund_handovers;");
}
