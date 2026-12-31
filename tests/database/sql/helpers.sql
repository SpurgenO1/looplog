-- Test helpers. Each check adds one row to chk.result; the runner reports them.
CREATE SCHEMA chk;
GRANT USAGE ON SCHEMA chk TO looplog_app;
CREATE TABLE chk.result (n int GENERATED ALWAYS AS IDENTITY, label text NOT NULL, ok boolean NOT NULL, detail text);
GRANT SELECT, INSERT ON chk.result TO looplog_app;

-- u(41) gives a short, readable, fixed id.
CREATE FUNCTION u(n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS
$$ SELECT ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;

CREATE FUNCTION must(label text, passed boolean) RETURNS void LANGUAGE sql AS
$$ INSERT INTO chk.result (label, ok) VALUES (label, coalesce(passed, false)) $$;

-- The statement must fail, and for the expected reason (so a typo does not pass).
CREATE FUNCTION must_fail(label text, expected text, statement text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE message text;
BEGIN
  BEGIN EXECUTE statement; EXCEPTION WHEN OTHERS THEN message := SQLERRM; END;
  INSERT INTO chk.result (label, ok, detail)
  VALUES (label, coalesce(message ILIKE '%' || expected || '%', false), coalesce(message, 'it was allowed'));
END $$;

-- Sign in: company, user, and job worker (0 = none).
CREATE FUNCTION sign_in(company int, person int, worker int DEFAULT 0) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('app.company_id', CASE WHEN company = 0 THEN '' ELSE u(company)::text END, false),
         set_config('app.user_id', CASE WHEN person = 0 THEN '' ELSE u(person)::text END, false),
         set_config('app.job_worker_id', CASE WHEN worker = 0 THEN '' ELSE u(worker)::text END, false) $$;
