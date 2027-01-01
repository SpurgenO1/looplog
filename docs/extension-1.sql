-- LOOPLOG extension 1 - DESIGN ONLY, not built. Returnable crates, bins and pallets.
-- Applies on top of the Phase 1 migrations. It only adds to the shared ledger;
-- nothing in Phase 1 has to change, and existing movements stay valid.
-- Crates are counted by type, with no QR tag per crate. Age is always "estimated".

CREATE TYPE "ItemTracking" AS ENUM ('MATERIAL', 'RETURNABLE');
ALTER TYPE "HolderType" ADD VALUE 'CUSTOMER';
ALTER TYPE "HolderType" ADD VALUE 'WRITTEN_OFF';
ALTER TYPE "StockCondition" ADD VALUE 'DAMAGED';
ALTER TYPE "MovementKind" ADD VALUE 'RETURNABLE_OUT';
ALTER TYPE "MovementKind" ADD VALUE 'RETURNABLE_IN';
ALTER TYPE "MovementKind" ADD VALUE 'RETURNABLE_LOST';
ALTER TYPE "MovementKind" ADD VALUE 'OPENING';
ALTER TYPE "MovementKind" ADD VALUE 'REPAIR';
ALTER TYPE "MovementKind" ADD VALUE 'WRITE_OFF';

CREATE TABLE customer (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES company(id) ON DELETE RESTRICT,
  code varchar(40) NOT NULL,
  name text NOT NULL,
  phone varchar(16),
  address text,
  gstin varchar(15),
  language "Language" NOT NULL DEFAULT 'ta',
  return_days smallint CHECK (return_days > 0),  -- usual days to send crates back; null = no alert
  is_active boolean NOT NULL DEFAULT true,
  UNIQUE (company_id, id), UNIQUE (company_id, code)
);

ALTER TABLE holder ADD COLUMN customer_id uuid,
  ADD UNIQUE (company_id, customer_id),
  ADD FOREIGN KEY (company_id, customer_id) REFERENCES customer(company_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT holder_customer_link CHECK ((type = 'CUSTOMER') = (customer_id IS NOT NULL));
CREATE FUNCTION add_customer_holder() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO holder (company_id, type, code, customer_id) VALUES (NEW.company_id, 'CUSTOMER', NEW.id::text, NEW.id);
  RETURN NEW;
END $$;
CREATE TRIGGER customer_holder AFTER INSERT ON customer FOR EACH ROW EXECUTE FUNCTION add_customer_holder();
CREATE FUNCTION add_written_off_holder() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO holder (company_id, type, code) VALUES (NEW.id, 'WRITTEN_OFF', 'WRITTEN_OFF');
  RETURN NEW;
END $$;
CREATE TRIGGER company_written_off AFTER INSERT ON company FOR EACH ROW EXECUTE FUNCTION add_written_off_holder();
-- Row security also applies to the owner, so lift it for this one statement.
ALTER TABLE company NO FORCE ROW LEVEL SECURITY;
ALTER TABLE holder NO FORCE ROW LEVEL SECURITY;
INSERT INTO holder (company_id, type, code) SELECT id, 'WRITTEN_OFF', 'WRITTEN_OFF' FROM company;
ALTER TABLE company FORCE ROW LEVEL SECURITY;
ALTER TABLE holder FORCE ROW LEVEL SECURITY;

-- ===== Crates ==============================================================

ALTER TABLE item
  ADD COLUMN tracking "ItemTracking" NOT NULL DEFAULT 'MATERIAL',
  ADD COLUMN deposit_rate numeric(12,2) CHECK (deposit_rate >= 0),
  ADD COLUMN damage_charge numeric(12,2) CHECK (damage_charge >= 0),
  ADD COLUMN loss_charge numeric(12,2) CHECK (loss_charge >= 0);

-- A LOST note is a loss report. It is separate from IN, because nothing arrived.
CREATE TYPE "ReturnableDirection" AS ENUM ('OUT', 'IN', 'LOST');
CREATE TYPE "ReturnableResult" AS ENUM ('GOOD', 'DAMAGED');

CREATE TABLE returnable_note (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES company(id) ON DELETE RESTRICT,
  direction "ReturnableDirection" NOT NULL,
  number varchar(16) NOT NULL,
  customer_id uuid NOT NULL,
  note_date date NOT NULL,
  vehicle_number varchar(20),
  notes text,
  client_request_id uuid NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  UNIQUE (company_id, id), UNIQUE (company_id, number), UNIQUE (company_id, client_request_id),
  FOREIGN KEY (company_id, customer_id) REFERENCES customer(company_id, id) ON DELETE RESTRICT
);
CREATE INDEX returnable_note_customer ON returnable_note (company_id, customer_id, note_date);

CREATE TABLE returnable_line (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL,
  note_id uuid NOT NULL,
  line_no smallint NOT NULL,
  item_id uuid NOT NULL,
  quantity numeric(18,3) NOT NULL CHECK (quantity > 0),
  result "ReturnableResult",            -- only on IN notes
  rate numeric(12,2) NOT NULL DEFAULT 0 CHECK (rate >= 0), -- deposit, damage or loss rate on that day
  UNIQUE (company_id, id), UNIQUE (note_id, line_no),
  FOREIGN KEY (company_id, note_id) REFERENCES returnable_note(company_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (company_id, item_id) REFERENCES item(company_id, id) ON DELETE RESTRICT
);

ALTER TABLE attachment ADD COLUMN returnable_note_id uuid,
  ADD FOREIGN KEY (company_id, returnable_note_id) REFERENCES returnable_note(company_id, id) ON DELETE RESTRICT;

-- ===== Movements ===========================================================

ALTER TABLE stock_movement
  ADD COLUMN returnable_line_id uuid,
  ADD FOREIGN KEY (company_id, returnable_line_id) REFERENCES returnable_line(company_id, id) ON DELETE RESTRICT,
  DROP CONSTRAINT movement_shape,
  ADD CONSTRAINT movement_shape CHECK (
    CASE WHEN kind = 'DISPATCH' THEN challan_line_id IS NOT NULL AND num_nonnulls(receipt_line_id, returnable_line_id) = 0
         WHEN kind IN ('RECEIPT', 'LOSS', 'SCRAP_KEPT') THEN receipt_line_id IS NOT NULL AND num_nonnulls(challan_line_id, returnable_line_id) = 0
         WHEN kind IN ('RETURNABLE_OUT', 'RETURNABLE_IN', 'RETURNABLE_LOST')
              THEN returnable_line_id IS NOT NULL AND num_nonnulls(challan_line_id, receipt_line_id) = 0
         ELSE reason IS NOT NULL AND num_nonnulls(challan_line_id, receipt_line_id, returnable_line_id) = 0 END);

CREATE FUNCTION fill_crate_movement() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE l record;
BEGIN
  NEW.to_quantity := NEW.from_quantity;
  IF NEW.kind IN ('OPENING', 'REPAIR', 'WRITE_OFF') THEN
    -- Explicit entries: the caller names item and both ends; the kind limits them.
    NEW.to_item_id := NEW.from_item_id;
    IF NOT EXISTS (SELECT 1 FROM holder f, holder t WHERE f.id = NEW.from_holder_id AND t.id = NEW.to_holder_id AND CASE NEW.kind
          WHEN 'OPENING' THEN f.type = 'OPENING' AND t.type IN ('STORE', 'CUSTOMER')
          WHEN 'REPAIR'  THEN f.type = 'STORE' AND t.id = f.id AND NEW.from_condition = 'DAMAGED' AND NEW.to_condition = 'GOOD'
          ELSE                f.type = 'STORE' AND t.type = 'WRITTEN_OFF' END) THEN
      RAISE EXCEPTION 'these holders do not fit a % entry', NEW.kind USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  SELECT r.item_id, r.quantity, r.result, n.direction, i.tracking, h.id AS customer INTO l
    FROM returnable_line r JOIN returnable_note n ON n.id = r.note_id JOIN item i ON i.id = r.item_id
    JOIN holder h ON h.company_id = n.company_id AND h.customer_id = n.customer_id
   WHERE r.id = NEW.returnable_line_id AND r.company_id = NEW.company_id;
  IF l.tracking IS DISTINCT FROM 'RETURNABLE' THEN
    RAISE EXCEPTION 'only returnable items can go on a crate note' USING ERRCODE = 'check_violation'; END IF;
  IF NEW.kind::text <> 'RETURNABLE_' || l.direction OR (l.direction = 'IN') <> (l.result IS NOT NULL) THEN
    RAISE EXCEPTION 'movement does not fit the crate note' USING ERRCODE = 'check_violation'; END IF;
  NEW.from_item_id := l.item_id; NEW.to_item_id := l.item_id;
  NEW.from_quantity := l.quantity; NEW.to_quantity := l.quantity;
  NEW.from_condition := 'GOOD'; NEW.to_condition := 'GOOD';
  IF NEW.kind = 'RETURNABLE_OUT' THEN
    NEW.from_holder_id := own_store(NEW.company_id, NEW.from_holder_id);
    NEW.to_holder_id := l.customer;
  ELSIF NEW.kind = 'RETURNABLE_IN' THEN
    NEW.from_holder_id := l.customer;
    NEW.to_holder_id := own_store(NEW.company_id, NEW.to_holder_id);
    NEW.to_condition := l.result::text::"StockCondition";
  ELSE -- lost crates go to Lost and never touch our store
    NEW.from_holder_id := l.customer;
    SELECT id INTO NEW.to_holder_id FROM holder WHERE company_id = NEW.company_id AND code = 'LOST';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER stock_movement_c_crates BEFORE INSERT ON stock_movement
  FOR EACH ROW WHEN (NEW.reverses_id IS NULL AND NEW.kind NOT IN ('DISPATCH', 'RECEIPT', 'LOSS', 'SCRAP_KEPT'))
  EXECUTE FUNCTION fill_crate_movement();

-- ===== Deposits and charges (rupees, so not in the stock ledger) =============
-- A record of money handled elsewhere. LOOPLOG does not collect payments.

CREATE TYPE "MoneyKind" AS ENUM ('DEPOSIT_IN', 'DEPOSIT_OUT', 'CHARGE', 'CHARGE_FROM_DEPOSIT', 'CHARGE_SETTLED');

CREATE TABLE money_entry (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES company(id) ON DELETE RESTRICT,
  customer_id uuid NOT NULL,
  kind "MoneyKind" NOT NULL,
  amount numeric(14,2) NOT NULL,
  entry_date date NOT NULL,
  returnable_line_id uuid,
  reverses_id uuid UNIQUE,
  reason text,
  client_request_id uuid NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  UNIQUE (company_id, id), UNIQUE (company_id, client_request_id),
  FOREIGN KEY (company_id, customer_id) REFERENCES customer(company_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (company_id, returnable_line_id) REFERENCES returnable_line(company_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (company_id, reverses_id) REFERENCES money_entry(company_id, id) ON DELETE RESTRICT,
  CHECK ((reverses_id IS NULL AND amount > 0) OR (reverses_id IS NOT NULL AND amount < 0 AND reason IS NOT NULL))
);

CREATE TABLE customer_money_balance (
  customer_id uuid PRIMARY KEY,
  company_id uuid NOT NULL,
  deposit_held numeric(14,2) NOT NULL CONSTRAINT deposit_not_negative CHECK (deposit_held >= 0),
  charges_due numeric(14,2) NOT NULL CONSTRAINT charges_not_negative CHECK (charges_due >= 0),
  FOREIGN KEY (company_id, customer_id) REFERENCES customer(company_id, id) ON DELETE RESTRICT
);

CREATE FUNCTION apply_money() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE held numeric; due numeric;
BEGIN
  IF NEW.reverses_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM money_entry o WHERE o.id = NEW.reverses_id
       AND o.reverses_id IS NULL AND (o.customer_id, o.kind, -o.amount) = (NEW.customer_id, NEW.kind, NEW.amount)) THEN
    RAISE EXCEPTION 'reversal must exactly mirror one original entry' USING ERRCODE = 'check_violation';
  END IF;
  held := CASE NEW.kind WHEN 'DEPOSIT_IN' THEN NEW.amount WHEN 'DEPOSIT_OUT' THEN -NEW.amount
                        WHEN 'CHARGE_FROM_DEPOSIT' THEN -NEW.amount ELSE 0 END;
  due  := CASE NEW.kind WHEN 'CHARGE' THEN NEW.amount WHEN 'CHARGE_FROM_DEPOSIT' THEN -NEW.amount
                        WHEN 'CHARGE_SETTLED' THEN -NEW.amount ELSE 0 END;
  UPDATE customer_money_balance SET deposit_held = deposit_held + held, charges_due = charges_due + due
   WHERE customer_id = NEW.customer_id;
  IF NOT FOUND THEN
    INSERT INTO customer_money_balance VALUES (NEW.customer_id, NEW.company_id, held, due);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER money_entry_apply AFTER INSERT ON money_entry FOR EACH ROW EXECUTE FUNCTION apply_money();

-- ===== Append-only, permissions, company separation ========================

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['returnable_note','returnable_line','money_entry'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION refuse_change()', t||'_locked', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION refuse_change()', t||'_no_truncate', t);
    EXECUTE format('GRANT SELECT, INSERT ON %I TO looplog_app', t);
  END LOOP;
  GRANT SELECT, INSERT, UPDATE ON customer TO looplog_app;
  GRANT SELECT ON customer_money_balance TO looplog_app;
  FOREACH t IN ARRAY ARRAY['customer','returnable_note','returnable_line','money_entry','customer_money_balance'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY same_company ON %I USING (company_id = app_company()) WITH CHECK (company_id = app_company())', t);
    EXECUTE format('CREATE POLICY jw_none ON %I AS RESTRICTIVE USING (app_job_worker() IS NULL)', t);
  END LOOP;
END $$;
