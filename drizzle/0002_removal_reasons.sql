ALTER TABLE "documents" ADD COLUMN "delete_reason" text;--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "delete_reason" text;--> statement-breakpoint
ALTER TABLE "prescriptions" ADD COLUMN "deleted_by_id" uuid;--> statement-breakpoint
ALTER TABLE "prescriptions" ADD COLUMN "delete_reason" text;--> statement-breakpoint
ALTER TABLE "prescriptions" ADD CONSTRAINT "prescriptions_deleted_by_id_staff_id_fk" FOREIGN KEY ("deleted_by_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;