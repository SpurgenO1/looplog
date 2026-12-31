-- LOOPLOG Phase 1 database guards (PostgreSQL 18).
-- These rules hold even if app code has a bug.
--
-- Two database roles:
--   looplog_owner  owns the tables, runs migrations only
--   looplog_app    used by the web app; no bypass of row security
--
-- At the start of every transaction the server sets, from the login session:
--   app.company_id, app.user_id, and app.job_worker_id (only for job workers)
-- Before login it may set app.login_phone, app.session_token_hash or
-- app.invite_token_hash to find exactly one row.

CREATE FUNCTION app_setting(name text) RETURNS text LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('app.' || name, true), '') $$;
CREATE FUNCTION app_company() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT app_setting('company_id')::uuid $$;
CREATE FUNCTION app_user_id() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT app_setting('user_id')::uuid $$;
CREATE FUNCTION app_job_worker() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT app_setting('job_worker_id')::uuid $$;

-- 1. Simple rules on single rows --------------------------------------------

ALTER TABLE challan_line_balance
  ADD CONSTRAINT sent_equals_parts CHECK (sent = good + scrap + rejected + process_loss + short + pending),
  ADD CONSTRAINT no_negative_parts CHECK (good >= 0 AND scrap >= 0 AND rejected >= 0 AND process_loss >= 0 AND short >= 0),
  ADD CONSTRAINT not_more_than_sent CHECK (pending >= 0);
ALTER TABLE receipt_line_balance
  ADD CONSTRAINT matched_within_received CHECK (matched >= 0 AND matched <= equivalent);
ALTER TABLE holder_balance
  ADD CONSTRAINT only_good_may_go_negative CHECK (condition = 'GOOD' OR quantity >= 0);
ALTER TABLE holder
  ADD CONSTRAINT holder_job_worker_link CHECK ((type = 'JOB_WORKER') = (job_worker_id IS NOT NULL));

ALTER TABLE challan_line ADD CONSTRAINT quantity_positive CHECK (quantity > 0);
ALTER TABLE receipt_line ADD CONSTRAINT received_positive
  CHECK (quantity > 0 AND equivalent_quantity > 0 AND stock_quantity > 0 AND conversion_factor > 0);
ALTER TABLE receipt_line ADD CONSTRAINT conversion_link
  CHECK ((conversion_method = 'STANDARD') = (conversion_id IS NOT NULL));
ALTER TABLE item_conversion ADD CONSTRAINT factor_positive CHECK (factor > 0);
ALTER TABLE unit ADD CONSTRAINT decimals_range CHECK (decimals BETWEEN 0 AND 3);
ALTER TABLE deadline_rule ADD CONSTRAINT months_positive CHECK (months IS NULL OR months > 0);
ALTER TABLE membership ADD CONSTRAINT job_worker_link CHECK ((role = 'JOB_WORKER') = (job_worker_id IS NOT NULL));
ALTER TABLE invite ADD CONSTRAINT invite_job_worker_link CHECK ((role = 'JOB_WORKER') = (job_worker_id IS NOT NULL));
ALTER TABLE challan ADD CONSTRAINT number_when_issued CHECK ((status = 'DRAFT') = (number IS NULL));
ALTER TABLE challan_confirmation ADD CONSTRAINT staff_needs_signed_photo
  CHECK ((source = 'STAFF') = (signed_attachment_id IS NOT NULL));
ALTER TABLE challan_confirmation_line ADD CONSTRAINT confirmed_not_negative CHECK (received_quantity >= 0);
ALTER TABLE dispute_resolution ADD CONSTRAINT resolution_note CHECK (btrim(note) <> '');
ALTER TABLE match_decision ADD CONSTRAINT excess_note CHECK (type <> 'EXCESS_KEPT' OR btrim(coalesce(note, '')) <> '');

ALTER TABLE stock_movement
  ADD CONSTRAINT movement_shape CHECK (
    (kind = 'DISPATCH' AND challan_line_id IS NOT NULL AND receipt_line_id IS NULL) OR
    (kind IN ('RECEIPT', 'LOSS') AND challan_line_id IS NULL AND receipt_line_id IS NOT NULL)),
  ADD CONSTRAINT movement_sign CHECK (
    (reverses_id IS NULL AND from_quantity > 0 AND to_quantity > 0) OR
    (reverses_id IS NOT NULL AND from_quantity < 0 AND to_quantity < 0 AND btrim(coalesce(reason, '')) <> '')),
  ADD CONSTRAINT movement_two_ends CHECK ((from_holder_id, from_condition) IS DISTINCT FROM (to_holder_id, to_condition)),
  ADD CONSTRAINT same_item_same_quantity CHECK (from_item_id <> to_item_id OR from_quantity = to_quantity);

ALTER TABLE match_allocation ADD CONSTRAINT allocation_sign CHECK (
  (reverses_id IS NULL AND quantity > 0) OR
  (reverses_id IS NOT NULL AND quantity < 0 AND btrim(coalesce(reason, '')) <> ''));

-- 2. Units and conversions --------------------------------------------------

CREATE FUNCTION check_decimals(q numeric, unit uuid) RETURNS void LANGUAGE plpgsql STABLE AS $$
DECLARE d int; c text;
BEGIN
  SELECT u.decimals, u.code INTO d, c FROM unit u WHERE u.id = unit;
  IF q <> round(q, d) THEN
    RAISE EXCEPTION '% allows only % decimal places', c, d USING ERRCODE = 'check_violation';
  END IF;
END $$;

-- An item's unit is the unit of every challan and balance it appears on.
CREATE FUNCTION guard_item_unit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM challan_line WHERE item_id = OLD.id)
     OR EXISTS (SELECT 1 FROM receipt_line WHERE OLD.id IN (source_item_id, received_item_id))
     OR EXISTS (SELECT 1 FROM item_conversion WHERE OLD.id IN (source_item_id, received_item_id)) THEN
    RAISE EXCEPTION 'the unit of an item cannot change once it is used' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER item_unit_guard BEFORE UPDATE ON item
  FOR EACH ROW WHEN (OLD.unit_id IS DISTINCT FROM NEW.unit_id) EXECUTE FUNCTION guard_item_unit();
-- The same for a unit's number of decimals.
CREATE FUNCTION guard_unit_decimals() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM challan_line WHERE unit_id = OLD.id) OR EXISTS (SELECT 1 FROM receipt_line WHERE received_unit_id = OLD.id) THEN
    RAISE EXCEPTION 'the decimals of a unit cannot be reduced once it is used' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER unit_decimals_guard BEFORE UPDATE ON unit
  FOR EACH ROW WHEN (NEW.decimals < OLD.decimals) EXECUTE FUNCTION guard_unit_decimals();

CREATE FUNCTION fill_conversion() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  SELECT coalesce(max(version), 0) + 1 INTO NEW.version FROM item_conversion
   WHERE (company_id, source_item_id, received_item_id, received_unit_id)
       = (NEW.company_id, NEW.source_item_id, NEW.received_item_id, NEW.received_unit_id);
  IF NEW.version > 1 AND btrim(coalesce(NEW.reason, '')) = '' THEN
    RAISE EXCEPTION 'changing a conversion needs a reason' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER item_conversion_fill BEFORE INSERT ON item_conversion
  FOR EACH ROW EXECUTE FUNCTION fill_conversion();

-- Works out and copies the conversion onto the return line.
CREATE FUNCTION fill_receipt_line() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE src_unit uuid; own_unit uuid; src_decimals int; std item_conversion;
BEGIN
  SELECT i.unit_id, u.decimals INTO src_unit, src_decimals FROM item i JOIN unit u ON u.id = i.unit_id WHERE i.id = NEW.source_item_id;
  SELECT unit_id INTO own_unit FROM item WHERE id = NEW.received_item_id;
  PERFORM check_decimals(NEW.quantity, NEW.received_unit_id);

  SELECT * INTO std FROM item_conversion
   WHERE (company_id, source_item_id, received_item_id, received_unit_id)
       = (NEW.company_id, NEW.source_item_id, NEW.received_item_id, NEW.received_unit_id)
   ORDER BY version DESC LIMIT 1;

  IF NEW.conversion_method = 'SAME_UNIT' THEN
    IF NEW.received_unit_id <> src_unit OR std.id IS NOT NULL THEN
      RAISE EXCEPTION 'this pair of items needs a conversion' USING ERRCODE = 'check_violation';
    END IF;
    NEW.conversion_factor := 1;
    NEW.equivalent_quantity := NEW.quantity;
  ELSIF NEW.conversion_method = 'STANDARD' THEN
    IF std.id IS NULL OR NEW.conversion_id IS DISTINCT FROM std.id THEN
      RAISE EXCEPTION 'not the current standard conversion' USING ERRCODE = 'check_violation';
    END IF;
    NEW.conversion_factor := std.factor;
    NEW.equivalent_quantity := round(NEW.quantity * std.factor, src_decimals);
  ELSE -- WEIGHED: the measured quantity is typed in
    IF NEW.equivalent_quantity IS NULL THEN
      RAISE EXCEPTION 'enter the weighed quantity' USING ERRCODE = 'check_violation';
    END IF;
    PERFORM check_decimals(NEW.equivalent_quantity, src_unit);
    NEW.conversion_factor := round(NEW.equivalent_quantity / NEW.quantity, 9);
  END IF;

  -- Stock is kept in the received item's own unit.
  IF NEW.received_unit_id = own_unit THEN NEW.stock_quantity := NEW.quantity;
  ELSIF NEW.received_item_id = NEW.source_item_id THEN NEW.stock_quantity := NEW.equivalent_quantity;
  ELSE RAISE EXCEPTION 'enter this item in its own unit' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER receipt_line_fill BEFORE INSERT ON receipt_line
  FOR EACH ROW EXECUTE FUNCTION fill_receipt_line();

-- 3. Holders ----------------------------------------------------------------

CREATE FUNCTION add_company_holders() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO holder (company_id, type, code) VALUES
    (NEW.id, 'STORE', 'MAIN'), (NEW.id, 'SUPPLIER', 'SUPPLIER'), (NEW.id, 'OPENING', 'OPENING'),
    (NEW.id, 'LOST', 'LOST'), (NEW.id, 'PROCESS_LOSS', 'PROCESS_LOSS');
  RETURN NEW;
END $$;
CREATE TRIGGER company_holders AFTER INSERT ON company FOR EACH ROW EXECUTE FUNCTION add_company_holders();

CREATE FUNCTION add_job_worker_holder() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO holder (company_id, type, code, job_worker_id) VALUES (NEW.company_id, 'JOB_WORKER', NEW.id::text, NEW.id);
  RETURN NEW;
END $$;
CREATE TRIGGER job_worker_holder AFTER INSERT ON job_worker FOR EACH ROW EXECUTE FUNCTION add_job_worker_holder();

-- 4. The movement ledger ----------------------------------------------------
-- The database works out both sides of a movement from the document, so app code
-- cannot get them wrong. The caller may choose only which own store is used.

CREATE FUNCTION fill_reversal() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o stock_movement;
BEGIN
  SELECT * INTO o FROM stock_movement WHERE id = NEW.reverses_id;
  IF o.id IS NULL OR o.reverses_id IS NOT NULL
     OR (o.company_id, o.kind) IS DISTINCT FROM (NEW.company_id, NEW.kind)
     OR (o.challan_line_id, o.receipt_line_id) IS DISTINCT FROM (NEW.challan_line_id, NEW.receipt_line_id)
     OR (NEW.from_quantity IS NOT NULL AND NEW.from_quantity <> -o.from_quantity) THEN
    RAISE EXCEPTION 'a reversal must exactly mirror one original movement' USING ERRCODE = 'check_violation';
  END IF;
  NEW.from_holder_id := o.from_holder_id; NEW.from_item_id := o.from_item_id;
  NEW.from_condition := o.from_condition; NEW.from_quantity := -o.from_quantity;
  NEW.to_holder_id := o.to_holder_id;     NEW.to_item_id := o.to_item_id;
  NEW.to_condition := o.to_condition;     NEW.to_quantity := -o.to_quantity;
  RETURN NEW;
END $$;
CREATE TRIGGER stock_movement_a_reversal BEFORE INSERT ON stock_movement
  FOR EACH ROW WHEN (NEW.reverses_id IS NOT NULL) EXECUTE FUNCTION fill_reversal();

CREATE FUNCTION own_store(company uuid, chosen uuid) RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE s uuid;
BEGIN
  SELECT id INTO s FROM holder WHERE company_id = company AND type = 'STORE'
     AND (id = chosen OR (chosen IS NULL AND code = 'MAIN'));
  IF s IS NULL THEN RAISE EXCEPTION 'choose one of your own stores' USING ERRCODE = 'check_violation'; END IF;
  RETURN s;
END $$;

CREATE FUNCTION fill_job_work_movement() RETURNS trigger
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
  IF r.id IS NULL OR (NEW.kind = 'LOSS') <> (r.outcome IN ('SHORT', 'PROCESS_LOSS')) THEN
    RAISE EXCEPTION 'movement does not fit the return line' USING ERRCODE = 'check_violation';
  END IF;
  NEW.from_holder_id := r.worker;  NEW.from_item_id := r.source_item_id;
  NEW.from_condition := 'GOOD';    NEW.from_quantity := r.equivalent_quantity;
  IF NEW.kind = 'RECEIPT' THEN
    NEW.to_holder_id := own_store(NEW.company_id, NEW.to_holder_id);
    NEW.to_item_id := r.received_item_id; NEW.to_quantity := r.stock_quantity;
    NEW.to_condition := r.outcome::text::"StockCondition";
  ELSE -- nothing arrived, so our store is never touched
    SELECT id INTO NEW.to_holder_id FROM holder
     WHERE company_id = NEW.company_id AND code = CASE r.outcome WHEN 'SHORT' THEN 'LOST' ELSE 'PROCESS_LOSS' END;
    NEW.to_item_id := r.source_item_id; NEW.to_quantity := r.equivalent_quantity; NEW.to_condition := 'GOOD';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER stock_movement_b_fill BEFORE INSERT ON stock_movement
  FOR EACH ROW WHEN (NEW.reverses_id IS NULL AND NEW.kind IN ('DISPATCH', 'RECEIPT', 'LOSS'))
  EXECUTE FUNCTION fill_job_work_movement();

-- Running totals. UPDATE takes a row lock, so two people saving at once are
-- handled one after the other, and the second fails if too little is left.
CREATE FUNCTION apply_holder_balance() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE e record; q numeric;
BEGIN
  -- Always lock in the same order, so two opposite movements cannot deadlock.
  FOR e IN SELECT * FROM (VALUES
      (NEW.from_holder_id, NEW.from_item_id, NEW.from_condition, -NEW.from_quantity),
      (NEW.to_holder_id, NEW.to_item_id, NEW.to_condition, NEW.to_quantity)) v(h, i, c, d) ORDER BY h, i, c LOOP
    UPDATE holder_balance SET quantity = quantity + e.d
     WHERE holder_id = e.h AND item_id = e.i AND condition = e.c RETURNING quantity INTO q;
    IF NOT FOUND THEN
      INSERT INTO holder_balance (company_id, holder_id, item_id, condition, quantity)
      VALUES (NEW.company_id, e.h, e.i, e.c, e.d)
      ON CONFLICT (holder_id, item_id, condition) DO UPDATE SET quantity = holder_balance.quantity + EXCLUDED.quantity
      RETURNING quantity INTO q;
    END IF;
    IF q < 0 AND e.d < 0 AND NOT (SELECT allow_negative FROM holder WHERE id = e.h) THEN
      RAISE EXCEPTION 'not enough stock at this place' USING ERRCODE = 'check_violation';
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
CREATE TRIGGER stock_movement_holder AFTER INSERT ON stock_movement
  FOR EACH ROW EXECUTE FUNCTION apply_holder_balance();

-- To correct a dispatch after goods came back: new row first, then the reversal.
CREATE FUNCTION apply_job_work_balance() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.kind = 'DISPATCH' THEN
    UPDATE challan_line_balance SET sent = sent + NEW.from_quantity, pending = pending + NEW.from_quantity
     WHERE challan_line_id = NEW.challan_line_id;
    IF NOT FOUND THEN
      INSERT INTO challan_line_balance (challan_line_id, company_id, sent, pending)
      VALUES (NEW.challan_line_id, NEW.company_id, NEW.from_quantity, NEW.from_quantity);
    END IF;
  ELSIF NEW.reverses_id IS NOT NULL THEN
    UPDATE receipt_line_balance SET equivalent = equivalent + NEW.from_quantity WHERE receipt_line_id = NEW.receipt_line_id;
  ELSE -- the primary key stops the same return line being posted twice
    INSERT INTO receipt_line_balance (receipt_line_id, company_id, equivalent)
    VALUES (NEW.receipt_line_id, NEW.company_id, NEW.from_quantity);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER stock_movement_job_work AFTER INSERT ON stock_movement
  FOR EACH ROW WHEN (NEW.kind IN ('DISPATCH', 'RECEIPT', 'LOSS')) EXECUTE FUNCTION apply_job_work_balance();

-- 5. Matching returns to challans -------------------------------------------

CREATE FUNCTION apply_allocation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE result text;
BEGIN
  IF NEW.reverses_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM match_allocation o WHERE o.id = NEW.reverses_id AND o.reverses_id IS NULL
       AND (o.match_decision_id, o.receipt_line_id, o.challan_line_id, -o.quantity)
         = (NEW.match_decision_id, NEW.receipt_line_id, NEW.challan_line_id, NEW.quantity)) THEN
    RAISE EXCEPTION 'a reversal must exactly mirror one original match' USING ERRCODE = 'check_violation';
  END IF;
  SELECT rl.outcome INTO result FROM challan_line cl
    JOIN challan c ON c.id = cl.challan_id
    JOIN receipt_line rl ON rl.id = NEW.receipt_line_id AND rl.source_item_id = cl.item_id
    JOIN receipt r ON r.id = rl.receipt_id AND r.job_worker_id = c.job_worker_id
   WHERE cl.id = NEW.challan_line_id AND c.status = 'ISSUED';
  IF result IS NULL THEN
    RAISE EXCEPTION 'return and challan must share item and job worker' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE challan_line_balance SET
    pending      = pending - NEW.quantity,
    good         = good         + CASE WHEN result = 'GOOD'         THEN NEW.quantity ELSE 0 END,
    scrap        = scrap        + CASE WHEN result = 'SCRAP'        THEN NEW.quantity ELSE 0 END,
    rejected     = rejected     + CASE WHEN result = 'REJECTED'     THEN NEW.quantity ELSE 0 END,
    process_loss = process_loss + CASE WHEN result = 'PROCESS_LOSS' THEN NEW.quantity ELSE 0 END,
    short        = short        + CASE WHEN result = 'SHORT'        THEN NEW.quantity ELSE 0 END
   WHERE challan_line_id = NEW.challan_line_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'nothing was sent on this challan line' USING ERRCODE = 'check_violation'; END IF;
  UPDATE receipt_line_balance SET matched = matched + NEW.quantity WHERE receipt_line_id = NEW.receipt_line_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'nothing was received on this return line' USING ERRCODE = 'check_violation'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER match_allocation_apply AFTER INSERT ON match_allocation
  FOR EACH ROW EXECUTE FUNCTION apply_allocation();

-- 6. Job worker confirmation ------------------------------------------------
-- The QR code only finds the challan. A confirmation needs a signed-in person.

CREATE FUNCTION check_confirmation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE m membership; c challan;
BEGIN
  SELECT * INTO m FROM membership WHERE id = NEW.recorded_by AND company_id = NEW.company_id
     AND user_id = app_user_id() AND disabled_at IS NULL;
  IF m.id IS NULL THEN RAISE EXCEPTION 'sign in before confirming' USING ERRCODE = 'insufficient_privilege'; END IF;
  SELECT * INTO c FROM challan WHERE id = NEW.challan_id;
  IF c.status IS DISTINCT FROM 'ISSUED' THEN
    RAISE EXCEPTION 'only an issued challan can be confirmed' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.source = 'JOB_WORKER' THEN
    IF m.role <> 'JOB_WORKER' OR m.job_worker_id <> c.job_worker_id THEN
      RAISE EXCEPTION 'only this job worker can confirm' USING ERRCODE = 'insufficient_privilege';
    END IF;
  ELSE
    IF m.role NOT IN ('OWNER', 'STORE') THEN
      RAISE EXCEPTION 'only staff can record a signed challan' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM attachment a WHERE a.id = NEW.signed_attachment_id
                    AND a.challan_id = NEW.challan_id AND a.kind = 'SIGNED_CHALLAN') THEN
      RAISE EXCEPTION 'upload a photo of the signed challan first' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER challan_confirmation_check BEFORE INSERT ON challan_confirmation
  FOR EACH ROW EXECUTE FUNCTION check_confirmation();

CREATE FUNCTION fill_confirmation_line() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE u uuid;
BEGIN
  SELECT b.sent, l.unit_id INTO NEW.sent_quantity, u FROM challan_line l
    JOIN challan_line_balance b ON b.challan_line_id = l.id
    JOIN challan_confirmation f ON f.id = NEW.confirmation_id AND f.challan_id = l.challan_id
   WHERE l.id = NEW.challan_line_id;
  IF u IS NULL THEN RAISE EXCEPTION 'this line is not on the challan' USING ERRCODE = 'check_violation'; END IF;
  PERFORM check_decimals(NEW.received_quantity, u);
  RETURN NEW;
END $$;
CREATE TRIGGER confirmation_line_fill BEFORE INSERT ON challan_confirmation_line
  FOR EACH ROW EXECUTE FUNCTION fill_confirmation_line();

CREATE FUNCTION mark_disputed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  UPDATE challan SET dispute_status = 'DISPUTED'
   WHERE id = (SELECT challan_id FROM challan_confirmation WHERE id = NEW.confirmation_id);
  RETURN NEW;
END $$;
CREATE TRIGGER confirmation_line_dispute AFTER INSERT ON challan_confirmation_line
  FOR EACH ROW WHEN (NEW.received_quantity <> NEW.sent_quantity) EXECUTE FUNCTION mark_disputed();

CREATE FUNCTION resolve_dispute() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  UPDATE challan SET dispute_status = 'RESOLVED' WHERE id = NEW.challan_id AND dispute_status = 'DISPUTED';
  IF NOT FOUND THEN RAISE EXCEPTION 'this challan is not disputed' USING ERRCODE = 'check_violation'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER dispute_resolution_apply AFTER INSERT ON dispute_resolution
  FOR EACH ROW EXECUTE FUNCTION resolve_dispute();

-- 7. What may not be changed ------------------------------------------------

CREATE FUNCTION refuse_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only: add a correcting entry instead', TG_TABLE_NAME
    USING ERRCODE = 'restrict_violation';
END $$;

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['stock_movement','match_allocation','audit_event','match_run','match_suggestion','match_decision',
                           'challan_confirmation','challan_confirmation_line','dispute_resolution','receipt','receipt_line',
                           'item_conversion','deadline_rule','reminder_log','attachment'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION refuse_change()', t||'_locked', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION refuse_change()', t||'_no_truncate', t);
  END LOOP;
END $$;

-- A challan can be edited only while it is a draft. After issue, a person can
-- change only the expected return date or move it to CANCELLED (both audited).
-- The dispute mark is set only by the triggers above.
CREATE FUNCTION guard_challan() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.dispute_status <> OLD.dispute_status AND pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'a dispute is changed only by a confirmation or a resolution' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.status = 'DRAFT' THEN RETURN COALESCE(NEW, OLD); END IF;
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
CREATE TRIGGER challan_guard BEFORE UPDATE OR DELETE ON challan FOR EACH ROW EXECUTE FUNCTION guard_challan();

CREATE FUNCTION guard_challan_line() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM challan WHERE id IN (OLD.challan_id, NEW.challan_id) AND status <> 'DRAFT') THEN
    RAISE EXCEPTION 'lines of an issued challan cannot be changed' USING ERRCODE = 'restrict_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  SELECT unit_id INTO NEW.unit_id FROM item WHERE id = NEW.item_id;
  PERFORM check_decimals(NEW.quantity, NEW.unit_id);
  RETURN NEW;
END $$;
CREATE TRIGGER challan_line_guard BEFORE INSERT OR UPDATE OR DELETE ON challan_line
  FOR EACH ROW EXECUTE FUNCTION guard_challan_line();

-- A used or cancelled invite is finished. Otherwise only those two dates may be set.
CREATE FUNCTION guard_invite() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.used_at IS NOT NULL OR OLD.revoked_at IS NOT NULL
     OR (NEW.used_at IS NOT NULL AND OLD.expires_at <= now())
     OR (to_jsonb(NEW) - 'used_at' - 'revoked_at') <> (to_jsonb(OLD) - 'used_at' - 'revoked_at') THEN
    RAISE EXCEPTION 'this invite is used, cancelled or expired' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER invite_guard BEFORE UPDATE ON invite FOR EACH ROW EXECUTE FUNCTION guard_invite();

-- 8. Permissions of the app role --------------------------------------------

GRANT USAGE ON SCHEMA public TO looplog_app;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO looplog_app;
GRANT DELETE ON session, login_throttle, challan, challan_line TO looplog_app; -- challans only while draft
REVOKE INSERT, UPDATE ON challan_line_balance, receipt_line_balance, holder_balance FROM looplog_app;
REVOKE UPDATE ON holder, stock_movement, match_allocation, audit_event, match_run, match_suggestion, match_decision,
  challan_confirmation, challan_confirmation_line, dispute_resolution, receipt, receipt_line,
  item_conversion, deadline_rule, reminder_log, attachment FROM looplog_app;
DO $$ BEGIN -- the migration history is not the app's business
  IF to_regclass('public._prisma_migrations') IS NOT NULL THEN REVOKE ALL ON _prisma_migrations FROM looplog_app; END IF;
END $$;

-- 9. Company separation -----------------------------------------------------
-- With nothing set, every query returns nothing.

DO $$ DECLARE t text; BEGIN
  FOR t IN SELECT table_name FROM information_schema.columns
            WHERE table_schema = 'public' AND column_name = 'company_id' LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY same_company ON %I USING (company_id = app_company()) WITH CHECK (company_id = app_company())', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['company','app_user','session'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
  END LOOP;
END $$;

CREATE POLICY own_company ON company USING (id = app_company()) WITH CHECK (id = app_company());

-- At login a person must see their own memberships before choosing a company.
CREATE POLICY own_memberships ON membership FOR SELECT USING (user_id = app_user_id());
CREATE POLICY my_companies ON company FOR SELECT USING (
  EXISTS (SELECT 1 FROM membership m WHERE m.company_id = company.id
           AND m.user_id = app_user_id() AND m.disabled_at IS NULL));
-- An invite can be opened only by someone holding its secret link.
CREATE POLICY invite_by_link ON invite FOR SELECT USING (token_hash = app_setting('invite_token_hash'));

-- People: myself, the phone number now logging in, and members of my company.
CREATE POLICY myself ON app_user USING (id = app_user_id()) WITH CHECK (id = app_user_id());
CREATE POLICY logging_in ON app_user FOR SELECT USING (phone = app_setting('login_phone'));
CREATE POLICY colleagues ON app_user FOR SELECT USING (
  EXISTS (SELECT 1 FROM membership m WHERE m.user_id = app_user.id AND m.company_id = app_company()));
CREATE POLICY my_sessions ON session USING (user_id = app_user_id()) WITH CHECK (user_id = app_user_id());
CREATE POLICY session_by_cookie ON session FOR SELECT USING (token_hash = app_setting('session_token_hash'));
-- Staff can see and end the sessions of their company, for example for a lost phone.
CREATE POLICY company_sessions_read ON session FOR SELECT USING (app_job_worker() IS NULL
  AND EXISTS (SELECT 1 FROM membership m WHERE m.id = active_membership_id AND m.company_id = app_company()));
CREATE POLICY company_sessions_end ON session FOR DELETE USING (app_job_worker() IS NULL
  AND EXISTS (SELECT 1 FROM membership m WHERE m.id = active_membership_id AND m.company_id = app_company()));

-- Job workers see only their own records. Restrictive policies are ANDed with
-- the company policy above.
CREATE POLICY jw_only ON job_worker AS RESTRICTIVE USING (app_job_worker() IS NULL OR id = app_job_worker());
CREATE POLICY jw_only ON membership AS RESTRICTIVE USING (app_job_worker() IS NULL OR user_id = app_user_id());
CREATE POLICY jw_only ON challan AS RESTRICTIVE USING (app_job_worker() IS NULL OR job_worker_id = app_job_worker());
CREATE POLICY jw_only ON receipt AS RESTRICTIVE USING (app_job_worker() IS NULL OR job_worker_id = app_job_worker());
-- These read challan and receipt, which are already filtered by the policies above.
CREATE POLICY jw_only ON challan_line AS RESTRICTIVE USING (app_job_worker() IS NULL
  OR EXISTS (SELECT 1 FROM challan c WHERE c.id = challan_id));
CREATE POLICY jw_only ON challan_line_balance AS RESTRICTIVE USING (app_job_worker() IS NULL
  OR EXISTS (SELECT 1 FROM challan_line l WHERE l.id = challan_line_id));
CREATE POLICY jw_only ON challan_confirmation AS RESTRICTIVE USING (app_job_worker() IS NULL
  OR EXISTS (SELECT 1 FROM challan c WHERE c.id = challan_id));
CREATE POLICY jw_only ON challan_confirmation_line AS RESTRICTIVE USING (app_job_worker() IS NULL
  OR EXISTS (SELECT 1 FROM challan_line l WHERE l.id = challan_line_id));
CREATE POLICY jw_only ON receipt_line AS RESTRICTIVE USING (app_job_worker() IS NULL
  OR EXISTS (SELECT 1 FROM receipt r WHERE r.id = receipt_id));
CREATE POLICY jw_only ON receipt_line_balance AS RESTRICTIVE USING (app_job_worker() IS NULL
  OR EXISTS (SELECT 1 FROM receipt_line l WHERE l.id = receipt_line_id));
CREATE POLICY jw_only ON attachment AS RESTRICTIVE USING (app_job_worker() IS NULL
  OR EXISTS (SELECT 1 FROM challan c WHERE c.id = challan_id)
  OR EXISTS (SELECT 1 FROM receipt r WHERE r.id = receipt_id));
CREATE POLICY jw_only ON item AS RESTRICTIVE USING (app_job_worker() IS NULL
  OR EXISTS (SELECT 1 FROM challan_line l WHERE l.item_id = item.id)
  OR EXISTS (SELECT 1 FROM receipt_line l WHERE l.received_item_id = item.id));
-- Tables a job worker never needs to read.
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['stock_movement','match_allocation','match_run','match_suggestion','match_decision','reminder_log',
                           'import_batch','invite','challan_series','holder','holder_balance','item_conversion',
                           'dispute_resolution','deadline_rule'] LOOP
    EXECUTE format('CREATE POLICY jw_none ON %I AS RESTRICTIVE USING (app_job_worker() IS NULL)', t);
  END LOOP;
END $$;
-- A job worker's own confirmation must still be audited, so they may add but not read.
CREATE POLICY jw_no_read ON audit_event AS RESTRICTIVE FOR SELECT USING (app_job_worker() IS NULL);
