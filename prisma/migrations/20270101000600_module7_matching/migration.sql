-- LOOPLOG module 7: a person matches returned goods to challans.

-- 1. Rule-based score is the first choice ---------------------------------------------------
-- FIFO does not look at the challan number that the job worker wrote. The owner can change this.
-- Nobody could see or choose a method before this module, so no one's choice is replaced here.

ALTER TABLE company ALTER COLUMN suggestion_method SET DEFAULT 'RULE_SCORE';
ALTER TABLE company NO FORCE ROW LEVEL SECURITY;
UPDATE company SET suggestion_method = 'RULE_SCORE';
ALTER TABLE company FORCE ROW LEVEL SECURITY;

-- 2. What a person decided about a return line -------------------------------------------------

ALTER TABLE match_decision
  ADD COLUMN kept_quantity numeric(18,3), -- what had no challan when a person decided to keep it so
  ADD CONSTRAINT kept_has_quantity CHECK ((type = 'EXCESS_KEPT') = (kept_quantity IS NOT NULL)),
  ADD CONSTRAINT suggestion_has_run CHECK (type NOT IN ('ACCEPTED', 'CHANGED') OR match_run_id IS NOT NULL);
CREATE INDEX match_decision_company_id_receipt_line_id_idx ON match_decision (company_id, receipt_line_id);

CREATE FUNCTION check_match_run() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT is_signed_in_staff(NEW.created_by, NEW.company_id) THEN
    RAISE EXCEPTION 'only signed-in staff can match goods' USING ERRCODE = 'insufficient_privilege';
  END IF;
  NEW.created_at := now(); -- the time this transaction started; the checks below rely on it
  RETURN NEW;
END $$;
CREATE TRIGGER match_run_check BEFORE INSERT ON match_run FOR EACH ROW EXECUTE FUNCTION check_match_run();

-- The log stays as it was on that day: nothing is added to an earlier run.
CREATE FUNCTION check_match_suggestion() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM match_run WHERE id = NEW.match_run_id AND created_at = now()::timestamptz(3)) THEN
    RAISE EXCEPTION 'a saved run gets no new suggestions' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER match_suggestion_check BEFORE INSERT ON match_suggestion FOR EACH ROW EXECUTE FUNCTION check_match_suggestion();

CREATE FUNCTION check_match_decision() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE unmatched numeric;
BEGIN
  IF NOT is_signed_in_staff(NEW.decided_by, NEW.company_id) THEN
    RAISE EXCEPTION 'only signed-in staff can match goods' USING ERRCODE = 'insufficient_privilege';
  END IF;
  NEW.decided_at := now();
  IF NEW.match_run_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM match_run m JOIN receipt_line l ON l.id = NEW.receipt_line_id JOIN receipt r ON r.id = l.receipt_id
        WHERE m.id = NEW.match_run_id AND m.job_worker_id = r.job_worker_id AND m.created_at = now()::timestamptz(3)) THEN
    RAISE EXCEPTION 'the run is from another time or another job worker' USING ERRCODE = 'check_violation';
  END IF;
  -- The newest decision counts, so nobody may save one that looks older than it is.
  IF EXISTS (SELECT 1 FROM match_decision WHERE receipt_line_id = NEW.receipt_line_id AND decided_at > now()::timestamptz(3)) THEN
    RAISE EXCEPTION 'someone else decided at the same moment' USING ERRCODE = 'serialization_failure';
  END IF;
  SELECT equivalent - matched INTO unmatched FROM receipt_line_balance WHERE receipt_line_id = NEW.receipt_line_id;
  IF NEW.type = 'EXCESS_KEPT' AND coalesce(unmatched, 0) <= 0 THEN
    RAISE EXCEPTION 'nothing is left without a challan' USING ERRCODE = 'check_violation';
  END IF;
  NEW.kept_quantity := CASE WHEN NEW.type = 'EXCESS_KEPT' THEN unmatched END;
  RETURN NEW;
END $$;
CREATE TRIGGER match_decision_check BEFORE INSERT ON match_decision FOR EACH ROW EXECUTE FUNCTION check_match_decision();

-- What a person chose is saved whole, in one go. Later it can only be taken back, with a reason.
CREATE FUNCTION check_match_allocation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT is_signed_in_staff(NEW.created_by, NEW.company_id) THEN
    RAISE EXCEPTION 'only signed-in staff can match goods' USING ERRCODE = 'insufficient_privilege';
  END IF;
  NEW.created_at := now();
  IF NEW.reverses_id IS NULL AND NOT EXISTS (
       SELECT 1 FROM match_decision WHERE id = NEW.match_decision_id AND receipt_line_id = NEW.receipt_line_id
          AND decided_by = NEW.created_by AND decided_at = now()::timestamptz(3)) THEN
    RAISE EXCEPTION 'a match needs its own new decision' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER match_allocation_check BEFORE INSERT ON match_allocation FOR EACH ROW EXECUTE FUNCTION check_match_allocation();

-- Checked when the transaction ends, when the matches are there too.
CREATE FUNCTION check_decision_fits() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.type IN ('ACCEPTED', 'CHANGED', 'MANUAL')) <> EXISTS (
       SELECT 1 FROM match_allocation WHERE match_decision_id = NEW.id AND reverses_id IS NULL) THEN
    RAISE EXCEPTION 'the decision does not fit its matches' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER match_decision_fits AFTER INSERT ON match_decision DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_decision_fits();

-- 3. Returned goods that are not matched, or not fully ------------------------------------------
-- "kept": a person looked at exactly this quantity and explained why it has no challan. When the
-- quantity changes, or someone decides again, it needs a person once more.

CREATE VIEW open_return WITH (security_invoker = true) AS
SELECT b.receipt_line_id, r.job_worker_id, r.id AS receipt_id, r.received_date, b.equivalent - b.matched AS quantity,
       coalesce(latest.type = 'EXCESS_KEPT' AND latest.kept_quantity = b.equivalent - b.matched, false) AS kept,
       latest.note, latest.decided_at, latest.decided_by
  FROM receipt_line_balance b
  JOIN receipt_line l ON l.company_id = b.company_id AND l.id = b.receipt_line_id
  JOIN receipt r ON r.company_id = l.company_id AND r.id = l.receipt_id
  LEFT JOIN LATERAL (
       SELECT d.type, d.kept_quantity, d.note, d.decided_at, d.decided_by FROM match_decision d
        WHERE d.company_id = b.company_id AND d.receipt_line_id = b.receipt_line_id
        ORDER BY d.decided_at DESC, d.id DESC LIMIT 1) latest ON true
 WHERE b.matched < b.equivalent;
GRANT SELECT ON open_return TO looplog_app;
