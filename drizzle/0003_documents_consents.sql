ALTER TABLE "documents" ALTER COLUMN "taken_on" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "patient_consents" ALTER COLUMN "document_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "thumbnail_key" text;--> statement-breakpoint
ALTER TABLE "patient_consents" ADD COLUMN "revoke_reason" text;--> statement-breakpoint
ALTER TABLE "patient_consents" ADD CONSTRAINT "patient_consents_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_marketing_photos_only" CHECK (not "documents"."approved_for_marketing" or "documents"."category" in ('photo_before', 'photo_after'));--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_photos_are_images" CHECK ("documents"."category" not in ('photo_before', 'photo_after') or "documents"."mime_type" like 'image/%');