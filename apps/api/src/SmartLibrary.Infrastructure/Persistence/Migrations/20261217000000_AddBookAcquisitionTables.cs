using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SmartLibrary.Infrastructure.Persistence.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261217000000_AddBookAcquisitionTables")]
public sealed class AddBookAcquisitionTables : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
        => migrationBuilder.Sql("""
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
                payment_terms VARCHAR(40) NOT NULL DEFAULT 'Prepay',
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
            CREATE INDEX IF NOT EXISTS ix_acquisition_requests_status ON acquisition_requests(status);
            CREATE INDEX IF NOT EXISTS ix_acquisition_requests_created_at ON acquisition_requests(created_at DESC);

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
            CREATE INDEX IF NOT EXISTS ix_acquisition_request_items_request_id ON acquisition_request_items(acquisition_request_id);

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
            CREATE INDEX IF NOT EXISTS ix_acquisition_receipts_request_id ON acquisition_receipts(acquisition_request_id);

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
            CREATE INDEX IF NOT EXISTS ix_acquisition_receipt_items_receipt_id ON acquisition_receipt_items(acquisition_receipt_id);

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
            CREATE INDEX IF NOT EXISTS ix_acquisition_payments_request_id ON acquisition_payments(acquisition_request_id);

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
            CREATE INDEX IF NOT EXISTS ix_acquisition_histories_request_id ON acquisition_histories(acquisition_request_id);
            """);

    protected override void Down(MigrationBuilder migrationBuilder)
        => migrationBuilder.Sql("""
            DROP TABLE IF EXISTS acquisition_histories;
            DROP TABLE IF EXISTS acquisition_payments;
            DROP TABLE IF EXISTS acquisition_receipt_items;
            DROP TABLE IF EXISTS acquisition_receipts;
            DROP TABLE IF EXISTS acquisition_request_items;
            DROP TABLE IF EXISTS acquisition_requests;
            """);
}
