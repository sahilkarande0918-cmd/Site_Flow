-- Rules the application must not be able to break by mistake.
-- Seeding and purging a demo workspace set siteflow.maintenance = 'on' for their own transaction only.
-- These guards protect against ordinary application writes. A database administrator can still bypass them,
-- so they are not a tamper-proof ledger.

ALTER TABLE "work_items" ADD CONSTRAINT "work_items_released_revision_fk"
  FOREIGN KEY ("released_revision_id") REFERENCES "drawing_revisions"("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "work_item_dependencies" ADD CONSTRAINT "no_self_dependency" CHECK ("work_item_id" <> "depends_on_id");
--> statement-breakpoint
ALTER TABLE "work_items" ADD CONSTRAINT "progress_range" CHECK ("progress" BETWEEN 0 AND 100);
--> statement-breakpoint
CREATE FUNCTION sf_maintenance() RETURNS boolean LANGUAGE sql STABLE AS
  $$ SELECT coalesce(current_setting('siteflow.maintenance', true), '') = 'on' $$;
--> statement-breakpoint
CREATE FUNCTION sf_guard_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF sf_maintenance() THEN RETURN coalesce(NEW, OLD); END IF;
  IF TG_OP = 'DELETE' THEN
    IF OLD.locked_at IS NOT NULL THEN RAISE EXCEPTION 'Approved revisions cannot be deleted' USING ERRCODE = 'SF001'; END IF;
    RETURN OLD;
  END IF;
  IF OLD.locked_at IS NOT NULL AND (
    NEW.work_item_id, NEW.number, NEW.file_id, NEW.sha256, NEW.notes, NEW.uploaded_by_id, NEW.uploaded_at,
    NEW.approved_by_id, NEW.approved_at, NEW.locked_at, NEW.verify_token, NEW.checklist
  ) IS DISTINCT FROM (
    OLD.work_item_id, OLD.number, OLD.file_id, OLD.sha256, OLD.notes, OLD.uploaded_by_id, OLD.uploaded_at,
    OLD.approved_by_id, OLD.approved_at, OLD.locked_at, OLD.verify_token, OLD.checklist
  ) THEN
    RAISE EXCEPTION 'Approved revisions cannot be changed' USING ERRCODE = 'SF001';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER guard_revision BEFORE UPDATE OR DELETE ON "drawing_revisions"
  FOR EACH ROW EXECUTE FUNCTION sf_guard_revision();
--> statement-breakpoint
CREATE FUNCTION sf_guard_file() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.storage_key, NEW.sha256, NEW.size, NEW.name) IS DISTINCT FROM (OLD.storage_key, OLD.sha256, OLD.size, OLD.name)
     AND OLD.status = 'ready' AND NOT sf_maintenance() THEN
    RAISE EXCEPTION 'Stored files cannot be replaced' USING ERRCODE = 'SF001';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER guard_file BEFORE UPDATE ON "files" FOR EACH ROW EXECUTE FUNCTION sf_guard_file();
--> statement-breakpoint
CREATE FUNCTION sf_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF sf_maintenance() THEN RETURN coalesce(NEW, OLD); END IF;
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'SF001';
END $$;
--> statement-breakpoint
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON "audit_events" FOR EACH ROW EXECUTE FUNCTION sf_append_only();
--> statement-breakpoint
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON "transmittals" FOR EACH ROW EXECUTE FUNCTION sf_append_only();
--> statement-breakpoint
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON "transmittal_items" FOR EACH ROW EXECUTE FUNCTION sf_append_only();
--> statement-breakpoint
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON "approvals" FOR EACH ROW EXECUTE FUNCTION sf_append_only();
--> statement-breakpoint
-- Lines may only be added in the transaction that created the transmittal (issued_at = transaction start).
CREATE FUNCTION sf_guard_transmittal_line() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF sf_maintenance() OR EXISTS (SELECT 1 FROM transmittals t WHERE t.id = NEW.transmittal_id AND t.issued_at = now())
    THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'An issued transmittal cannot be changed' USING ERRCODE = 'SF001';
END $$;
--> statement-breakpoint
CREATE TRIGGER guard_line BEFORE INSERT ON "transmittal_items" FOR EACH ROW EXECUTE FUNCTION sf_guard_transmittal_line();
--> statement-breakpoint
CREATE TRIGGER guard_line BEFORE INSERT ON "transmittal_recipients" FOR EACH ROW EXECUTE FUNCTION sf_guard_transmittal_line();
