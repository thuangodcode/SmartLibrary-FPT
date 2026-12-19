using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace SmartLibrary.Infrastructure.Persistence.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261218000000_AddReservationQueueRules")]
public sealed class AddReservationQueueRules : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            DO $$ BEGIN
                IF to_regtype('reservation_status') IS NOT NULL THEN
                    ALTER TYPE reservation_status ADD VALUE IF NOT EXISTS 'pending_approval';
                END IF;
            END $$;
            """, suppressTransaction: true);

        migrationBuilder.Sql("""
            ALTER TABLE public.reservations ADD COLUMN IF NOT EXISTS queued_at TIMESTAMPTZ NULL;
            UPDATE public.reservations SET queued_at = reserved_at WHERE queued_at IS NULL;
            ALTER TABLE public.reservations ALTER COLUMN queued_at SET NOT NULL;
            ALTER TABLE public.reservations ALTER COLUMN queued_at SET DEFAULT NOW();
            ALTER TABLE public.reservations ADD COLUMN IF NOT EXISTS miss_count INTEGER NOT NULL DEFAULT 0;
            ALTER TABLE public.reservations ADD COLUMN IF NOT EXISTS reminder_sent_at TIMESTAMPTZ NULL;
            ALTER TABLE public.reservations ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ NULL;
            ALTER TABLE public.reservations ADD COLUMN IF NOT EXISTS approved_by UUID NULL;
            ALTER TABLE public.reservations ADD COLUMN IF NOT EXISTS cancel_reason TEXT NULL;
            ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS reservation_blocked_until TIMESTAMPTZ NULL;
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            ALTER TABLE public.reservations DROP COLUMN IF EXISTS cancel_reason;
            ALTER TABLE public.reservations DROP COLUMN IF EXISTS approved_by;
            ALTER TABLE public.reservations DROP COLUMN IF EXISTS approved_at;
            ALTER TABLE public.reservations DROP COLUMN IF EXISTS reminder_sent_at;
            ALTER TABLE public.reservations DROP COLUMN IF EXISTS miss_count;
            ALTER TABLE public.reservations DROP COLUMN IF EXISTS queued_at;
            ALTER TABLE public.profiles DROP COLUMN IF EXISTS reservation_blocked_until;
            """);
    }
}
