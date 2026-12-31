-- LOOPLOG module 4: confirming what arrived.

-- 1. One count after another ------------------------------------------------------
-- A new count never changes the old one: it names the count that it replaces. Each
-- count can be replaced once, and only one can be the first, so when two people
-- send at the same moment one of them is refused.

ALTER TABLE challan_confirmation ADD COLUMN replaces_id uuid;
CREATE UNIQUE INDEX challan_confirmation_company_id_challan_id_id_key ON challan_confirmation (company_id, challan_id, id);
CREATE UNIQUE INDEX challan_confirmation_company_id_challan_id_replaces_id_key
  ON challan_confirmation (company_id, challan_id, replaces_id) NULLS NOT DISTINCT;
ALTER TABLE challan_confirmation ADD CONSTRAINT challan_confirmation_company_id_challan_id_replaces_id_fkey
  FOREIGN KEY (company_id, challan_id, replaces_id) REFERENCES challan_confirmation (company_id, challan_id, id) ON DELETE RESTRICT ON UPDATE CASCADE;

-- As before, plus: a real date, the time from the database's clock, and the job
-- worker's own count is never replaced by one that staff recorded.
CREATE OR REPLACE FUNCTION check_confirmation() RETURNS trigger LANGUAGE plpgsql AS $$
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
    IF EXISTS (SELECT 1 FROM challan_confirmation f WHERE f.challan_id = NEW.challan_id AND f.source = 'JOB_WORKER') THEN
      RAISE EXCEPTION 'the job worker has already confirmed' USING ERRCODE = 'restrict_violation';
    END IF;
  END IF;
  IF NEW.received_date NOT BETWEEN c.challan_date AND (now() AT TIME ZONE 'Asia/Kolkata')::date THEN
    RAISE EXCEPTION 'goods arrive between the challan date and today' USING ERRCODE = 'check_violation';
  END IF;
  NEW.recorded_at := clock_timestamp();
  RETURN NEW;
END $$;

-- A count has every item. Checked when the transaction ends.
CREATE FUNCTION check_counted() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM challan_confirmation_line f WHERE f.confirmation_id = NEW.id)
     OR EXISTS (SELECT 1 FROM challan_line l JOIN challan_line_balance b ON b.challan_line_id = l.id
                 WHERE l.challan_id = NEW.challan_id AND b.sent <> 0
                   AND NOT EXISTS (SELECT 1 FROM challan_confirmation_line f WHERE f.confirmation_id = NEW.id AND f.challan_line_id = l.id)) THEN
    RAISE EXCEPTION 'a confirmation needs a quantity for every line' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER challan_confirmation_counted AFTER INSERT ON challan_confirmation DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_counted();

-- 2. Closing a dispute --------------------------------------------------------------

CREATE FUNCTION check_resolution() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM membership WHERE id = NEW.resolved_by AND company_id = NEW.company_id
                  AND user_id = app_user_id() AND disabled_at IS NULL AND role IN ('OWNER', 'STORE')) THEN
    RAISE EXCEPTION 'only signed-in staff can close a dispute' USING ERRCODE = 'insufficient_privilege';
  END IF;
  NEW.resolved_at := clock_timestamp();
  RETURN NEW;
END $$;
CREATE TRIGGER dispute_resolution_check BEFORE INSERT ON dispute_resolution FOR EACH ROW EXECUTE FUNCTION check_resolution();

-- 3. Cancelling ------------------------------------------------------------------------
-- "Cancelled" means that nothing went. It cannot be true while the newest count says that goods arrived.

CREATE FUNCTION guard_cancel() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM challan_confirmation f JOIN challan_confirmation_line l ON l.confirmation_id = f.id
              WHERE f.challan_id = OLD.id AND l.received_quantity > 0
                AND NOT EXISTS (SELECT 1 FROM challan_confirmation n WHERE n.replaces_id = f.id)) THEN
    RAISE EXCEPTION 'these goods were confirmed as received' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER challan_cancel BEFORE UPDATE ON challan FOR EACH ROW
  WHEN (OLD.status = 'ISSUED' AND NEW.status = 'CANCELLED') EXECUTE FUNCTION guard_cancel();

-- 4. Where each issued challan stands -----------------------------------------------------
-- WAITING  nobody confirmed yet
-- DIFFERS  the count is not what was sent, and staff have not closed it
-- RECOUNT  the sent quantity was corrected after the count, to a number nobody has confirmed
-- SETTLED  a difference that staff closed with a note
-- AGREED   the count is what was sent
-- It shows only what the person asking may see (security_invoker).

CREATE VIEW challan_arrival WITH (security_invoker = true) AS
SELECT c.id AS challan_id, latest.source,
       CASE WHEN c.dispute_status = 'DISPUTED' THEN 'DIFFERS'
            WHEN uncounted.found AND latest.id IS NULL THEN 'WAITING'
            WHEN uncounted.found THEN 'RECOUNT'
            WHEN latest.id IS NULL THEN NULL -- everything was corrected to 0
            WHEN c.dispute_status = 'RESOLVED' THEN 'SETTLED'
            ELSE 'AGREED' END AS state
  FROM challan c
  LEFT JOIN challan_confirmation latest ON latest.company_id = c.company_id AND latest.challan_id = c.id
    AND NOT EXISTS (SELECT 1 FROM challan_confirmation n
                     WHERE n.company_id = c.company_id AND n.challan_id = c.id AND n.replaces_id = latest.id)
 CROSS JOIN LATERAL (SELECT EXISTS (
        SELECT 1 FROM challan_line l JOIN challan_line_balance b ON b.challan_line_id = l.id
          LEFT JOIN challan_confirmation_line f ON f.challan_line_id = l.id AND f.confirmation_id = latest.id
         WHERE l.challan_id = c.id AND (b.sent <> 0 OR f.received_quantity <> 0)
           AND (f.id IS NULL OR b.sent NOT IN (f.sent_quantity, f.received_quantity))) AS found) uncounted
 WHERE c.status = 'ISSUED';
GRANT SELECT ON challan_arrival TO looplog_app;
