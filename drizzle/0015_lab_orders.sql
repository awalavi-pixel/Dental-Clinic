CREATE TABLE "lab_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"patient_id" uuid NOT NULL,
	"dentist_id" uuid NOT NULL,
	"supplier_id" uuid NOT NULL,
	"work" text NOT NULL,
	"tooth_numbers" text[] DEFAULT '{}'::text[] NOT NULL,
	"shade" text,
	"instructions" text,
	"sent_on" date NOT NULL,
	"due_on" date NOT NULL,
	"received_on" date,
	"fitted_on" date,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" text,
	"created_by_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lab_orders_dates" CHECK ("lab_orders"."due_on" >= "lab_orders"."sent_on" and "lab_orders"."received_on" >= "lab_orders"."sent_on" and "lab_orders"."fitted_on" >= "lab_orders"."received_on"),
	CONSTRAINT "lab_orders_fitted_after_return" CHECK ("lab_orders"."fitted_on" is null or ("lab_orders"."received_on" is not null and "lab_orders"."cancelled_at" is null))
);
--> statement-breakpoint
ALTER TABLE "clinic_settings" ADD COLUMN "whatsapp_lab_template" text DEFAULT 'Assalam-o-Alaikum {patient}, this is {clinic}. We have received your {work} from the laboratory. Please reply here or call {phone} to book your visit.' NOT NULL;--> statement-breakpoint
ALTER TABLE "lab_orders" ADD CONSTRAINT "lab_orders_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lab_orders" ADD CONSTRAINT "lab_orders_dentist_id_staff_id_fk" FOREIGN KEY ("dentist_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lab_orders" ADD CONSTRAINT "lab_orders_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lab_orders" ADD CONSTRAINT "lab_orders_created_by_id_staff_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."staff"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "lab_orders_patient_idx" ON "lab_orders" USING btree ("patient_id");--> statement-breakpoint
CREATE INDEX "lab_orders_dentist_idx" ON "lab_orders" USING btree ("dentist_id");--> statement-breakpoint
CREATE INDEX "lab_orders_open_idx" ON "lab_orders" USING btree ("due_on") WHERE "lab_orders"."fitted_on" is null and "lab_orders"."cancelled_at" is null;