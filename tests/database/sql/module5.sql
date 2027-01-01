-- Module 5 rules in the database itself. 1 company; 11 owner, 12 job worker, 13 accountant, 14 store; 61..64 memberships; 51,52 firms.

INSERT INTO company(id,name,address,state_code) VALUES (u(1),'Kaveri','1 Old Street','33');
INSERT INTO app_user(id,phone,name) VALUES (u(11),'911','Owner A'),(u(12),'912','Worker'),(u(13),'913','Accountant'),(u(14),'914','Store');
INSERT INTO unit(id,company_id,code,name,decimals) VALUES (u(21),u(1),'KG','Kilogram',3),(u(22),u(1),'PCS','Pieces',0);
INSERT INTO process(id,company_id,name) VALUES (u(31),u(1),'Cutting');
INSERT INTO item(id,company_id,code,name,unit_id) VALUES (u(41),u(1),'ROD','Rod',u(21)),(u(42),u(1),'PIN','Pin',u(22)),(u(43),u(1),'RSCRAP','Rod scrap',u(21)),(u(44),u(1),'BAR','Bar',u(21)),(u(45),u(1),'OTHER','Never theirs',u(21));
INSERT INTO job_worker(id,company_id,code,name) VALUES (u(51),u(1),'JW1','Turners'),(u(52),u(1),'JW2','Platers');
INSERT INTO membership(id,company_id,user_id,role,job_worker_id) VALUES (u(61),u(1),u(11),'OWNER',NULL),(u(62),u(1),u(12),'JOB_WORKER',u(51)),(u(63),u(1),u(13),'ACCOUNTANT',NULL),(u(64),u(1),u(14),'STORE',NULL);
SET ROLE looplog_app;
SELECT sign_in(1, 11);
INSERT INTO challan(id,company_id,job_worker_id,challan_date,qr_token,client_request_id,created_by) VALUES (u(100),u(1),u(51),'2026-04-10','q',u(100),u(61));
INSERT INTO challan_line(id,company_id,challan_id,line_no,item_id,process_id,quantity) VALUES (u(101),u(1),u(100),1,u(41),u(31),100);
UPDATE challan SET status='ISSUED', number='JW/1' WHERE id=u(100);
INSERT INTO stock_movement(id,company_id,kind,challan_line_id,created_by) VALUES (u(102),u(1),'DISPATCH',u(101),u(61));

-- Text of the statements, so that one place writes them. Line n gets movement n+1000.
CREATE FUNCTION pg_temp.entry(n int, by int, day date DEFAULT '2026-05-01', worker int DEFAULT 51) RETURNS text LANGUAGE sql AS $f$
  SELECT format('INSERT INTO receipt(id,company_id,job_worker_id,received_date,client_request_id,created_by,created_at) VALUES (%L,%L,%L,%L,%L,%L,''2020-01-01'');', u(n),u(1),u(worker),day,u(n),u(by)) $f$;
CREATE FUNCTION pg_temp.line(n int, entry int, result text, item int, q numeric, kept boolean DEFAULT false, value numeric DEFAULT NULL, replaces int DEFAULT NULL, source int DEFAULT 41) RETURNS text LANGUAGE sql AS $f$
  SELECT format('INSERT INTO receipt_line(id,company_id,receipt_id,line_no,outcome,received_item_id,quantity,received_unit_id,source_item_id,conversion_method,kept_by_worker,agreed_value,replaces_line_id) VALUES (%L,%L,%L,%L,%L,%L,%L,%L,%L,''SAME_UNIT'',%L,%L,%L);',
    u(n),u(1),u(entry),n-entry,result,u(item),q,u(21),u(source),kept,value,u(replaces)) $f$;
CREATE FUNCTION pg_temp.post(n int, kind text) RETURNS text LANGUAGE sql AS $f$
  SELECT format('INSERT INTO stock_movement(id,company_id,kind,receipt_line_id,created_by) VALUES (%L,%L,%L,%L,%L);', u(n+1000),u(1),kind,u(n),u(61)) $f$;
CREATE FUNCTION pg_temp.run(statement text) RETURNS void LANGUAGE plpgsql AS $f$ BEGIN EXECUTE statement; END $f$;
CREATE FUNCTION pg_temp.has(holder_code text, item int, cond text) RETURNS numeric LANGUAGE sql AS $f$
  SELECT coalesce((SELECT quantity FROM holder_balance b JOIN holder h ON h.id=b.holder_id WHERE h.code=holder_code AND b.item_id=u(item) AND b.condition::text=cond), 0) $f$;
CREATE FUNCTION pg_temp.match(n int, line int, q numeric) RETURNS void LANGUAGE sql AS $f$
  INSERT INTO match_decision(id,company_id,receipt_line_id,type,client_request_id,decided_by) VALUES (u(n+100),u(1),u(line),'MANUAL',u(n),u(61));
  INSERT INTO match_allocation(id,company_id,match_decision_id,receipt_line_id,challan_line_id,quantity,created_by) VALUES (u(n),u(1),u(n+100),u(line),u(101),q,u(61)) $f$;

-- ===== The required test: 100 kg out; 96 good, 1 scrap returned, 3 scrap kept =====
SELECT pg_temp.run(pg_temp.entry(200,61)||pg_temp.line(201,200,'GOOD',41,96)||pg_temp.line(202,200,'SCRAP',43,1)||pg_temp.line(203,200,'SCRAP',43,3,true,150)
  ||pg_temp.post(201,'RECEIPT')||pg_temp.post(202,'RECEIPT')||pg_temp.post(203,'SCRAP_KEPT'));
SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;
SELECT must('100 kg out, 96 good, 1 scrap back, 3 scrap kept: our scrap stock rises by 1 kg only', pg_temp.has('MAIN',43,'SCRAP')=1);
SELECT must('and our store gets the 96 kg good', pg_temp.has('MAIN',41,'GOOD')=-100+96);
SELECT must('the job worker has no goods left, and 3 kg of their own scrap', pg_temp.has(u(51)::text,41,'GOOD')=0 AND pg_temp.has(u(51)::text,43,'SCRAP')=3);
SELECT pg_temp.match(301,201,96), pg_temp.match(302,202,1), pg_temp.match(303,203,3);
SELECT must('kept scrap counts as scrap: pending and short are 0 kg', (SELECT (sent,good,scrap,rejected,process_loss,short,pending)=(100,96,4,0,0,0,0) FROM challan_line_balance WHERE challan_line_id=u(101)));
SELECT must('kept scrap keeps its quantity, unit and agreed value', (SELECT (quantity,received_unit_id,agreed_value)=(3,u(21),150) FROM receipt_line WHERE id=u(203)));

-- ===== Kept scrap cannot be mixed up =====
SELECT must_fail('kept scrap cannot be posted into our store', 'does not fit', pg_temp.entry(210,61)||pg_temp.line(211,210,'SCRAP',43,3,true)||pg_temp.post(211,'RECEIPT'));
SELECT must_fail('scrap that came back cannot be posted as kept', 'does not fit', pg_temp.entry(210,61)||pg_temp.line(211,210,'SCRAP',43,3)||pg_temp.post(211,'SCRAP_KEPT'));
SELECT must_fail('only scrap can be kept', 'only_scrap_is_kept', pg_temp.entry(210,61)||pg_temp.line(211,210,'GOOD',41,3,true));
SELECT must_fail('a value is only for kept scrap', 'value_of_kept_scrap', pg_temp.entry(210,61)||pg_temp.line(211,210,'SCRAP',43,3,false,10));
SELECT must_fail('short goods are what was sent, not another item', 'missing_is_what_was_sent', pg_temp.entry(210,61)||pg_temp.line(211,210,'SHORT',43,3));

-- ===== Who may enter, and when =====
SELECT must('the time comes from the database', (SELECT created_at > now() - interval '1 hour' FROM receipt WHERE id=u(200)));
SELECT must_fail('goods cannot come back tomorrow', 'after today', pg_temp.entry(210,61,(now() AT TIME ZONE 'Asia/Kolkata')::date+1));
SELECT must_fail('nobody enters goods in another person''s name', 'only signed-in staff', pg_temp.entry(210,64));
SELECT sign_in(1, 13);
SELECT must_fail('an accountant cannot enter goods', 'only signed-in staff', pg_temp.entry(210,63));
SELECT must_fail('nor take back a line', 'only signed-in staff can move stock', $q$INSERT INTO stock_movement(id,company_id,kind,receipt_line_id,reverses_id,reason,created_by) VALUES (u(1301),u(1),'RECEIPT',u(202),u(1202),'x',u(63))$q$);
SELECT must_fail('not even in the name of the owner', 'only signed-in staff can move stock', $q$INSERT INTO stock_movement(id,company_id,kind,receipt_line_id,reverses_id,reason,created_by) VALUES (u(1301),u(1),'RECEIPT',u(202),u(1202),'x',u(61))$q$);
SELECT sign_in(1, 12, 51);
SELECT must('a job worker sees their own entry, and the names on it', (SELECT count(*) FROM receipt)=1 AND (SELECT count(*) FROM receipt_line)=3 AND EXISTS (SELECT 1 FROM item WHERE id=u(43)) AND NOT EXISTS (SELECT 1 FROM item WHERE id=u(45)));
SELECT must_fail('a job worker cannot add an entry', 'only signed-in staff', pg_temp.entry(210,62));
SELECT must_fail('nor a line to an entry', 'row-level security', pg_temp.line(204,200,'GOOD',41,1));
SELECT sign_in(1, 14);
SELECT must_fail('an entry needs a line', 'at least one line', pg_temp.entry(210,64)||'SET CONSTRAINTS receipt_has_lines IMMEDIATE');
SELECT must_fail('a line needs its stock movement', 'needs a stock movement', pg_temp.entry(210,64)||pg_temp.line(211,210,'GOOD',41,1)||'SET CONSTRAINTS receipt_line_posted IMMEDIATE');
SELECT must_fail('an entry is never changed', 'permission denied', $q$UPDATE receipt SET received_date='2026-05-02'$q$);

-- ===== Corrections =====
SELECT sign_in(1, 11);
SELECT must_fail('a line is replaced only after it was taken back', 'take back the old line first', pg_temp.line(205,200,'GOOD',41,95,false,NULL,201));
SELECT must_fail('a line that is matched cannot be taken back before its match', 'matched_within_received', $q$INSERT INTO stock_movement(id,company_id,kind,receipt_line_id,reverses_id,reason,created_by) VALUES (u(1301),u(1),'SCRAP_KEPT',u(203),u(1203),'weighed again',u(61))$q$);
INSERT INTO match_allocation(id,company_id,match_decision_id,receipt_line_id,challan_line_id,quantity,reverses_id,reason,created_by) VALUES (u(313),u(1),u(403),u(203),u(101),-3,u(303),'weighed again',u(61));
SELECT must_fail('taking back needs a reason', 'movement_sign', $q$INSERT INTO stock_movement(id,company_id,kind,receipt_line_id,reverses_id,created_by) VALUES (u(1301),u(1),'SCRAP_KEPT',u(203),u(1203),u(61))$q$);
INSERT INTO stock_movement(id,company_id,kind,receipt_line_id,reverses_id,reason,created_by) VALUES (u(1301),u(1),'SCRAP_KEPT',u(203),u(1203),'weighed again',u(61));
SELECT must('kept scrap taken back: the job worker has the 3 kg as goods again', pg_temp.has(u(51)::text,41,'GOOD')=3 AND pg_temp.has(u(51)::text,43,'SCRAP')=0 AND (SELECT pending FROM challan_line_balance WHERE challan_line_id=u(101))=3);
SELECT pg_temp.run(pg_temp.line(205,200,'SCRAP',43,2,true,NULL,203)||pg_temp.post(205,'SCRAP_KEPT'));
SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;
SELECT must('the new line counts, and the old one stays in the records', pg_temp.has(u(51)::text,43,'SCRAP')=2 AND (SELECT equivalent FROM receipt_line_balance WHERE receipt_line_id=u(203))=0 AND EXISTS (SELECT 1 FROM receipt_line WHERE id=u(203)));
SELECT must_fail('a line is replaced only once', 'replaces_line_id_key', pg_temp.line(206,200,'SCRAP',43,1,true,NULL,203));
SELECT pg_temp.run(pg_temp.entry(220,61)||pg_temp.line(221,220,'GOOD',41,1)||pg_temp.post(221,'RECEIPT'));
SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;
SELECT must_fail('a line cannot replace one of another entry', 'take back the old line first', pg_temp.line(222,220,'SCRAP',43,1,true,NULL,203));
SELECT must('holder balances equal a fresh sum of the ledger', NOT EXISTS (SELECT 1 FROM holder_balance b WHERE b.quantity <>
  coalesce((SELECT sum(to_quantity) FROM stock_movement s WHERE (s.to_holder_id,s.to_item_id,s.to_condition)=(b.holder_id,b.item_id,b.condition)),0)
  - coalesce((SELECT sum(from_quantity) FROM stock_movement s WHERE (s.from_holder_id,s.from_item_id,s.from_condition)=(b.holder_id,b.item_id,b.condition)),0)));
