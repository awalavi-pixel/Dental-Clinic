ALTER TABLE "patients" drop column "search_text";--> statement-breakpoint
ALTER TABLE "patients" ADD COLUMN "search_text" text GENERATED ALWAYS AS (lower(patient_code || ' ' || full_name || ' ' || regexp_replace(phone, '\D', '', 'g') || ' ' || coalesce(regexp_replace(whatsapp, '\D', '', 'g'), '') || ' ' || coalesce(email, '') || ' ' || coalesce(address, '') || ' ' || coalesce(city, '') || ' ' || coalesce(regexp_replace(cnic, '\D', '', 'g'), '') || ' ' || coalesce(guardian_name, ''))) STORED NOT NULL;--> statement-breakpoint
-- Dropping the column dropped its index, which the generator does not make again.
CREATE INDEX "patients_search_trgm" ON "patients" USING gin ("search_text" gin_trgm_ops);
