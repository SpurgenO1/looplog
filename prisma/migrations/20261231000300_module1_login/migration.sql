-- LOOPLOG module 1: login, one-time invites, owners and the activity log.

-- 1. Signed-in phones -------------------------------------------------------
-- A phone (session) can open a company only through a row in session_access.
-- One owner can then end a phone's access to their company, and only to theirs.

DROP POLICY company_sessions_read ON session;
DROP POLICY company_sessions_end ON session;
ALTER TABLE session DROP COLUMN device_label, DROP COLUMN last_seen_at;

CREATE TABLE "session_access" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "device_label" TEXT,
    "last_seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "session_access_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "session_access_company_id_membership_id_idx" ON "session_access"("company_id", "membership_id");
CREATE UNIQUE INDEX "session_access_session_id_membership_id_key" ON "session_access"("session_id", "membership_id");
ALTER TABLE "session_access" ADD CONSTRAINT "session_access_session_id_fkey"
  FOREIGN KEY ("session_id") REFERENCES "session"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "session_access" ADD CONSTRAINT "session_access_company_id_membership_id_fkey"
  FOREIGN KEY ("company_id", "membership_id") REFERENCES "membership"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Company and person always come from the membership. A removed person gets nothing.
-- The lock makes a sign-in wait for a removal that is being saved, and the other way round.
CREATE FUNCTION fill_session_access() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  SELECT m.company_id, m.user_id INTO NEW.company_id, NEW.user_id
    FROM membership m JOIN session s ON s.user_id = m.user_id
   WHERE m.id = NEW.membership_id AND s.id = NEW.session_id AND m.disabled_at IS NULL
     FOR SHARE OF m;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'this person cannot open this company' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER session_access_fill BEFORE INSERT ON session_access FOR EACH ROW EXECUTE FUNCTION fill_session_access();

GRANT SELECT, INSERT, DELETE ON session_access TO looplog_app;
GRANT UPDATE (last_seen_at) ON session_access TO looplog_app;
ALTER TABLE session_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE session_access FORCE ROW LEVEL SECURITY;
CREATE POLICY same_company ON session_access USING (company_id = app_company()) WITH CHECK (company_id = app_company());
CREATE POLICY my_access ON session_access FOR SELECT USING (user_id = app_user_id());
CREATE POLICY jw_only ON session_access AS RESTRICTIVE USING (app_job_worker() IS NULL OR user_id = app_user_id());

-- 2. Invites ----------------------------------------------------------------

ALTER TABLE "invite" ADD COLUMN "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "membership_id" UUID,
  ADD COLUMN "name" TEXT NOT NULL DEFAULT '',
  ALTER COLUMN "expires_at" SET DEFAULT (now() + '7 days'::interval),
  ADD CONSTRAINT invite_lasts_7_days CHECK (expires_at <= created_at + interval '7 days');
CREATE INDEX "invite_company_id_phone_idx" ON "invite"("company_id", "phone");
ALTER TABLE "invite" ADD CONSTRAINT "invite_company_id_membership_id_fkey"
  FOREIGN KEY ("company_id", "membership_id") REFERENCES "membership"("company_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The 7 days are counted from the database's clock, whatever date the app sends.
CREATE FUNCTION date_invite() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.created_at := now();
  RETURN NEW;
END $$;
CREATE TRIGGER invite_date BEFORE INSERT ON invite FOR EACH ROW EXECUTE FUNCTION date_invite();

-- Only fingerprints (hashes) of secret codes may be stored, never the codes.
-- The app's codes are SHA-256, which is 64 hexadecimal digits.
ALTER TABLE session ADD CONSTRAINT token_is_hashed CHECK (token_hash ~ '^[0-9a-f]{64}$');
ALTER TABLE invite ADD CONSTRAINT token_is_hashed CHECK (token_hash ~ '^[0-9a-f]{64}$');
ALTER TABLE app_user ADD CONSTRAINT password_is_hashed CHECK (password_hash LIKE 'scrypt$%');

-- 3. A company always has an owner ------------------------------------------

CREATE FUNCTION guard_membership() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.id, NEW.company_id, NEW.user_id) IS DISTINCT FROM (OLD.id, OLD.company_id, OLD.user_id) THEN
      RAISE EXCEPTION 'a membership cannot move to another person or company' USING ERRCODE = 'restrict_violation';
    END IF;
    IF NEW.role = 'OWNER' AND NEW.disabled_at IS NULL THEN RETURN NULL; END IF;
  END IF;
  IF OLD.role = 'OWNER' AND OLD.disabled_at IS NULL THEN
    -- Two owners removing each other at once: the second waits here, then sees the first removal.
    PERFORM 1 FROM company WHERE id = OLD.company_id FOR NO KEY UPDATE;
    IF NOT EXISTS (SELECT 1 FROM membership WHERE company_id = OLD.company_id AND role = 'OWNER' AND disabled_at IS NULL) THEN
      RAISE EXCEPTION 'a company needs at least one owner' USING ERRCODE = 'restrict_violation';
    END IF;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER membership_guard AFTER UPDATE OR DELETE ON membership FOR EACH ROW EXECUTE FUNCTION guard_membership();

-- Checked when the transaction ends, so the company and its first owner can be added together.
CREATE FUNCTION company_has_owner() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM membership WHERE company_id = NEW.id AND role = 'OWNER' AND disabled_at IS NULL) THEN
    RAISE EXCEPTION 'a company needs at least one owner' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER company_owner AFTER INSERT ON company
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION company_has_owner();

-- 4. Activity log -----------------------------------------------------------
-- It is already append-only. Now it also records only the signed-in person, at the
-- real time, and refuses details that are named like a password or a secret code.

CREATE FUNCTION check_audit_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM membership
                  WHERE id = NEW.actor_id AND company_id = NEW.company_id AND user_id = app_user_id()) THEN
    RAISE EXCEPTION 'an activity is logged only for the person who did it' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF jsonb_path_exists(jsonb_build_array(NEW.before, NEW.after),
       '$.** ? (@.type() == "object").keyvalue() ? (@.key like_regex "password|token|secret|hash" flag "i")') THEN
    RAISE EXCEPTION 'passwords and secret codes are never logged' USING ERRCODE = 'check_violation';
  END IF;
  NEW.created_at := clock_timestamp();
  RETURN NEW;
END $$;
CREATE TRIGGER audit_event_check BEFORE INSERT ON audit_event FOR EACH ROW EXECUTE FUNCTION check_audit_event();
