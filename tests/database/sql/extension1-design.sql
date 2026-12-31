-- Crates are a design only. These checks prove that the Phase 1 ledger can still
-- carry them without changes. Runs after docs/extension-1.sql, which is applied to
-- a database that already holds the Phase 1 test movements.

SET ROLE looplog_app;
SELECT sign_in(1, 11);
INSERT INTO customer(id,company_id,code,name) VALUES (u(5001),u(1),'C1','Cust 1'),(u(5002),u(1),'C2','Cust 2');
INSERT INTO item(id,company_id,code,name,unit_id,tracking,deposit_rate,damage_charge,loss_charge) VALUES (u(5011),u(1),'CR','Blue crate',u(21),'RETURNABLE',150,80,400);
CREATE FUNCTION pg_temp.h(c text) RETURNS uuid LANGUAGE sql AS $$ SELECT id FROM holder WHERE code=c AND company_id=app_company() $$;
CREATE FUNCTION pg_temp.has(c text, cond text DEFAULT 'GOOD') RETURNS numeric LANGUAGE sql AS $$
  SELECT coalesce((SELECT quantity FROM holder_balance WHERE holder_id=pg_temp.h(c) AND item_id=u(5011) AND condition::text=cond), 0) $$;
-- Note n has line n+1 and movement n+2.
CREATE FUNCTION pg_temp.note(n int, d text, item int, q numeric, r text) RETURNS void LANGUAGE sql AS $$
  INSERT INTO returnable_note(id,company_id,direction,number,customer_id,note_date,client_request_id,created_by) VALUES (u(n),u(1),d::"ReturnableDirection",'CR/'||n,u(5001),'2026-05-01',u(n),u(61));
  INSERT INTO returnable_line(id,company_id,note_id,line_no,item_id,quantity,result) VALUES (u(n+1),u(1),u(n),1,u(item),q,r::"ReturnableResult");
  INSERT INTO stock_movement(id,company_id,kind,returnable_line_id,created_by) VALUES (u(n+2),u(1),('RETURNABLE_'||d)::"MovementKind",u(n+1),u(61)) $$;
CREATE FUNCTION pg_temp.entry(n int, k text, q numeric, f text, fc text, t text, tc text) RETURNS void LANGUAGE sql AS $$
  INSERT INTO stock_movement(id,company_id,kind,from_quantity,from_item_id,from_holder_id,from_condition,to_holder_id,to_condition,reason,created_by)
  VALUES (u(n),u(1),k::"MovementKind",q,u(5011),pg_temp.h(f),fc::"StockCondition",pg_temp.h(t),tc::"StockCondition",'test',u(61)) $$;

SELECT pg_temp.entry(5020,'OPENING',20,'OPENING','GOOD',u(5001)::text,'GOOD');
SELECT pg_temp.note(5030,'OUT',5011,100,NULL), pg_temp.note(5040,'IN',5011,70,'GOOD'), pg_temp.note(5050,'IN',5011,5,'DAMAGED'), pg_temp.note(5060,'LOST',5011,2,NULL);
SELECT must('crates: Phase 1 movements survive the added columns', (SELECT count(*) FROM stock_movement WHERE kind IN ('DISPATCH','RECEIPT','LOSS')) > 10);
SELECT must('crates: customer balance 20 + 100 - 70 - 5 - 2 = 43', pg_temp.has(u(5001)::text) = 43);
SELECT must('crates: 5 damaged crates are in the store', pg_temp.has('MAIN','DAMAGED') = 5);
SELECT must('crates: lost crates go to Lost and are never received into our store', pg_temp.has('LOST')=2 AND pg_temp.has('MAIN')=-100+70
  AND NOT EXISTS (SELECT 1 FROM stock_movement s JOIN holder h ON h.id=s.to_holder_id WHERE s.kind='RETURNABLE_LOST' AND h.type='STORE'));
SELECT pg_temp.entry(5070,'REPAIR',3,'MAIN','DAMAGED','MAIN','GOOD');
SELECT must_fail('crates: cannot repair more than are damaged', 'only_good_may_go_negative', $q$SELECT pg_temp.entry(5071,'REPAIR',3,'MAIN','DAMAGED','MAIN','GOOD')$q$);
SELECT pg_temp.note(5080,'IN',5011,50,'GOOD');
SELECT must('crates: an excess return is recorded and shows as -7', pg_temp.has(u(5001)::text) = -7);
INSERT INTO stock_movement(id,company_id,kind,returnable_line_id,reverses_id,reason,created_by) VALUES (u(5083),u(1),'RETURNABLE_IN',u(5081),u(5082),'counted twice',u(61));
SELECT must('crates: a reversal brings the customer back to 43', pg_temp.has(u(5001)::text) = 43);
SELECT must_fail('crates: material cannot go on a crate note', 'only returnable items', 'SELECT pg_temp.note(5090,''OUT'',41,1,NULL)');
SELECT must_fail('crates: cannot write off from a customer without a note', 'do not fit', $q$SELECT pg_temp.entry(5072,'WRITE_OFF',1,u(5001)::text,'GOOD','WRITTEN_OFF','GOOD')$q$);
SELECT must_fail('crates: cannot edit a crate note', 'permission denied', 'UPDATE returnable_line SET quantity=1');
SELECT must('crates: every crate type adds up to zero across holders', (SELECT sum(quantity) FROM holder_balance WHERE item_id=u(5011)) = 0);
CREATE FUNCTION pg_temp.pay(n int, k text, a numeric) RETURNS void LANGUAGE sql AS $$
  INSERT INTO money_entry(id,company_id,customer_id,kind,amount,entry_date,client_request_id,created_by) VALUES (u(n),u(1),u(5001),k::"MoneyKind",a,'2026-05-01',u(n),u(61)) $$;
SELECT pg_temp.pay(5101,'DEPOSIT_IN',15000), pg_temp.pay(5102,'CHARGE',1200), pg_temp.pay(5103,'CHARGE_FROM_DEPOSIT',1200);
SELECT must('crates: deposit 15000 less a 1200 charge is 13800', (SELECT deposit_held=13800 AND charges_due=0 FROM customer_money_balance));
SELECT must_fail('crates: cannot refund more than is held', 'deposit_not_negative', $q$SELECT pg_temp.pay(5104,'DEPOSIT_OUT',13800.01)$q$);
SELECT must_fail('crates: cannot edit a money entry', 'permission denied', 'UPDATE money_entry SET amount=1');
RESET ROLE;
UPDATE holder SET allow_negative=false WHERE code='MAIN';
SET ROLE looplog_app;
SELECT must_fail('crates: a store set to "no negative" stops over-issue', 'not enough stock', 'SELECT pg_temp.note(5110,''OUT'',5011,1,NULL)');
RESET ROLE;
UPDATE holder SET allow_negative=true WHERE code='MAIN';
SET ROLE looplog_app;
SELECT sign_in(2, 12);
SELECT must('crates: company B sees no customers, crates or money of A', (SELECT (SELECT count(*) FROM customer)+(SELECT count(*) FROM returnable_note)+(SELECT count(*) FROM money_entry)+(SELECT count(*) FROM holder_balance)) = 0);
SELECT must_fail('crates: company B cannot use A''s customer', 'foreign key', $q$INSERT INTO returnable_note(id,company_id,direction,number,customer_id,note_date,client_request_id,created_by) VALUES (u(5120),u(2),'OUT','X',u(5001),'2026-05-01',u(5120),u(62))$q$);
SELECT sign_in(1, 13, 51);
SELECT must('crates: job worker sees no customers, crates or deposits', (SELECT (SELECT count(*) FROM customer)+(SELECT count(*) FROM returnable_note)+(SELECT count(*) FROM money_entry)) = 0);
RESET ROLE;
