-- Phase 1 database rules. Labels starting "old:" are the 23 checks from the
-- first design, moved to the new ledger. Labels starting "new:" cover the
-- approved changes.
-- Fixed ids: 1,2 companies; 11-14 people; 21-24 units; 31,32 processes; 41-47 items;
-- 51-53 job workers; 61-65 memberships.

INSERT INTO company(id,name,address) VALUES (u(1),'A','x'),(u(2),'B','y');
INSERT INTO app_user(id,phone,name) VALUES (u(11),'911','Owner A'),(u(12),'912','Owner B'),(u(13),'913','Worker'),(u(14),'914','Worker 2');
INSERT INTO unit(id,company_id,code,name,decimals) VALUES (u(21),u(1),'PCS','Pieces',0),(u(22),u(2),'PCS','Pieces',0),(u(23),u(1),'KG','Kilogram',3);
INSERT INTO process(id,company_id,name) VALUES (u(31),u(1),'Plating'),(u(32),u(2),'Plating');
INSERT INTO item(id,company_id,code,name,unit_id) VALUES (u(41),u(1),'BOLT','Bolt',u(21)),(u(42),u(2),'BOLT','Bolt',u(22)),(u(43),u(1),'NUT','Nut',u(21)),
  (u(44),u(1),'ROD','Steel rod',u(23)),(u(45),u(1),'PIN','Pin cut from rod',u(21)),(u(46),u(1),'RSCRAP','Rod scrap',u(23)),(u(47),u(1),'SECRET','Item never sent to W1',u(21));
INSERT INTO job_worker(id,company_id,code,name) VALUES (u(51),u(1),'W1','W1'),(u(52),u(1),'W2','W2'),(u(53),u(2),'W1','WB');
INSERT INTO membership(id,company_id,user_id,role,job_worker_id) VALUES (u(61),u(1),u(11),'OWNER',NULL),(u(62),u(2),u(12),'OWNER',NULL),
  (u(63),u(1),u(13),'JOB_WORKER',u(51)),(u(64),u(2),u(13),'JOB_WORKER',u(53)),(u(65),u(1),u(14),'JOB_WORKER',u(52));

SET ROLE looplog_app;
SELECT sign_in(1, 11);

-- Short ways to write documents. Challan n has line n+1000 and movement n+2000.
CREATE FUNCTION pg_temp.send(n int, worker int, item int, q numeric, src text DEFAULT 'STORE') RETURNS void LANGUAGE sql AS $$
  INSERT INTO challan(id,company_id,job_worker_id,challan_date,source,qr_token,client_request_id,created_by)
    VALUES (u(n),u(1),u(worker),'2026-04-01',src::"DispatchSource",'q'||n,u(n),u(61));
  INSERT INTO challan_line(id,company_id,challan_id,line_no,item_id,process_id,quantity,goods_class) VALUES (u(n+1000),u(1),u(n),1,u(item),u(31),q,'INPUT');
  UPDATE challan SET status='ISSUED', number='JW/26-27/'||n, issued_at=now() WHERE id=u(n);
  INSERT INTO stock_movement(id,company_id,kind,challan_line_id,created_by) VALUES (u(n+2000),u(1),'DISPATCH',u(n+1000),u(61)) $$;
CREATE FUNCTION pg_temp.receipt(n int, worker int) RETURNS void LANGUAGE sql AS $$
  INSERT INTO receipt(id,company_id,job_worker_id,received_date,client_request_id,created_by) VALUES (u(n),u(1),u(worker),'2026-06-01',u(n),u(61)) $$;
-- Return line n on receipt r, with movement n+2000.
CREATE FUNCTION pg_temp.back(n int, r int, result text, item int, q numeric, unit int, source int, method text, weighed numeric DEFAULT NULL, conv uuid DEFAULT NULL) RETURNS void LANGUAGE sql AS $$
  INSERT INTO receipt_line(id,company_id,receipt_id,line_no,outcome,received_item_id,quantity,received_unit_id,source_item_id,conversion_method,equivalent_quantity,conversion_id)
    VALUES (u(n),u(1),u(r),n-r,result::"Outcome",u(item),q,u(unit),u(source),method::"ConversionMethod",weighed,conv);
  INSERT INTO stock_movement(id,company_id,kind,receipt_line_id,created_by)
    VALUES (u(n+2000),u(1),(CASE WHEN result IN ('SHORT','PROCESS_LOSS') THEN 'LOSS' ELSE 'RECEIPT' END)::"MovementKind",u(n),u(61)) $$;
-- The first match of a line brings its decision, line+3000.
CREATE FUNCTION pg_temp.match(id int, line int, challan int, q numeric) RETURNS void LANGUAGE sql AS $$
  INSERT INTO match_decision(id,company_id,receipt_line_id,type,client_request_id,decided_by) VALUES (u(line+3000),u(1),u(line),'MANUAL',u(line),u(61)) ON CONFLICT (id) DO NOTHING;
  INSERT INTO match_allocation(id,company_id,match_decision_id,receipt_line_id,challan_line_id,quantity,created_by)
    VALUES (u(id),u(1),u(line+3000),u(line),u(challan+1000),q,u(61)) $$;
CREATE FUNCTION pg_temp.pending(challan int) RETURNS numeric LANGUAGE sql AS $$ SELECT pending FROM challan_line_balance WHERE challan_line_id=u(challan+1000) $$;
CREATE FUNCTION pg_temp.has(holder_code text, item int, cond text DEFAULT 'GOOD') RETURNS numeric LANGUAGE sql AS $$
  SELECT coalesce((SELECT quantity FROM holder_balance b JOIN holder h ON h.id=b.holder_id WHERE h.code=holder_code AND b.item_id=u(item) AND b.condition::text=cond), 0) $$;

-- ===== The 23 checks from the first design =====

SELECT pg_temp.send(101,51,41,100), pg_temp.send(102,51,41,100), pg_temp.send(103,51,41,100), pg_temp.send(104,52,41,100);
SELECT pg_temp.receipt(400,51);
SELECT pg_temp.back(401,400,'GOOD',41,250,21,41,'SAME_UNIT'), pg_temp.back(402,400,'SCRAP',41,6,21,41,'SAME_UNIT'), pg_temp.back(403,400,'SHORT',41,4,21,41,'SAME_UNIT');
SELECT pg_temp.match(501,401,101,90), pg_temp.match(502,402,101,6), pg_temp.match(503,403,101,4), pg_temp.match(504,401,102,100), pg_temp.match(505,401,103,30);
SELECT must('old: one return across three challans, with scrap and short, no challan number',
  (pg_temp.pending(101), pg_temp.pending(102), pg_temp.pending(103), pg_temp.pending(104)) = (0::numeric, 0::numeric, 70::numeric, 100::numeric));
SELECT must_fail('old: cannot match more than was sent', 'not_more_than_sent', 'SELECT pg_temp.match(506,401,101,1)');
SELECT must_fail('old: cannot match more than was received', 'matched_within_received', 'SELECT pg_temp.match(507,401,103,31)');
SELECT must_fail('old: cannot match to another job worker', 'share item and job worker', 'SELECT pg_temp.match(508,401,104,1)');
SELECT must_fail('old: cannot edit a movement', 'permission denied', 'UPDATE stock_movement SET from_quantity=1');
SELECT must_fail('old: cannot delete a movement', 'permission denied', 'DELETE FROM stock_movement');
SELECT must_fail('old: cannot write a balance directly', 'permission denied', 'UPDATE challan_line_balance SET pending=0');
SELECT must_fail('old: cannot edit a line of an issued challan', 'cannot be changed', 'UPDATE challan_line SET quantity=1');
SELECT must_fail('old: cannot delete an issued challan', 'cannot be deleted', 'DELETE FROM challan');
SELECT must_fail('old: cannot cancel with goods still out', 'reverse the dispatch', $q$UPDATE challan SET status='CANCELLED' WHERE id=u(103)$q$);
SELECT must_fail('old: a reversal of the wrong size is refused', 'exactly mirror', $q$INSERT INTO match_allocation(id,company_id,match_decision_id,receipt_line_id,challan_line_id,quantity,reverses_id,reason,created_by) VALUES (u(510),u(1),u(3401),u(401),u(1103),-10,u(505),'x',u(61))$q$);
INSERT INTO match_allocation(id,company_id,match_decision_id,receipt_line_id,challan_line_id,quantity,reverses_id,reason,created_by) VALUES (u(511),u(1),u(3401),u(401),u(1103),-30,u(505),'wrong challan',u(61));
SELECT must('old: a reversal restores pending', pg_temp.pending(103) = 100);
SELECT must_fail('old: cannot reverse the same entry twice', 'reverses_id', $q$INSERT INTO match_allocation(id,company_id,match_decision_id,receipt_line_id,challan_line_id,quantity,reverses_id,reason,created_by) VALUES (u(512),u(1),u(3401),u(401),u(1103),-30,u(505),'again',u(61))$q$);
UPDATE challan SET expected_return_date='2026-09-01' WHERE id=u(103);
SELECT must('old: balances equal a fresh sum of the ledger', NOT EXISTS (SELECT 1 FROM challan_line_balance b WHERE b.pending <>
  (SELECT sum(from_quantity) FROM stock_movement s WHERE s.challan_line_id=b.challan_line_id) - coalesce((SELECT sum(quantity) FROM match_allocation a WHERE a.challan_line_id=b.challan_line_id),0)));

SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;
SELECT sign_in(2, 12);
SELECT must('old: company B sees none of A''s rows', (SELECT (SELECT count(*) FROM challan)+(SELECT count(*) FROM stock_movement)+(SELECT count(*) FROM challan_line_balance)+(SELECT count(*) FROM receipt)+(SELECT count(*) FROM match_allocation)+(SELECT count(*) FROM item WHERE company_id=u(1))) = 0);
SELECT must('old: company B cannot open A''s challan by its id', NOT EXISTS (SELECT 1 FROM challan WHERE id=u(101)));
SELECT must_fail('old: company B cannot add a row for A', 'row-level security', $q$INSERT INTO unit(id,company_id,code,name) VALUES (u(900),u(1),'M','m')$q$);
SELECT must_fail('old: company B cannot use A''s job worker', 'foreign key', $q$INSERT INTO challan(id,company_id,job_worker_id,challan_date,qr_token,client_request_id,created_by) VALUES (u(901),u(2),u(51),'2026-04-01','z',u(901),u(62))$q$);

SELECT sign_in(1, 13, 51);
SELECT must('old: job worker sees only their own challans', (SELECT count(*) FROM challan)=3 AND (SELECT count(*) FROM challan_line)=3 AND (SELECT count(*) FROM challan_line_balance)=3 AND (SELECT count(*) FROM job_worker)=1);
SELECT must('old: job worker sees no ledger and no other members', (SELECT (SELECT count(*) FROM stock_movement)+(SELECT count(*) FROM holder_balance)+(SELECT count(*) FROM match_allocation))=0 AND NOT EXISTS (SELECT 1 FROM membership WHERE user_id<>u(13)));
SELECT must_fail('old: job worker cannot confirm another''s challan', 'only an issued challan', $q$INSERT INTO challan_confirmation(id,company_id,challan_id,source,received_date,recorded_by) VALUES (u(602),u(1),u(104),'JOB_WORKER','2026-04-02',u(63))$q$);
SELECT sign_in(0, 13);
SELECT must('old: login lists only my companies', (SELECT count(*) FROM company)=2 AND (SELECT count(*) FROM membership)=2);
SELECT sign_in(0, 0);
SELECT must('old: with nobody signed in, no rows at all', (SELECT (SELECT count(*) FROM company)+(SELECT count(*) FROM challan)+(SELECT count(*) FROM invite)+(SELECT count(*) FROM app_user)+(SELECT count(*) FROM session)) = 0);

-- ===== Units and items =====

SELECT sign_in(1, 11);
INSERT INTO item_conversion(id,company_id,source_item_id,received_item_id,received_unit_id,factor,created_by) VALUES (u(701),u(1),u(44),u(45),u(21),0.2,u(61));
SELECT pg_temp.send(110,51,44,100), pg_temp.receipt(410,51);
SELECT pg_temp.back(411,410,'GOOD',45,480,21,44,'STANDARD',NULL,u(701)), pg_temp.back(412,410,'SCRAP',46,4,23,44,'SAME_UNIT');
SELECT must('new: 100 kg rod out, 480 pieces at 0.2 kg and 4 kg scrap back: job worker holds 0 kg', pg_temp.has(u(51)::text,44) = 0);
SELECT pg_temp.match(520,411,110,96), pg_temp.match(521,412,110,4);
SELECT must('new: 100 kg rod out, 480 pieces at 0.2 kg and 4 kg scrap back: pending is 0 kg',
  (SELECT (sent,good,scrap,pending) = (100,96,4,0) FROM challan_line_balance WHERE challan_line_id=u(1110)));
SELECT must('new: the store receives 480 pieces and 4 kg scrap, not rod', pg_temp.has('MAIN',45)=480 AND pg_temp.has('MAIN',46,'SCRAP')=4 AND pg_temp.has('MAIN',44)=-100);
SELECT must('new: the return line keeps item, quantity, unit, equivalent and conversion',
  (SELECT (received_item_id,quantity,received_unit_id,equivalent_quantity,conversion_method::text,conversion_factor) = (u(45),480,u(21),96,'STANDARD',0.2) FROM receipt_line WHERE id=u(411)));

SELECT must_fail('new: changing a conversion without a reason is refused', 'needs a reason', $q$INSERT INTO item_conversion(id,company_id,source_item_id,received_item_id,received_unit_id,factor,created_by) VALUES (u(702),u(1),u(44),u(45),u(21),0.21,u(61))$q$);
SELECT must_fail('new: a saved conversion cannot be edited', 'permission denied', 'UPDATE item_conversion SET factor=1');
INSERT INTO item_conversion(id,company_id,source_item_id,received_item_id,received_unit_id,factor,reason,created_by) VALUES (u(703),u(1),u(44),u(45),u(21),0.21,'new drawing, longer pin',u(61));
SELECT must('new: after a change, the old return still says 0.2 and 96 kg', (SELECT (conversion_factor,equivalent_quantity)=(0.2,96) FROM receipt_line WHERE id=u(411)));
SELECT pg_temp.send(111,51,44,100), pg_temp.receipt(420,51);
SELECT must_fail('new: an outdated standard cannot be used on a new return', 'not the current standard', 'SELECT pg_temp.back(421,420,''GOOD'',45,10,21,44,''STANDARD'',NULL,u(701))');
SELECT must_fail('new: different units without a conversion are refused', 'needs a conversion', 'SELECT pg_temp.back(422,420,''GOOD'',45,10,21,44,''SAME_UNIT'')');
SELECT pg_temp.back(423,420,'GOOD',45,400,21,44,'WEIGHED',83.5), pg_temp.back(424,420,'PROCESS_LOSS',44,1.5,23,44,'SAME_UNIT'), pg_temp.back(425,420,'REJECTED',45,20,21,44,'STANDARD',NULL,u(703));
SELECT must('new: a weighed return keeps the weighed quantity and its own factor', (SELECT (equivalent_quantity,conversion_factor,conversion_method::text)=(83.5,0.20875,'WEIGHED') FROM receipt_line WHERE id=u(423)));
SELECT pg_temp.match(530,423,111,83.5), pg_temp.match(531,424,111,1.5), pg_temp.match(532,425,111,4.2);
SELECT must('new: sent = good + scrap + rejected + process loss + short + pending',
  (SELECT (sent,good,scrap,rejected,process_loss,short,pending)=(100,83.5,0,4.2,1.5,0,10.8) FROM challan_line_balance WHERE challan_line_id=u(1111)));
SELECT must('new: process loss never enters the store', pg_temp.has('PROCESS_LOSS',44)=1.5 AND pg_temp.has('MAIN',44)=-200);
SELECT must_fail('new: an item''s unit cannot change once used', 'cannot change once', 'UPDATE item SET unit_id=u(21) WHERE id=u(44)');
SELECT must_fail('new: half a piece is refused', 'decimal places', 'SELECT pg_temp.back(426,420,''GOOD'',45,1.5,21,44,''STANDARD'',NULL,u(703))');
-- Same bolts, sent by count and returned by weight: 200 pieces per kg.
INSERT INTO item_conversion(id,company_id,source_item_id,received_item_id,received_unit_id,factor,created_by) VALUES (u(704),u(1),u(43),u(43),u(23),200,u(61));
SELECT pg_temp.send(112,51,43,1000), pg_temp.receipt(430,51), pg_temp.back(431,430,'GOOD',43,5,23,43,'STANDARD',NULL,u(704));
SELECT must('new: same item returned by weight goes into stock as pieces', pg_temp.has('MAIN',43)=0 AND pg_temp.has(u(51)::text,43)=0);

-- ===== Ledger: every movement has two ends =====

SELECT must_fail('new: a return line cannot be posted twice', 'receipt_line_balance_pkey', $q$INSERT INTO stock_movement(id,company_id,kind,receipt_line_id,created_by) VALUES (u(2999),u(1),'RECEIPT',u(411),u(61))$q$);
SELECT must_fail('new: a short quantity cannot be posted as a receipt', 'does not fit', $q$INSERT INTO stock_movement(id,company_id,kind,receipt_line_id,created_by) VALUES (u(2998),u(1),'RECEIPT',u(403),u(61))$q$);
SELECT must('new: short goods go to Lost, not to our store', (SELECT h.code FROM stock_movement s JOIN holder h ON h.id=s.to_holder_id WHERE s.id=u(2403))='LOST' AND pg_temp.has('LOST',41)=4);
SELECT must('new: every movement has a from and a to holder', NOT EXISTS (SELECT 1 FROM stock_movement WHERE from_holder_id IS NULL OR to_holder_id IS NULL)
  AND (SELECT count(*) FROM information_schema.columns WHERE table_name='stock_movement' AND column_name IN ('from_holder_id','to_holder_id') AND is_nullable='NO')=2);
SELECT pg_temp.send(113,52,41,10,'SUPPLIER'), pg_temp.send(114,52,41,20,'OPENING');
SELECT must('new: direct and opening goods come from Supplier and Opening, not our store', pg_temp.has('SUPPLIER',41)=-10 AND pg_temp.has('OPENING',41)=-20 AND pg_temp.has('MAIN',41)=-400+250);
SELECT must('new: holder balances equal a fresh sum of the ledger', NOT EXISTS (SELECT 1 FROM holder_balance b WHERE b.quantity <>
  coalesce((SELECT sum(to_quantity) FROM stock_movement s WHERE (s.to_holder_id,s.to_item_id,s.to_condition)=(b.holder_id,b.item_id,b.condition)),0)
  - coalesce((SELECT sum(from_quantity) FROM stock_movement s WHERE (s.from_holder_id,s.from_item_id,s.from_condition)=(b.holder_id,b.item_id,b.condition)),0)));

-- ===== Excess return =====

SELECT pg_temp.send(115,52,43,50), pg_temp.receipt(440,52), pg_temp.back(441,440,'GOOD',43,60,23,43,'WEIGHED',60);
SELECT pg_temp.match(540,441,115,50);
SELECT must('new: excess return: all 60 are in the store and 10 stay unmatched', pg_temp.has('MAIN',43)=-50+60 AND pg_temp.has(u(52)::text,43)=-10 AND (SELECT equivalent-matched FROM receipt_line_balance WHERE receipt_line_id=u(441))=10);
SELECT must_fail('new: the extra cannot be forced onto the challan', 'not_more_than_sent', 'SELECT pg_temp.match(541,441,115,10)');
SELECT must_fail('new: keeping the extra needs an explanation', 'excess_note', $q$INSERT INTO match_decision(id,company_id,receipt_line_id,type,client_request_id,decided_by) VALUES (u(3999),u(1),u(441),'EXCESS_KEPT',u(999),u(61))$q$);
SELECT must('new: job worker stock agrees with pending less unmatched returns', NOT EXISTS (
  SELECT 1 FROM job_worker w JOIN holder h ON h.job_worker_id=w.id JOIN holder_balance b ON b.holder_id=h.id AND b.condition='GOOD' WHERE b.quantity <>
    coalesce((SELECT sum(p.pending) FROM challan_line_balance p JOIN challan_line l ON l.id=p.challan_line_id JOIN challan c ON c.id=l.challan_id WHERE c.job_worker_id=w.id AND l.item_id=b.item_id),0)
  - coalesce((SELECT sum(x.equivalent-x.matched) FROM receipt_line_balance x JOIN receipt_line l ON l.id=x.receipt_line_id JOIN receipt r ON r.id=l.receipt_id WHERE r.job_worker_id=w.id AND l.source_item_id=b.item_id),0)));

-- ===== Job worker confirmation =====

SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;
SELECT set_config('app.user_id', '', false);
SELECT must_fail('new: the QR code without a signed-in person confirms nothing', 'sign in before', $q$INSERT INTO challan_confirmation(id,company_id,challan_id,source,received_date,recorded_by) VALUES (u(610),u(1),u(101),'JOB_WORKER','2026-04-02',u(63))$q$);
SELECT sign_in(1, 11);
SELECT must_fail('new: staff cannot confirm in the job worker''s name', 'sign in before', $q$INSERT INTO challan_confirmation(id,company_id,challan_id,source,received_date,recorded_by) VALUES (u(611),u(1),u(101),'JOB_WORKER','2026-04-02',u(63))$q$);
SELECT must_fail('new: staff cannot label their own entry as the job worker''s', 'only this job worker', $q$INSERT INTO challan_confirmation(id,company_id,challan_id,source,received_date,recorded_by) VALUES (u(612),u(1),u(101),'JOB_WORKER','2026-04-02',u(61))$q$);
SELECT must_fail('new: staff backup needs a photo of the signed challan', 'signed challan first', $q$INSERT INTO challan_confirmation(id,company_id,challan_id,source,received_date,recorded_by) VALUES (u(613),u(1),u(101),'STAFF','2026-04-02',u(61))$q$);
INSERT INTO attachment(id,company_id,kind,challan_id,storage_key,mime_type,size_bytes,created_by) VALUES (u(620),u(1),'SIGNED_CHALLAN',u(101),'k1','image/jpeg',1,u(61)),(u(621),u(1),'PHOTO',u(101),'k2','image/jpeg',1,u(61));
SELECT must_fail('new: an ordinary photo is not a signed challan', 'signed challan first', $q$INSERT INTO challan_confirmation(id,company_id,challan_id,source,signed_attachment_id,received_date,recorded_by) VALUES (u(614),u(1),u(101),'STAFF',u(621),'2026-04-02',u(61))$q$);
INSERT INTO challan_confirmation(id,company_id,challan_id,source,signed_attachment_id,received_date,recorded_by) VALUES (u(615),u(1),u(101),'STAFF',u(620),'2026-04-02',u(61));
INSERT INTO challan_confirmation_line(id,company_id,confirmation_id,challan_line_id,received_quantity) VALUES (u(616),u(1),u(615),u(1101),100);
SET CONSTRAINTS challan_confirmation_counted IMMEDIATE; SET CONSTRAINTS challan_confirmation_counted DEFERRED;
SELECT must('new: equal quantities are not a dispute, and the entry is marked as staff', (SELECT dispute_status::text FROM challan WHERE id=u(101))='NONE' AND (SELECT source::text FROM challan_confirmation WHERE id=u(615))='STAFF');

SELECT sign_in(1, 13, 51);
INSERT INTO challan_confirmation(id,company_id,challan_id,source,received_date,recorded_by) VALUES (u(617),u(1),u(102),'JOB_WORKER','2026-04-02',u(63));
INSERT INTO challan_confirmation_line(id,company_id,confirmation_id,challan_line_id,received_quantity) VALUES (u(618),u(1),u(617),u(1102),97);
SET CONSTRAINTS challan_confirmation_counted IMMEDIATE; SET CONSTRAINTS challan_confirmation_counted DEFERRED;
SELECT must('new: a different quantity marks the challan as disputed', (SELECT dispute_status::text FROM challan WHERE id=u(102))='DISPUTED');
SELECT must('new: both numbers are kept and the sent quantity is unchanged', (SELECT (sent_quantity,received_quantity)=(100,97) FROM challan_confirmation_line WHERE id=u(618)) AND (SELECT sent FROM challan_line_balance WHERE challan_line_id=u(1102))=100);
SELECT must('new: job worker sees only items on their own challans', EXISTS (SELECT 1 FROM item WHERE id=u(44)) AND NOT EXISTS (SELECT 1 FROM item WHERE id=u(47)) AND (SELECT count(*) FROM item_conversion)=0);
INSERT INTO audit_event(id,company_id,actor_id,action,entity_type,entity_id) VALUES (u(640),u(1),u(63),'challan.confirm','challan',u(102));
SELECT must('new: the job worker''s confirmation can be logged but the log not read', (SELECT count(*) FROM audit_event)=0);

SELECT sign_in(1, 11);
SELECT must_fail('new: a dispute cannot be cleared by editing the challan', 'only by a confirmation', $q$UPDATE challan SET dispute_status='NONE' WHERE id=u(102)$q$);
SELECT must_fail('new: closing a dispute needs a note', 'resolution_note', $q$INSERT INTO dispute_resolution(id,company_id,challan_id,note,resolved_by) VALUES (u(630),u(1),u(102),' ',u(61))$q$);
INSERT INTO dispute_resolution(id,company_id,challan_id,note,resolved_by) VALUES (u(631),u(1),u(102),'recounted together: 100',u(61));
SELECT must('new: a person closes the dispute with a note; both numbers stay', (SELECT dispute_status::text FROM challan WHERE id=u(102))='RESOLVED' AND (SELECT received_quantity FROM challan_confirmation_line WHERE id=u(618))=97);

-- ===== One-time invite, people =====

INSERT INTO invite(id,company_id,token_hash,phone,role,job_worker_id,expires_at,created_by) VALUES (u(801),u(1),repeat('1',64),'913','JOB_WORKER',u(51),now()+interval '1 day',u(61)),(u(802),u(1),repeat('2',64),'913','JOB_WORKER',u(51),now()-interval '1 day',u(61));
UPDATE invite SET used_at=now() WHERE id=u(801);
SELECT must_fail('new: an invite works only once', 'used, cancelled or expired', 'UPDATE invite SET used_at=now() WHERE id=u(801)');
SELECT must_fail('new: an expired invite does not work', 'used, cancelled or expired', 'UPDATE invite SET used_at=now() WHERE id=u(802)');
SELECT sign_in(0, 0), set_config('app.invite_token_hash', repeat('1',64), false);
SELECT must('new: the secret link finds exactly one invite', (SELECT count(*) FROM invite)=1);
SELECT set_config('app.invite_token_hash', '', false);
SELECT sign_in(2, 12);
SELECT must('new: company B cannot see people who are only in A', (SELECT count(*) FROM app_user)=2 AND NOT EXISTS (SELECT 1 FROM app_user WHERE id IN (u(11),u(14))));
RESET ROLE;
