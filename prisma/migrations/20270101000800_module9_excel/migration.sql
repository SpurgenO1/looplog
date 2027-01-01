-- LOOPLOG module 9: Excel import, reports and the research file.

-- 1. Imports ------------------------------------------------------------------------------
-- One row for each file that was added. It is never changed, so the same file cannot be added twice.

ALTER TABLE import_batch
  ADD CONSTRAINT import_kind CHECK (kind IN ('items', 'job_workers', 'open_challans')),
  ADD CONSTRAINT import_hash CHECK (file_sha256 ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT import_rows CHECK (row_count > 0);

CREATE FUNCTION check_import() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT is_signed_in_staff(NEW.created_by, NEW.company_id) THEN
    RAISE EXCEPTION 'only signed-in staff can import' USING ERRCODE = 'insufficient_privilege';
  END IF;
  NEW.created_at := now();
  RETURN NEW;
END $$;
CREATE TRIGGER import_batch_check BEFORE INSERT ON import_batch FOR EACH ROW EXECUTE FUNCTION check_import();
CREATE TRIGGER import_batch_locked BEFORE UPDATE OR DELETE ON import_batch FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER import_batch_no_truncate BEFORE TRUNCATE ON import_batch FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();
REVOKE UPDATE ON import_batch FROM looplog_app;

-- PostgreSQL plans its work by what it knows about the size of each table, and looks at that only now and then. Right
-- after a big import it still thinks that the tables are almost empty, and the home page would take many seconds.
-- The app calls this at the end of an import. It changes no data.
CREATE FUNCTION learn_table_sizes() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  ANALYZE item, job_worker, holder, challan, challan_line, challan_line_balance, stock_movement, holder_balance;
END $$;

-- 2. Goods that were out before LOOPLOG -----------------------------------------------------
-- Such a challan is on the old paper. Its goods come from the OPENING place, not from our store, and nobody
-- is asked to count them again. So it has no state of arrival.

CREATE OR REPLACE VIEW challan_arrival WITH (security_invoker = true) AS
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
 WHERE c.status = 'ISSUED' AND c.source <> 'OPENING';

CREATE FUNCTION refuse_opening_count() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM challan WHERE id = NEW.challan_id AND source = 'OPENING') THEN
    RAISE EXCEPTION 'goods from before LOOPLOG are not confirmed' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER challan_confirmation_opening BEFORE INSERT ON challan_confirmation FOR EACH ROW EXECUTE FUNCTION refuse_opening_count();

-- 3. The last day to return, also for goods that are back ---------------------------------------
-- The accountant needs it for goods that came back too late. "goods_out" (module 8) now reads it from here.

CREATE VIEW goods_limit WITH (security_invoker = true) AS
SELECT c.company_id, c.id AS challan_id, l.id AS challan_line_id, counted.limit_from,
       c.source = 'SUPPLIER' AND latest.received_date IS NULL AS not_confirmed,
       last_day_to_return(counted.limit_from, rule.months) AS last_day, rule.alert_days_before
  FROM challan c
  JOIN challan_line l ON l.company_id = c.company_id AND l.challan_id = c.id
  LEFT JOIN challan_confirmation latest ON c.source = 'SUPPLIER' AND latest.company_id = c.company_id AND latest.challan_id = c.id
    AND NOT EXISTS (SELECT 1 FROM challan_confirmation n
                     WHERE n.company_id = c.company_id AND n.challan_id = c.id AND n.replaces_id = latest.id)
 CROSS JOIN LATERAL (SELECT coalesce(latest.received_date, c.challan_date) AS limit_from) counted
  LEFT JOIN LATERAL (
       SELECT d.months, d.alert_days_before FROM deadline_rule d
        WHERE d.company_id = c.company_id AND d.goods_class = l.goods_class AND d.effective_from <= counted.limit_from
        ORDER BY d.effective_from DESC, d.created_at DESC, d.id DESC LIMIT 1) rule ON true
 WHERE c.status = 'ISSUED';

CREATE OR REPLACE VIEW goods_out WITH (security_invoker = true) AS
SELECT c.company_id, c.job_worker_id, c.id AS challan_id, c.number, l.id AS challan_line_id, l.line_no, l.item_id, b.pending,
       c.challan_date, c.expected_return_date, india_today() - c.challan_date AS age,
       CASE WHEN c.expected_return_date < india_today() THEN india_today() - c.expected_return_date END AS late_days,
       ending.limit_from, ending.not_confirmed, ending.last_day, ending.last_day - india_today() AS days_left,
       CASE WHEN ending.last_day < india_today() THEN 'PASSED'
            WHEN ending.last_day - india_today() <= ending.alert_days_before[1] THEN 'NEAR' END AS limit_state,
       greatest(CASE WHEN c.expected_return_date < india_today() THEN c.expected_return_date + 1 END,
                CASE WHEN ending.last_day < india_today() THEN ending.last_day + 1 END,
                (SELECT max(ending.last_day - d) FROM unnest(ending.alert_days_before) d WHERE ending.last_day - d <= india_today())) AS alert_since
  FROM challan_line_balance b
  JOIN challan_line l ON l.company_id = b.company_id AND l.id = b.challan_line_id
  JOIN challan c ON c.company_id = l.company_id AND c.id = l.challan_id AND c.status = 'ISSUED'
  JOIN goods_limit ending ON ending.challan_line_id = l.id
 WHERE b.pending > 0;

GRANT SELECT ON goods_limit TO looplog_app;

-- 4. Permission for the research file -----------------------------------------------------------
-- Off until an owner turns it on. The database writes who did it and when.

CREATE FUNCTION check_consent() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.research_consent_at IS NOT NULL OR NEW.research_consent_by IS NOT NULL THEN
      RAISE EXCEPTION 'a new company has not agreed to research' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.research_consent_at IS NULL THEN
    NEW.research_consent_by := NULL;
  ELSE
    NEW.research_consent_at := now();
  END IF;
  IF NOT EXISTS (SELECT 1 FROM membership WHERE company_id = NEW.id AND user_id = app_user_id() AND disabled_at IS NULL AND role = 'OWNER'
                  AND (NEW.research_consent_at IS NULL OR id = NEW.research_consent_by)) THEN
    RAISE EXCEPTION 'only a signed-in owner can decide about research' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER company_no_consent BEFORE INSERT ON company FOR EACH ROW EXECUTE FUNCTION check_consent();
CREATE TRIGGER company_consent BEFORE UPDATE ON company FOR EACH ROW
  WHEN ((OLD.research_consent_at, OLD.research_consent_by) IS DISTINCT FROM (NEW.research_consent_at, NEW.research_consent_by))
  EXECUTE FUNCTION check_consent();
