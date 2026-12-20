-- Database-level guarantees that must hold no matter which code path writes the data.

-- 1. Human-readable numbers -------------------------------------------------------------
-- Formats e.g. ('ADC-', 42, 6) -> 'ADC-000042'. Numbers longer than the padding are never truncated.
CREATE OR REPLACE FUNCTION format_code(prefix text, n bigint, pad integer) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT prefix || CASE WHEN length(n::text) >= pad THEN n::text ELSE lpad(n::text, pad, '0') END
$$;
--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS patient_code_seq;
--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS invoice_number_seq;
--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS receipt_number_seq;
--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS rx_number_seq;
--> statement-breakpoint
-- Each trigger overwrites whatever value was supplied, so codes can only come from the sequence.
CREATE OR REPLACE FUNCTION assign_patient_code() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_prefix text; v_pad integer;
BEGIN
  SELECT patient_id_prefix, patient_id_padding INTO v_prefix, v_pad FROM clinic_settings WHERE id = 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'clinic_settings is not initialised; run npm run db:seed'; END IF;
  NEW.patient_code := format_code(v_prefix, nextval('patient_code_seq'), v_pad);
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION assign_invoice_number() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_prefix text; v_pad integer;
BEGIN
  SELECT invoice_prefix, invoice_padding INTO v_prefix, v_pad FROM clinic_settings WHERE id = 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'clinic_settings is not initialised; run npm run db:seed'; END IF;
  NEW.invoice_number := format_code(v_prefix, nextval('invoice_number_seq'), v_pad);
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION assign_receipt_number() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_prefix text; v_pad integer;
BEGIN
  SELECT receipt_prefix, receipt_padding INTO v_prefix, v_pad FROM clinic_settings WHERE id = 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'clinic_settings is not initialised; run npm run db:seed'; END IF;
  NEW.receipt_number := format_code(v_prefix, nextval('receipt_number_seq'), v_pad);
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION assign_rx_number() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_prefix text; v_pad integer;
BEGIN
  SELECT prescription_prefix, prescription_padding INTO v_prefix, v_pad FROM clinic_settings WHERE id = 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'clinic_settings is not initialised; run npm run db:seed'; END IF;
  NEW.rx_number := format_code(v_prefix, nextval('rx_number_seq'), v_pad);
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER patients_assign_code BEFORE INSERT ON patients FOR EACH ROW EXECUTE FUNCTION assign_patient_code();
--> statement-breakpoint
CREATE TRIGGER invoices_assign_number BEFORE INSERT ON invoices FOR EACH ROW EXECUTE FUNCTION assign_invoice_number();
--> statement-breakpoint
CREATE TRIGGER payments_assign_receipt BEFORE INSERT ON payments FOR EACH ROW EXECUTE FUNCTION assign_receipt_number();
--> statement-breakpoint
CREATE TRIGGER prescriptions_assign_number BEFORE INSERT ON prescriptions FOR EACH ROW EXECUTE FUNCTION assign_rx_number();
--> statement-breakpoint

-- 2. Immutable columns and append-only tables --------------------------------------------
CREATE OR REPLACE FUNCTION prevent_column_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE col text;
BEGIN
  FOREACH col IN ARRAY TG_ARGV LOOP
    IF (to_jsonb(NEW) -> col) IS DISTINCT FROM (to_jsonb(OLD) -> col) THEN
      RAISE EXCEPTION 'Column %.% cannot be changed', TG_TABLE_NAME, col;
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION forbid_modification() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% on % is not allowed: the table is part of the audit trail', TG_OP, TG_TABLE_NAME;
END $$;
--> statement-breakpoint
CREATE TRIGGER patients_code_immutable BEFORE UPDATE ON patients FOR EACH ROW
  EXECUTE FUNCTION prevent_column_change('patient_code');
--> statement-breakpoint
CREATE TRIGGER invoices_number_immutable BEFORE UPDATE ON invoices FOR EACH ROW
  EXECUTE FUNCTION prevent_column_change('invoice_number');
--> statement-breakpoint
CREATE TRIGGER prescriptions_number_immutable BEFORE UPDATE ON prescriptions FOR EACH ROW
  EXECUTE FUNCTION prevent_column_change('rx_number');
--> statement-breakpoint
-- A payment can be voided (status/void columns) or moved with its patient during a merge, nothing else.
CREATE TRIGGER payments_core_immutable BEFORE UPDATE ON payments FOR EACH ROW
  EXECUTE FUNCTION prevent_column_change('receipt_number', 'invoice_id', 'amount', 'method', 'paid_at', 'created_at');
--> statement-breakpoint
CREATE TRIGGER payments_no_delete BEFORE DELETE ON payments FOR EACH ROW EXECUTE FUNCTION forbid_modification();
--> statement-breakpoint
CREATE TRIGGER audit_logs_append_only BEFORE UPDATE OR DELETE ON audit_logs FOR EACH ROW EXECUTE FUNCTION forbid_modification();
--> statement-breakpoint
CREATE TRIGGER inventory_movements_append_only BEFORE UPDATE OR DELETE ON inventory_movements FOR EACH ROW EXECUTE FUNCTION forbid_modification();
--> statement-breakpoint
CREATE TRIGGER dental_chart_history_no_delete BEFORE DELETE ON dental_chart_history FOR EACH ROW EXECUTE FUNCTION forbid_modification();
--> statement-breakpoint
CREATE TRIGGER dental_chart_history_immutable BEFORE UPDATE ON dental_chart_history FOR EACH ROW
  EXECUTE FUNCTION prevent_column_change('tooth', 'condition', 'previous_condition', 'surfaces', 'notes', 'recorded_at', 'recorded_by_id');
--> statement-breakpoint

-- 3. No double booking: one dentist cannot hold two active appointments that overlap ----
ALTER TABLE appointments ADD CONSTRAINT appointments_no_double_booking
  EXCLUDE USING gist (dentist_id WITH =, tstzrange(starts_at, ends_at, '[)') WITH &&)
  WHERE (status NOT IN ('cancelled', 'no_show'));
--> statement-breakpoint

-- 4. Foreign keys that are circular or self-referencing --------------------------------
ALTER TABLE patients ADD CONSTRAINT patients_referred_by_fk FOREIGN KEY (referred_by_patient_id) REFERENCES patients(id);
--> statement-breakpoint
ALTER TABLE patients ADD CONSTRAINT patients_merged_into_fk FOREIGN KEY (merged_into_id) REFERENCES patients(id);
--> statement-breakpoint
ALTER TABLE appointments ADD CONSTRAINT appointments_follow_up_fk FOREIGN KEY (follow_up_id) REFERENCES follow_ups(id);
--> statement-breakpoint
ALTER TABLE appointments ADD CONSTRAINT appointments_visit_fk FOREIGN KEY (visit_id) REFERENCES visits(id);
--> statement-breakpoint
ALTER TABLE treatment_plan_items ADD CONSTRAINT plan_items_record_fk FOREIGN KEY (treatment_record_id) REFERENCES treatment_records(id);
--> statement-breakpoint
ALTER TABLE patient_consents ADD CONSTRAINT patient_consents_document_fk FOREIGN KEY (document_id) REFERENCES documents(id);
--> statement-breakpoint
ALTER TABLE appointment_reminders ADD CONSTRAINT reminders_communication_fk FOREIGN KEY (communication_id) REFERENCES communications(id);
--> statement-breakpoint

-- 5. Row Level Security ------------------------------------------------------------------
-- The application reaches the database only from the server, as the table owner. Every table has
-- RLS enabled with no policies, so any other role (for example Supabase's public `anon` and
-- `authenticated` API roles) can read or write nothing. scripts/migrate.ts re-runs this after
-- every migration so new tables are covered automatically.
CREATE OR REPLACE FUNCTION secure_public_schema() RETURNS void LANGUAGE plpgsql AS $$
DECLARE t record; r text;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
  END LOOP;
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', r);
      EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %I', r);
      EXECUTE format('REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM %I', r);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I', r);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I', r);
    END IF;
  END LOOP;
END $$;
--> statement-breakpoint
SELECT secure_public_schema();
