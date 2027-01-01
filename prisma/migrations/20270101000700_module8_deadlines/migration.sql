-- LOOPLOG module 8: what is still out, for how long, and by when it must come back.

-- 1. Goods kept without a challan ---------------------------------------------------------
-- They belong to no challan, so they must not make other goods of the job worker look returned.
-- The number stands beside the balance because a job worker may not read the decisions.

ALTER TABLE receipt_line_balance ADD COLUMN kept numeric(18,3) NOT NULL DEFAULT 0;
ALTER TABLE receipt_line_balance NO FORCE ROW LEVEL SECURITY;
ALTER TABLE match_decision NO FORCE ROW LEVEL SECURITY;
UPDATE receipt_line_balance b SET kept = latest.kept_quantity
  FROM (SELECT DISTINCT ON (receipt_line_id) receipt_line_id, kept_quantity FROM match_decision ORDER BY receipt_line_id, decided_at DESC, id DESC) latest
 WHERE latest.receipt_line_id = b.receipt_line_id AND latest.kept_quantity = b.equivalent - b.matched;
ALTER TABLE match_decision FORCE ROW LEVEL SECURITY;
ALTER TABLE receipt_line_balance FORCE ROW LEVEL SECURITY;
ALTER TABLE receipt_line_balance ADD CONSTRAINT kept_is_all_that_is_left CHECK (kept IN (0, equivalent - matched));

-- A person looked at one quantity only. When it changes, it waits for a person again.
CREATE FUNCTION forget_kept() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.kept := 0;
  RETURN NEW;
END $$;
CREATE TRIGGER receipt_line_balance_kept BEFORE UPDATE ON receipt_line_balance FOR EACH ROW
  WHEN ((OLD.equivalent, OLD.matched) IS DISTINCT FROM (NEW.equivalent, NEW.matched)) EXECUTE FUNCTION forget_kept();

CREATE FUNCTION apply_decision() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  UPDATE receipt_line_balance SET kept = coalesce(NEW.kept_quantity, 0)
   WHERE receipt_line_id = NEW.receipt_line_id AND kept <> coalesce(NEW.kept_quantity, 0);
  RETURN NULL;
END $$;
CREATE TRIGGER match_decision_apply AFTER INSERT ON match_decision FOR EACH ROW EXECUTE FUNCTION apply_decision();

CREATE OR REPLACE VIEW open_return WITH (security_invoker = true) AS
SELECT b.receipt_line_id, r.job_worker_id, r.id AS receipt_id, r.received_date, b.equivalent - b.matched AS quantity,
       b.kept > 0 AS kept, latest.note, latest.decided_at, latest.decided_by
  FROM receipt_line_balance b
  JOIN receipt_line l ON l.company_id = b.company_id AND l.id = b.receipt_line_id
  JOIN receipt r ON r.company_id = l.company_id AND r.id = l.receipt_id
  LEFT JOIN LATERAL (
       SELECT d.note, d.decided_at, d.decided_by FROM match_decision d
        WHERE d.company_id = b.company_id AND d.receipt_line_id = b.receipt_line_id
        ORDER BY d.decided_at DESC, d.id DESC LIMIT 1) latest ON true
 WHERE b.matched < b.equivalent;

-- 2. Return limits that the owner can change ------------------------------------------------
-- A change is a new row. Goods follow the row with the latest day that is not after the day they were sent.
-- Of two rows with the same day, the one saved last counts.

CREATE FUNCTION is_signed_in_owner(member uuid, company uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM membership WHERE id = member AND company_id = company
                  AND user_id = app_user_id() AND disabled_at IS NULL AND role = 'OWNER')
$$;
-- Such as {60,30,7}: the largest first, each once.
CREATE FUNCTION good_alert_days(days integer[]) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT cardinality(days) BETWEEN 1 AND 5
     AND days = (SELECT array_agg(DISTINCT d ORDER BY d DESC) FROM unnest(days) d WHERE d BETWEEN 1 AND 365)
$$;
ALTER TABLE deadline_rule
  ADD CONSTRAINT months_limit CHECK (months <= 120),
  ADD CONSTRAINT alert_days_good CHECK (coalesce(good_alert_days(alert_days_before), false));

CREATE FUNCTION check_deadline_rule() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT is_signed_in_owner(NEW.created_by, NEW.company_id) THEN
    RAISE EXCEPTION 'only a signed-in owner can change a return limit' USING ERRCODE = 'insufficient_privilege';
  END IF;
  NEW.created_at := clock_timestamp(); -- the newest row counts, so nobody may choose this time
  RETURN NEW;
END $$;
CREATE TRIGGER deadline_rule_check BEFORE INSERT ON deadline_rule FOR EACH ROW EXECUTE FUNCTION check_deadline_rule();

-- 3. Reminders ----------------------------------------------------------------------------

ALTER TABLE reminder_log ADD CONSTRAINT reminder_message CHECK (btrim(message) <> '');
CREATE FUNCTION check_reminder() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT is_signed_in_staff(NEW.opened_by, NEW.company_id) THEN
    RAISE EXCEPTION 'only signed-in staff can open a reminder' USING ERRCODE = 'insufficient_privilege';
  END IF;
  NEW.opened_at := now();
  RETURN NEW;
END $$;
CREATE TRIGGER reminder_log_check BEFORE INSERT ON reminder_log FOR EACH ROW EXECUTE FUNCTION check_reminder();

-- 4. What is still out -----------------------------------------------------------------------
-- All of it is worked out when someone looks, so it cannot be out of date.

-- The day in India counts, whatever the clock of the server says.
CREATE FUNCTION india_today() RETURNS date LANGUAGE sql STABLE AS $$ SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date $$;

-- Sent on 1 January 2026 with 12 months: the last safe day is 31 December 2026, the day before the anniversary.
CREATE FUNCTION last_day_to_return(sent date, months integer) RETURNS date LANGUAGE sql IMMUTABLE AS $$
  SELECT (sent + make_interval(months => $2))::date - 1
$$;

-- One row for each challan line that has goods out.
--   limit_from   the day the limit counts from: the challan date. For goods that went straight from a supplier,
--                the day on which the job worker received them; until they say so, the challan date, which is earlier
--   late_days    days after the expected date; empty when it is not late
--   days_left    until the last day; below 0 when it has passed; empty when there is no limit
--   limit_state  PASSED, or NEAR when the first alert day has come
--   alert_since  the newest day on which something happened that a person should know; empty when all is well
CREATE VIEW goods_out WITH (security_invoker = true) AS
SELECT c.company_id, c.job_worker_id, c.id AS challan_id, c.number, l.id AS challan_line_id, l.line_no, l.item_id, b.pending,
       c.challan_date, c.expected_return_date, india_today() - c.challan_date AS age,
       CASE WHEN c.expected_return_date < india_today() THEN india_today() - c.expected_return_date END AS late_days,
       counted.limit_from, c.source = 'SUPPLIER' AND latest.received_date IS NULL AS not_confirmed,
       ending.last_day, ending.last_day - india_today() AS days_left,
       CASE WHEN ending.last_day < india_today() THEN 'PASSED'
            WHEN ending.last_day - india_today() <= rule.alert_days_before[1] THEN 'NEAR' END AS limit_state,
       greatest(CASE WHEN c.expected_return_date < india_today() THEN c.expected_return_date + 1 END,
                CASE WHEN ending.last_day < india_today() THEN ending.last_day + 1 END,
                (SELECT max(ending.last_day - d) FROM unnest(rule.alert_days_before) d WHERE ending.last_day - d <= india_today())) AS alert_since
  FROM challan_line_balance b
  JOIN challan_line l ON l.company_id = b.company_id AND l.id = b.challan_line_id
  JOIN challan c ON c.company_id = l.company_id AND c.id = l.challan_id AND c.status = 'ISSUED'
  LEFT JOIN challan_confirmation latest ON c.source = 'SUPPLIER' AND latest.company_id = c.company_id AND latest.challan_id = c.id
    AND NOT EXISTS (SELECT 1 FROM challan_confirmation n
                     WHERE n.company_id = c.company_id AND n.challan_id = c.id AND n.replaces_id = latest.id)
 CROSS JOIN LATERAL (SELECT coalesce(latest.received_date, c.challan_date) AS limit_from) counted
  LEFT JOIN LATERAL (
       SELECT d.months, d.alert_days_before FROM deadline_rule d
        WHERE d.company_id = c.company_id AND d.goods_class = l.goods_class AND d.effective_from <= counted.limit_from
        ORDER BY d.effective_from DESC, d.created_at DESC, d.id DESC LIMIT 1) rule ON true
 CROSS JOIN LATERAL (SELECT last_day_to_return(counted.limit_from, rule.months) AS last_day) ending
 WHERE b.pending > 0;

-- What each job worker has of each item. Goods that came back are gone from there at once, also before a
-- person matches them to a challan ("to_match"). "quantity" is below 0 when more came back than was out.
CREATE VIEW goods_held WITH (security_invoker = true) AS
SELECT x.company_id, x.job_worker_id, x.item_id, sum(x.sent) AS on_challans, sum(x.back) AS to_match, sum(x.sent) - sum(x.back) AS quantity, min(x.since) AS since
  FROM (SELECT c.company_id, c.job_worker_id, l.item_id, b.pending AS sent, 0::numeric AS back, c.challan_date AS since
          FROM challan_line_balance b
          JOIN challan_line l ON l.company_id = b.company_id AND l.id = b.challan_line_id
          JOIN challan c ON c.company_id = l.company_id AND c.id = l.challan_id AND c.status = 'ISSUED'
         WHERE b.pending > 0
         UNION ALL
        SELECT r.company_id, r.job_worker_id, l.source_item_id, 0, b.equivalent - b.matched - b.kept, NULL
          FROM receipt_line_balance b
          JOIN receipt_line l ON l.company_id = b.company_id AND l.id = b.receipt_line_id
          JOIN receipt r ON r.company_id = l.company_id AND r.id = l.receipt_id
         WHERE b.matched + b.kept < b.equivalent) x
 GROUP BY x.company_id, x.job_worker_id, x.item_id;

GRANT SELECT ON goods_out, goods_held TO looplog_app;
