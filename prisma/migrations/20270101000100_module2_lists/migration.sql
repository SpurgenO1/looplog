-- LOOPLOG module 2: items, units, processes and job workers.

-- 1. Codes and names --------------------------------------------------------
-- "bolt-10" and "BOLT-10" must be one code, whether typed or imported from Excel.

ALTER TABLE item
  ADD CONSTRAINT item_code_form CHECK (code <> '' AND code = upper(btrim(code))),
  ADD CONSTRAINT item_has_name CHECK (btrim(name) <> ''),
  ADD CONSTRAINT item_hsn_form CHECK (hsn ~ '^(\d{4}|\d{6}|\d{8})$');
ALTER TABLE unit
  ADD CONSTRAINT unit_code_form CHECK (code <> '' AND code = upper(btrim(code))),
  ADD CONSTRAINT unit_has_name CHECK (btrim(name) <> '');
ALTER TABLE process ADD CONSTRAINT process_has_name CHECK (btrim(name) <> '');
ALTER TABLE job_worker
  ADD CONSTRAINT job_worker_code_form CHECK (code <> '' AND code = upper(btrim(code))),
  ADD CONSTRAINT job_worker_has_name CHECK (btrim(name) <> '');

-- 2. A unit that is used keeps its meaning ----------------------------------
-- Renaming KG to PCS would change what every old challan says.

CREATE FUNCTION guard_unit_code() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM challan_line WHERE unit_id = OLD.id)
     OR EXISTS (SELECT 1 FROM receipt_line WHERE received_unit_id = OLD.id)
     OR EXISTS (SELECT 1 FROM item_conversion c JOIN item i ON i.id = c.source_item_id WHERE OLD.id IN (c.received_unit_id, i.unit_id)) THEN
    RAISE EXCEPTION 'the code of a unit cannot change once it is used' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER unit_code_guard BEFORE UPDATE ON unit
  FOR EACH ROW WHEN (NEW.code <> OLD.code) EXECUTE FUNCTION guard_unit_code();

-- 3. Only useful conversions ------------------------------------------------
-- As before, plus: another item is counted in its own unit, because our stock of
-- it is kept in that unit; and the same item needs a different unit.

CREATE OR REPLACE FUNCTION fill_conversion() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE own_unit uuid;
BEGIN
  SELECT unit_id INTO own_unit FROM item WHERE id = NEW.received_item_id;
  IF NEW.source_item_id = NEW.received_item_id AND NEW.received_unit_id = own_unit THEN
    RAISE EXCEPTION 'the same item in the same unit needs no conversion' USING ERRCODE = 'check_violation';
  ELSIF NEW.source_item_id <> NEW.received_item_id AND NEW.received_unit_id <> own_unit THEN
    RAISE EXCEPTION 'enter this item in its own unit' USING ERRCODE = 'check_violation';
  END IF;
  SELECT coalesce(max(version), 0) + 1 INTO NEW.version FROM item_conversion
   WHERE (company_id, source_item_id, received_item_id, received_unit_id)
       = (NEW.company_id, NEW.source_item_id, NEW.received_item_id, NEW.received_unit_id);
  IF NEW.version > 1 AND btrim(coalesce(NEW.reason, '')) = '' THEN
    RAISE EXCEPTION 'changing a conversion needs a reason' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
