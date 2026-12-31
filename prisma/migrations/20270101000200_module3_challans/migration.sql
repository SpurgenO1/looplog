-- LOOPLOG module 3: outward challans.

-- 1. An issued challan keeps what was printed --------------------------------
-- Items, firms and our own address can change later. The paper does not.

ALTER TABLE challan
  ADD COLUMN from_name text, ADD COLUMN from_address text, ADD COLUMN from_state_code varchar(2), ADD COLUMN from_gstin varchar(15),
  ADD COLUMN to_name text, ADD COLUMN to_address text, ADD COLUMN to_state_code varchar(2), ADD COLUMN to_gstin varchar(15),
  ADD CONSTRAINT parties_when_issued CHECK (status = 'DRAFT' OR (from_name IS NOT NULL AND from_address IS NOT NULL AND to_name IS NOT NULL)),
  ADD CONSTRAINT return_after_sending CHECK (expected_return_date >= challan_date);
ALTER TABLE challan_line
  ADD COLUMN item_code text NOT NULL, ADD COLUMN item_name text NOT NULL, ADD COLUMN item_name_ta text, ADD COLUMN unit_code text NOT NULL,
  ADD COLUMN process_name text NOT NULL, ADD COLUMN process_name_ta text,
  ADD CONSTRAINT value_positive CHECK (taxable_value > 0);

-- As before, plus the copies. They are filled when a line is saved, and once more on issue.
CREATE OR REPLACE FUNCTION guard_challan_line() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM challan WHERE id IN (OLD.challan_id, NEW.challan_id) AND status <> 'DRAFT') THEN
    RAISE EXCEPTION 'lines of an issued challan cannot be changed' USING ERRCODE = 'restrict_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  SELECT i.unit_id, i.code, i.name, i.name_ta, i.hsn, i.goods_class, u.code
    INTO NEW.unit_id, NEW.item_code, NEW.item_name, NEW.item_name_ta, NEW.hsn, NEW.goods_class, NEW.unit_code
    FROM item i JOIN unit u ON u.id = i.unit_id WHERE i.id = NEW.item_id;
  SELECT p.name, p.name_ta INTO NEW.process_name, NEW.process_name_ta FROM process p WHERE p.id = NEW.process_id;
  PERFORM check_decimals(NEW.quantity, NEW.unit_id);
  RETURN NEW;
END $$;

-- 2. Issuing ------------------------------------------------------------------
-- As before, plus: at least one line, the copies, and the time from the database's clock.

CREATE OR REPLACE FUNCTION guard_challan() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.dispute_status <> OLD.dispute_status AND pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'a dispute is changed only by a confirmation or a resolution' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.status = 'DRAFT' THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    IF NEW.status = 'CANCELLED' THEN
      RAISE EXCEPTION 'a draft is deleted, not cancelled' USING ERRCODE = 'restrict_violation';
    END IF;
    IF NEW.status = 'ISSUED' THEN
      UPDATE challan_line SET quantity = quantity WHERE challan_id = OLD.id;
      IF NOT FOUND THEN RAISE EXCEPTION 'a challan needs at least one line' USING ERRCODE = 'check_violation'; END IF;
      SELECT name, address, state_code, gstin INTO NEW.from_name, NEW.from_address, NEW.from_state_code, NEW.from_gstin
        FROM company WHERE id = NEW.company_id;
      SELECT name, address, state_code, gstin INTO NEW.to_name, NEW.to_address, NEW.to_state_code, NEW.to_gstin
        FROM job_worker WHERE id = NEW.job_worker_id;
      NEW.issued_at := now();
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'an issued challan cannot be deleted' USING ERRCODE = 'restrict_violation'; END IF;
  IF NEW.status = 'DRAFT' OR (OLD.status = 'CANCELLED' AND NEW.status <> 'CANCELLED')
     OR (to_jsonb(NEW) - 'status' - 'expected_return_date' - 'dispute_status')
     <> (to_jsonb(OLD) - 'status' - 'expected_return_date' - 'dispute_status') THEN
    RAISE EXCEPTION 'an issued challan cannot be edited' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.status = 'ISSUED' AND NEW.status = 'CANCELLED' AND EXISTS (
       SELECT 1 FROM challan_line_balance b JOIN challan_line l ON l.id = b.challan_line_id
        WHERE l.challan_id = OLD.id AND b.sent <> 0) THEN
    RAISE EXCEPTION 'reverse the dispatch before cancelling' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;

-- Issuing and moving the stock belong together. Checked when the transaction ends.
CREATE FUNCTION check_dispatched() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM challan_line l WHERE l.challan_id = NEW.id
              AND NOT EXISTS (SELECT 1 FROM stock_movement m WHERE m.challan_line_id = l.id)) THEN
    RAISE EXCEPTION 'every line of an issued challan needs a stock movement' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER challan_dispatched AFTER UPDATE ON challan DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (OLD.status = 'DRAFT' AND NEW.status = 'ISSUED') EXECUTE FUNCTION check_dispatched();

-- 3. Photos --------------------------------------------------------------------
-- A photo can be removed while the challan is a draft. After issue it stays.

DROP TRIGGER attachment_locked ON attachment;
CREATE FUNCTION guard_attachment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND EXISTS (SELECT 1 FROM challan WHERE id = OLD.challan_id AND status = 'DRAFT') THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'attachment is append-only: add a correcting entry instead' USING ERRCODE = 'restrict_violation';
END $$;
CREATE TRIGGER attachment_locked BEFORE UPDATE OR DELETE ON attachment FOR EACH ROW EXECUTE FUNCTION guard_attachment();
GRANT DELETE ON attachment TO looplog_app;
ALTER TABLE attachment ADD CONSTRAINT photo_size CHECK (size_bytes > 0);

-- 4. A job worker never sees a draft ----------------------------------------------

DROP POLICY jw_only ON challan;
CREATE POLICY jw_only ON challan AS RESTRICTIVE
  USING (app_job_worker() IS NULL OR (job_worker_id = app_job_worker() AND status <> 'DRAFT'));
