CREATE TABLE "clinic_logo" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"image" "bytea" NOT NULL,
	CONSTRAINT "clinic_logo_singleton" CHECK ("clinic_logo"."id" = 1)
);
--> statement-breakpoint
ALTER TABLE "clinic_settings" ADD COLUMN "logo_updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "clinic_settings" ADD COLUMN "staff_alerts" "notification_type"[] DEFAULT '{follow_up,appointment,payment,low_stock,expiry}'::notification_type[] NOT NULL;--> statement-breakpoint
ALTER TABLE "clinic_settings" DROP COLUMN "logo_key";