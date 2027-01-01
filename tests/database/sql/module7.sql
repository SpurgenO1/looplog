-- Module 7 rules in the database itself. 2 companies; 11 owner, 12 job worker, 13 accountant, 14 store, 15 owner of the other company; 61..65 memberships; 51,52 firms.

INSERT INTO company(id,name,address,state_code) VALUES (u(1),'Kaveri','1 Old Street','33'),(u(2),'Vaigai','2 Old Street','33');
INSERT INTO app_user(id,phone,name) VALUES (u(11),'911','Owner A'),(u(12),'912','Worker'),(u(13),'913','Accountant'),(u(14),'914','Store'),(u(15),'915','Owner B');
INSERT INTO unit(id,company_id,code,name,decimals) VALUES (u(21),u(1),'KG','Kilogram',3);
INSERT INTO process(id,company_id,name) VALUES (u(31),u(1),'Cutting');
INSERT INTO item(id,company_id,code,name,unit_id) VALUES (u(41),u(1),'ROD','Rod',u(21));
INSERT INTO job_worker(id,company_id,code,name) VALUES (u(51),u(1),'JW1','Turners'),(u(52),u(1),'JW2','Platers');
INSERT INTO membership(id,company_id,user_id,role,job_worker_id) VALUES (u(61),u(1),u(11),'OWNER',NULL),(u(62),u(1),u(12),'JOB_WORKER',u(51)),(u(63),u(1),u(13),'ACCOUNTANT',NULL),(u(64),u(1),u(14),'STORE',NULL),(u(65),u(2),u(15),'OWNER',NULL);
SELECT must('a new company starts with the rule-based score', (SELECT bool_and(suggestion_method='RULE_SCORE') FROM company));
SET ROLE looplog_app;
SELECT sign_in(1, 11);

-- Challan n has line n+1. Return line n is in entry n-1 or n-2, with movement n+1000.
CREATE FUNCTION pg_temp.send(n int, worker int, q numeric) RETURNS void LANGUAGE sql AS $f$
  INSERT INTO challan(id,company_id,job_worker_id,challan_date,qr_token,client_request_id,created_by) VALUES (u(n),u(1),u(worker),'2026-04-10','q'||n,u(n),u(61));
  INSERT INTO challan_line(id,company_id,challan_id,line_no,item_id,process_id,quantity) VALUES (u(n+1),u(1),u(n),1,u(41),u(31),q);
  UPDATE challan SET status='ISSUED', number='JW/'||n WHERE id=u(n);
  INSERT INTO stock_movement(id,company_id,kind,challan_line_id,created_by) VALUES (u(n+1002),u(1),'DISPATCH',u(n+1),u(61)) $f$;
CREATE FUNCTION pg_temp.back(entry int, worker int, good numeric, scrap numeric) RETURNS void LANGUAGE sql AS $f$
  INSERT INTO receipt(id,company_id,job_worker_id,received_date,client_request_id,created_by) VALUES (u(entry),u(1),u(worker),'2026-05-01',u(entry),u(61));
  INSERT INTO receipt_line(id,company_id,receipt_id,line_no,outcome,received_item_id,quantity,received_unit_id,source_item_id,conversion_method) VALUES
    (u(entry+1),u(1),u(entry),1,'GOOD',u(41),good,u(21),u(41),'SAME_UNIT'),(u(entry+2),u(1),u(entry),2,'SCRAP',u(41),scrap,u(21),u(41),'SAME_UNIT');
  INSERT INTO stock_movement(id,company_id,kind,receipt_line_id,created_by) VALUES (u(entry+1001),u(1),'RECEIPT',u(entry+1),u(61)),(u(entry+1002),u(1),'RECEIPT',u(entry+2),u(61)) $f$;
-- Text of the statements, so that one place writes them.
CREATE FUNCTION pg_temp.run(n int, worker int DEFAULT 51, by int DEFAULT 61) RETURNS text LANGUAGE sql AS $f$
  SELECT format('INSERT INTO match_run(id,company_id,job_worker_id,shown_method,engine_version,config,input,timings,created_by,created_at) VALUES (%L,%L,%L,''FIFO'',''1'',''{}'',''{}'',''{}'',%L,''2020-01-01'');', u(n),u(1),u(worker),u(by)) $f$;
CREATE FUNCTION pg_temp.decide(n int, line int, type text, run int DEFAULT NULL, by int DEFAULT 61, note text DEFAULT NULL) RETURNS text LANGUAGE sql AS $f$
  SELECT format('INSERT INTO match_decision(id,company_id,receipt_line_id,type,match_run_id,note,client_request_id,decided_by,decided_at) VALUES (%L,%L,%L,%L,%L,%L,%L,%L,''2020-01-01'');', u(n),u(1),u(line),type,u(run),note,u(n),u(by)) $f$;
CREATE FUNCTION pg_temp.allot(n int, decision int, line int, challan int, q numeric, by int DEFAULT 61, reverses int DEFAULT NULL) RETURNS text LANGUAGE sql AS $f$
  SELECT format('INSERT INTO match_allocation(id,company_id,match_decision_id,receipt_line_id,challan_line_id,quantity,reverses_id,reason,created_by) VALUES (%L,%L,%L,%L,%L,%L,%L,%L,%L);',
    u(n),u(1),u(decision),u(line),u(challan+1),q,u(reverses),CASE WHEN reverses IS NULL THEN NULL ELSE 'wrong challan' END,u(by)) $f$;
CREATE FUNCTION pg_temp.do(statements text) RETURNS void LANGUAGE plpgsql AS $f$ BEGIN EXECUTE statements; END $f$;
CREATE FUNCTION pg_temp.open(line int) RETURNS text LANGUAGE sql AS $f$ SELECT trim_scale(quantity)||CASE WHEN kept THEN ' kept' ELSE '' END FROM open_return WHERE receipt_line_id=u(line) $f$;

SELECT pg_temp.send(100,51,100), pg_temp.send(110,51,50), pg_temp.send(120,52,30);
SELECT pg_temp.back(200,51,60,10), pg_temp.back(210,51,90,1), pg_temp.back(220,52,31,1);
SELECT pg_temp.do(pg_temp.run(300)||pg_temp.decide(301,201,'ACCEPTED',300)||pg_temp.allot(302,301,201,100,60));
SELECT must('the time of a run and of a decision comes from the database', (SELECT m.created_at > now() - interval '1 hour' AND d.decided_at = m.created_at FROM match_run m JOIN match_decision d ON d.match_run_id = m.id));
SELECT must('matched goods no longer wait, the others do', pg_temp.open(201) IS NULL AND pg_temp.open(202)='10' AND pg_temp.open(211)='90');
COMMIT;

-- ===== A decision is saved whole =====
SELECT must_fail('nothing is added to a decision of an earlier time', 'its own new decision', pg_temp.allot(310,301,201,100,1));
SELECT must_fail('a match cannot use the decision about another line', 'its own new decision', pg_temp.decide(311,202,'MANUAL')||pg_temp.allot(312,311,211,100,1));
SELECT must_fail('a decision to match needs a match', 'does not fit its matches', pg_temp.decide(311,202,'MANUAL')||'SET CONSTRAINTS match_decision_fits IMMEDIATE');
SELECT must_fail('a decision to leave goods open has no match', 'does not fit its matches', pg_temp.decide(311,202,'LEFT_UNMATCHED')||pg_temp.allot(312,311,202,100,1)||'SET CONSTRAINTS match_decision_fits IMMEDIATE');
SELECT must_fail('an accepted suggestion needs its run', 'suggestion_has_run', pg_temp.decide(311,202,'ACCEPTED'));
SELECT must_fail('a changed suggestion needs its run', 'suggestion_has_run', pg_temp.decide(311,202,'CHANGED'));
SELECT must_fail('a run of an earlier time cannot be used again', 'another time or another job worker', pg_temp.decide(311,202,'ACCEPTED',300));
SELECT must_fail('nor the run of another job worker', 'another time or another job worker', pg_temp.run(320,52)||pg_temp.decide(311,202,'ACCEPTED',320));
SELECT must_fail('a saved run gets no new suggestions', 'no new suggestions', $q$INSERT INTO match_suggestion(id,company_id,match_run_id,method,receipt_line_id,quantity,reasons) VALUES (u(321),u(1),u(300),'FIFO',u(201),60,'[]')$q$);
SELECT must_fail('a decision is never changed', 'permission denied', $q$UPDATE match_decision SET type='MANUAL'$q$);
SELECT must_fail('nor a suggestion in the log', 'permission denied', 'DELETE FROM match_suggestion');
SELECT must_fail('goods of one job worker are not matched to the challan of another', 'share item and job worker', pg_temp.decide(311,202,'MANUAL')||pg_temp.allot(312,311,202,120,1));
SELECT must_fail('not more than is still out', 'not_more_than_sent', pg_temp.decide(311,211,'MANUAL')||pg_temp.allot(312,311,211,100,41));
SELECT must_fail('not more than came back', 'matched_within_received', pg_temp.decide(311,202,'MANUAL')||pg_temp.allot(312,311,202,100,11));

-- ===== Who may decide =====
SELECT must_fail('nobody decides in another person''s name', 'only signed-in staff', pg_temp.decide(311,202,'LEFT_UNMATCHED',NULL,64));
SELECT must_fail('nor matches in another person''s name', 'only signed-in staff', pg_temp.decide(311,202,'MANUAL')||pg_temp.allot(312,311,202,100,1,64));
SELECT sign_in(1, 13);
SELECT must('an accountant reads the decisions', (SELECT count(*) FROM match_decision)=1 AND pg_temp.open(202)='10');
SELECT must_fail('but makes none', 'only signed-in staff', pg_temp.decide(311,202,'LEFT_UNMATCHED',NULL,63));
SELECT must_fail('and starts no run', 'only signed-in staff', pg_temp.run(320,51,63));
SELECT must_fail('and takes back no match', 'only signed-in staff', pg_temp.allot(312,301,201,100,-60,63,302));
SELECT sign_in(1, 12, 51);
SELECT must('a job worker reads no decision, run or match', (SELECT (SELECT count(*) FROM match_decision)+(SELECT count(*) FROM match_run)+(SELECT count(*) FROM match_suggestion)+(SELECT count(*) FROM match_allocation))=0);
SELECT must('and only their own returns', (SELECT count(*) FROM open_return WHERE job_worker_id<>u(51))=0);
SELECT must_fail('a job worker decides nothing', 'only signed-in staff', pg_temp.decide(311,202,'LEFT_UNMATCHED',NULL,62));
SELECT sign_in(2, 15);
SELECT must('another company sees nothing of this', (SELECT (SELECT count(*) FROM open_return)+(SELECT count(*) FROM match_decision)+(SELECT count(*) FROM match_run)+(SELECT count(*) FROM match_allocation))=0);
SELECT must_fail('and decides nothing about it', 'only signed-in staff', pg_temp.decide(311,202,'LEFT_UNMATCHED',NULL,65));

-- ===== Goods that stay without a challan =====
SELECT sign_in(1, 14);
SELECT must_fail('only goods without a challan can be kept so', 'nothing is left without a challan', pg_temp.decide(331,201,'EXCESS_KEPT',NULL,64,'why'));
SELECT must_fail('keeping them needs an explanation', 'excess_note', pg_temp.decide(331,222,'EXCESS_KEPT',NULL,64,' '));
SELECT pg_temp.do(pg_temp.decide(332,221,'MANUAL',NULL,64)||pg_temp.allot(333,332,221,120,30,64));
SELECT must('31 came back for 30: 1 has no challan', pg_temp.open(221)='1');
COMMIT;
SELECT pg_temp.do(pg_temp.decide(334,221,'EXCESS_KEPT',NULL,64,'their own rod'));
SELECT must('a person explained the extra 1: it is kept, and the decision holds its quantity', pg_temp.open(221)='1 kept' AND (SELECT kept_quantity=1 AND note='their own rod' FROM match_decision WHERE id=u(334)));
COMMIT;
SELECT pg_temp.do(pg_temp.allot(335,332,221,120,-30,64,333));
SELECT must('after the match is taken back, all 31 wait for a person again', pg_temp.open(221)='31');
SELECT must('and the challan shows them as out again', (SELECT pending=30 AND good=0 FROM challan_line_balance WHERE challan_line_id=u(121)));
COMMIT;
SELECT pg_temp.do(pg_temp.decide(336,222,'EXCESS_KEPT',NULL,64,'their own scrap'));
COMMIT;
SELECT must('kept scrap stays kept', pg_temp.open(222)='1 kept');
SELECT pg_temp.do(pg_temp.decide(337,222,'LEFT_UNMATCHED',NULL,64,'look again'));
SELECT must('a later decision opens it again', pg_temp.open(222)='1');
SELECT must('only a decision to keep goods has a kept quantity', (SELECT bool_and((kept_quantity IS NOT NULL)=(type='EXCESS_KEPT')) FROM match_decision));
COMMIT;
