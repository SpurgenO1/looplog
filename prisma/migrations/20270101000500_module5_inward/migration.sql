-- LOOPLOG module 5: inward entry and corrections.

-- 1. Scrap that the job worker keeps ------------------------------------------------
-- It counts as scrap, so it is not pending or short, but it never enters our store:
-- it moves from the job worker's goods to the same job worker's scrap.

ALTER TABLE job_worker ADD COLUMN keeps_scrap boolean NOT NULL DEFAULT false;
ALTER TABLE receipt_line
  ADD COLUMN kept_by_worker boolean NOT NULL DEFAULT false,
  ADD COLUMN agreed_value numeric(18,2),
  ADD COLUMN note text,
  ADD CONSTRAINT only_scrap_is_kept CHECK (NOT kept_by_worker OR outcome = 'SCRAP'),
  ADD CONSTRAINT value_of_kept_scrap CHECK (agreed_value IS NULL OR (kept_by_worker AND agreed_value > 0)),
  -- Nothing came back, so there is no other item to name.
  ADD CONSTRAINT missing_is_what_was_sent CHECK (outcome NOT IN ('SHORT', 'PROCESS_LOSS') OR received_item_id = source_item_id);

ALTER TABLE stock_movement DROP CONSTRAINT movement_shape;
ALTER TABLE stock_movement ADD CONSTRAINT movement_shape CHECK (
  (kind = 'DISPATCH' AND challan_line_id IS NOT NULL AND receipt_line_id IS NULL) OR
  (kind IN ('RECEIPT', 'LOSS', 'SCRAP_KEPT') AND challan_line_id IS NULL AND receipt_line_id IS NOT NULL));

-- As before, plus kept scrap. The return line decides the kind; a caller cannot mix them up.
CREATE OR REPLACE FUNCTION fill_job_work_movement() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE c record; r record;
BEGIN
  IF NEW.kind = 'DISPATCH' THEN
    SELECT l.item_id, l.quantity, l.unit_id, ch.source, ch.status, h.id AS worker INTO c
      FROM challan_line l JOIN challan ch ON ch.id = l.challan_id
      JOIN holder h ON h.company_id = ch.company_id AND h.job_worker_id = ch.job_worker_id
     WHERE l.id = NEW.challan_line_id AND l.company_id = NEW.company_id;
    IF c.status IS DISTINCT FROM 'ISSUED' THEN
      RAISE EXCEPTION 'issue the challan first' USING ERRCODE = 'check_violation';
    END IF;
    NEW.from_quantity := coalesce(NEW.from_quantity, c.quantity);
    PERFORM check_decimals(NEW.from_quantity, c.unit_id);
    IF NEW.from_quantity <> c.quantity AND btrim(coalesce(NEW.reason, '')) = '' THEN
      RAISE EXCEPTION 'a quantity different from the challan needs a reason' USING ERRCODE = 'check_violation';
    END IF;
    IF c.source = 'STORE' THEN NEW.from_holder_id := own_store(NEW.company_id, NEW.from_holder_id);
    ELSE SELECT id INTO NEW.from_holder_id FROM holder WHERE company_id = NEW.company_id AND code = c.source::text;
    END IF;
    NEW.from_item_id := c.item_id; NEW.from_condition := 'GOOD';
    NEW.to_holder_id := c.worker;  NEW.to_item_id := c.item_id;
    NEW.to_condition := 'GOOD';    NEW.to_quantity := NEW.from_quantity;
    RETURN NEW;
  END IF;

  SELECT l.*, h.id AS worker INTO r FROM receipt_line l JOIN receipt rc ON rc.id = l.receipt_id
    JOIN holder h ON h.company_id = rc.company_id AND h.job_worker_id = rc.job_worker_id
   WHERE l.id = NEW.receipt_line_id AND l.company_id = NEW.company_id;
  IF r.id IS NULL OR NEW.kind::text <> (CASE WHEN r.outcome IN ('SHORT', 'PROCESS_LOSS') THEN 'LOSS'
                                             WHEN r.kept_by_worker THEN 'SCRAP_KEPT' ELSE 'RECEIPT' END) THEN
    RAISE EXCEPTION 'movement does not fit the return line' USING ERRCODE = 'check_violation';
  END IF;
  NEW.from_holder_id := r.worker;  NEW.from_item_id := r.source_item_id;
  NEW.from_condition := 'GOOD';    NEW.from_quantity := r.equivalent_quantity;
  IF NEW.kind = 'RECEIPT' THEN
    NEW.to_holder_id := own_store(NEW.company_id, NEW.to_holder_id);
    NEW.to_item_id := r.received_item_id; NEW.to_quantity := r.stock_quantity;
    NEW.to_condition := r.outcome::text::"StockCondition";
  ELSIF NEW.kind = 'SCRAP_KEPT' THEN -- it stays with the job worker, so our store is never touched
    NEW.to_holder_id := r.worker;
    NEW.to_item_id := r.received_item_id; NEW.to_quantity := r.stock_quantity;
    NEW.to_condition := 'SCRAP';
  ELSE -- nothing arrived, so our store is never touched
    SELECT id INTO NEW.to_holder_id FROM holder
     WHERE company_id = NEW.company_id AND code = CASE r.outcome WHEN 'SHORT' THEN 'LOST' ELSE 'PROCESS_LOSS' END;
    NEW.to_item_id := r.source_item_id; NEW.to_quantity := r.equivalent_quantity; NEW.to_condition := 'GOOD';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER stock_movement_b_fill ON stock_movement;
CREATE TRIGGER stock_movement_b_fill BEFORE INSERT ON stock_movement
  FOR EACH ROW WHEN (NEW.reverses_id IS NULL AND NEW.kind IN ('DISPATCH', 'RECEIPT', 'LOSS', 'SCRAP_KEPT'))
  EXECUTE FUNCTION fill_job_work_movement();
DROP TRIGGER stock_movement_job_work ON stock_movement;
CREATE TRIGGER stock_movement_job_work AFTER INSERT ON stock_movement
  FOR EACH ROW WHEN (NEW.kind IN ('DISPATCH', 'RECEIPT', 'LOSS', 'SCRAP_KEPT')) EXECUTE FUNCTION apply_job_work_balance();

-- 2. Who may enter, and when -------------------------------------------------------------

-- The person of this row is the one who is signed in, and is an owner or a store person.
CREATE FUNCTION is_signed_in_staff(member uuid, company uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM membership WHERE id = member AND company_id = company
                  AND user_id = app_user_id() AND disabled_at IS NULL AND role IN ('OWNER', 'STORE'))
$$;

-- For every kind of movement: issuing, returns, and taking back.
CREATE FUNCTION check_movement_by_staff() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT is_signed_in_staff(NEW.created_by, NEW.company_id) THEN
    RAISE EXCEPTION 'only signed-in staff can move stock' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER stock_movement_0_staff BEFORE INSERT ON stock_movement FOR EACH ROW EXECUTE FUNCTION check_movement_by_staff();

CREATE FUNCTION check_receipt() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT is_signed_in_staff(NEW.created_by, NEW.company_id) THEN
    RAISE EXCEPTION 'only signed-in staff can enter returned goods' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW.received_date > (now() AT TIME ZONE 'Asia/Kolkata')::date THEN
    RAISE EXCEPTION 'goods cannot come back after today' USING ERRCODE = 'check_violation';
  END IF;
  NEW.created_at := now(); -- the time this transaction started; check_receipt_line relies on it
  RETURN NEW;
END $$;
CREATE TRIGGER receipt_check BEFORE INSERT ON receipt FOR EACH ROW EXECUTE FUNCTION check_receipt();

-- An entry is saved whole. Later it changes only by corrections: the old line is
-- taken back in the ledger first, and then a new line names the one it replaces.
CREATE FUNCTION check_receipt_line() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.replaces_line_id IS NULL THEN
    IF NOT EXISTS (SELECT 1 FROM receipt WHERE id = NEW.receipt_id AND created_at = now()::timestamptz(3)) THEN
      RAISE EXCEPTION 'a saved entry gets no new lines' USING ERRCODE = 'restrict_violation';
    END IF;
  ELSIF NOT EXISTS (SELECT 1 FROM receipt_line o JOIN receipt_line_balance b ON b.receipt_line_id = o.id
                     WHERE o.id = NEW.replaces_line_id AND o.receipt_id = NEW.receipt_id AND b.equivalent = 0) THEN
    RAISE EXCEPTION 'take back the old line first' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER receipt_line_check BEFORE INSERT ON receipt_line FOR EACH ROW EXECUTE FUNCTION check_receipt_line();

-- 3. An entry and its stock movements belong together. Checked when the transaction ends. ----

CREATE FUNCTION check_receipt_has_lines() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM receipt_line WHERE receipt_id = NEW.id) THEN
    RAISE EXCEPTION 'an inward entry needs at least one line' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER receipt_has_lines AFTER INSERT ON receipt DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_receipt_has_lines();

CREATE FUNCTION check_receipt_line_posted() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM receipt_line_balance WHERE receipt_line_id = NEW.id) THEN
    RAISE EXCEPTION 'every line of an inward entry needs a stock movement' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER receipt_line_posted AFTER INSERT ON receipt_line DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_receipt_line_posted();

-- 4. A job worker reads their own entries, and adds none -------------------------------------

CREATE POLICY staff_enter ON receipt AS RESTRICTIVE FOR INSERT WITH CHECK (app_job_worker() IS NULL);
CREATE POLICY staff_enter ON receipt_line AS RESTRICTIVE FOR INSERT WITH CHECK (app_job_worker() IS NULL);

-- As before, plus the item that a return used up, so that its name can be shown.
DROP POLICY jw_only ON item;
CREATE POLICY jw_only ON item AS RESTRICTIVE USING (app_job_worker() IS NULL
  OR EXISTS (SELECT 1 FROM challan_line l WHERE l.item_id = item.id)
  OR EXISTS (SELECT 1 FROM receipt_line l WHERE item.id IN (l.received_item_id, l.source_item_id)));
