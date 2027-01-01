-- Module 8 rules in the database itself. 2 companies; 11 owner, 12 job worker, 13 accountant, 14 store, 15 owner of the other company; 61..65 memberships; 51,52 firms; 41 rod, 42 die, 43 machine.

INSERT INTO company(id,name,address,state_code) VALUES (u(1),'Kaveri','1 Old Street','33'),(u(2),'Vaigai','2 Old Street','33');
INSERT INTO app_user(id,phone,name) VALUES (u(11),'911','Owner A'),(u(12),'912','Worker'),(u(13),'913','Accountant'),(u(14),'914','Store'),(u(15),'915','Owner B');
INSERT INTO unit(id,company_id,code,name,decimals) VALUES (u(21),u(1),'KG','Kilogram',3);
INSERT INTO process(id,company_id,name) VALUES (u(31),u(1),'Cutting');
INSERT INTO item(id,company_id,code,name,unit_id,goods_class) VALUES (u(41),u(1),'ROD','Rod',u(21),'INPUT'),(u(42),u(1),'DIE','Die',u(21),'EXEMPT_TOOLING'),(u(43),u(1),'LATHE','Lathe',u(21),'CAPITAL_GOODS');
INSERT INTO job_worker(id,company_id,code,name) VALUES (u(51),u(1),'JW1','Turners'),(u(52),u(1),'JW2','Platers');
INSERT INTO membership(id,company_id,user_id,role,job_worker_id) VALUES (u(61),u(1),u(11),'OWNER',NULL),(u(62),u(1),u(12),'JOB_WORKER',u(51)),(u(63),u(1),u(13),'ACCOUNTANT',NULL),(u(64),u(1),u(14),'STORE',NULL),(u(65),u(2),u(15),'OWNER',NULL);

-- Text of the statements, so that one place writes them.
CREATE FUNCTION pg_temp.rule(n int, class text, months int, days int[] DEFAULT '{60,30,7}', from_day date DEFAULT '2017-07-01', by int DEFAULT 61) RETURNS text LANGUAGE sql AS $f$
  SELECT format('INSERT INTO deadline_rule(id,company_id,goods_class,months,alert_days_before,effective_from,created_by,created_at) VALUES (%L,%L,%L,%L,%L,%L,%L,''2099-01-01'');', u(n),u(1),class,months,days,from_day,u(by)) $f$;
CREATE FUNCTION pg_temp.remind(n int, by int DEFAULT 61, message text DEFAULT 'Please send them back') RETURNS text LANGUAGE sql AS $f$
  SELECT format('INSERT INTO reminder_log(id,company_id,job_worker_id,message,opened_by,opened_at) VALUES (%L,%L,%L,%L,%L,''2099-01-01'');', u(n),u(1),u(51),message,u(by)) $f$;
CREATE FUNCTION pg_temp.do(statements text) RETURNS void LANGUAGE plpgsql AS $f$ BEGIN EXECUTE statements; END $f$;
-- Challan n has line n+1 and movement n+2.
CREATE FUNCTION pg_temp.send(n int, worker int, item int, day date, q numeric DEFAULT 10, expected date DEFAULT NULL, source text DEFAULT 'STORE') RETURNS void LANGUAGE sql AS $f$
  INSERT INTO challan(id,company_id,job_worker_id,challan_date,expected_return_date,source,qr_token,client_request_id,created_by) VALUES (u(n),u(1),u(worker),day,expected,source::"DispatchSource",'q'||n,u(n),u(61));
  INSERT INTO challan_line(id,company_id,challan_id,line_no,item_id,process_id,quantity) VALUES (u(n+1),u(1),u(n),1,u(item),u(31),q);
  UPDATE challan SET status='ISSUED', number='JW/'||n WHERE id=u(n);
  INSERT INTO stock_movement(id,company_id,kind,challan_line_id,created_by) VALUES (u(n+2),u(1),'DISPATCH',u(n+1),u(61)) $f$;

-- ===== The day on which goods must be back =====
SELECT must('12 months from 1 January end on 31 December', last_day_to_return('2026-01-01',12)='2026-12-31');
SELECT must('36 months from 1 April end on 31 March', last_day_to_return('2026-04-01',36)='2029-03-31');
SELECT must('a 29 February never gives a day too many', last_day_to_return('2024-02-29',12)='2025-02-27');
SELECT must('the last day of a month never gives a day too many', last_day_to_return('2026-08-31',6)='2027-02-27');
SELECT must('without months there is no last day', last_day_to_return('2026-01-01',NULL) IS NULL);

-- ===== Who may change a limit, and to what =====
SET ROLE looplog_app;
SELECT sign_in(1, 11);
SELECT pg_temp.do(pg_temp.rule(71,'INPUT',12)||pg_temp.rule(72,'CAPITAL_GOODS',36)||pg_temp.rule(73,'EXEMPT_TOOLING',NULL));
SELECT must('the time of a limit comes from the database', (SELECT bool_and(created_at BETWEEN now() - interval '1 minute' AND now() + interval '1 minute') FROM deadline_rule));
SELECT must_fail('0 months is refused', 'months_positive', pg_temp.rule(74,'INPUT',0));
SELECT must_fail('more than 10 years is refused', 'months_limit', pg_temp.rule(74,'INPUT',121));
SELECT must_fail('no alert day is refused', 'alert_days_good', pg_temp.rule(74,'INPUT',12,'{}'));
SELECT must_fail('the largest alert day comes first', 'alert_days_good', pg_temp.rule(74,'INPUT',12,'{7,30}'));
SELECT must_fail('the same alert day twice is refused', 'alert_days_good', pg_temp.rule(74,'INPUT',12,'{30,30}'));
SELECT must_fail('an alert on the day itself is refused', 'alert_days_good', pg_temp.rule(74,'INPUT',12,'{30,0}'));
SELECT must_fail('an empty place between alert days is refused', 'alert_days_good', pg_temp.rule(74,'INPUT',12,'{30,NULL}'));
SELECT must_fail('more than 5 alert days are refused', 'alert_days_good', pg_temp.rule(74,'INPUT',12,'{60,50,40,30,20,10}'));
SELECT must_fail('a saved limit is never changed', 'permission denied', 'UPDATE deadline_rule SET months=99');
SELECT must_fail('nor deleted', 'permission denied', 'DELETE FROM deadline_rule');
SELECT must_fail('nobody changes a limit in another person''s name', 'only a signed-in owner', pg_temp.rule(74,'INPUT',24,'{60}','2017-07-01',64));
SELECT sign_in(1, 14);
SELECT must_fail('store staff cannot change a limit', 'only a signed-in owner', pg_temp.rule(74,'INPUT',24,'{60}','2017-07-01',64));
SELECT sign_in(1, 13);
SELECT must_fail('an accountant cannot change a limit', 'only a signed-in owner', pg_temp.rule(74,'INPUT',24,'{60}','2017-07-01',63));
SELECT sign_in(2, 15);
SELECT must('another company does not see the limits', (SELECT count(*) FROM deadline_rule)=0);
SELECT must_fail('and cannot change them', 'only a signed-in owner', pg_temp.rule(74,'INPUT',24,'{60}','2017-07-01',65));

-- ===== Reminders =====
SELECT sign_in(1, 14);
SELECT pg_temp.do(pg_temp.remind(81,64));
SELECT must('the time of a reminder comes from the database', (SELECT opened_at=now()::timestamptz(3) FROM reminder_log));
SELECT must_fail('a reminder has words', 'reminder_message', pg_temp.remind(82,64,' '));
SELECT must_fail('nobody opens a reminder in another person''s name', 'only signed-in staff', pg_temp.remind(82,61));
SELECT must_fail('a reminder is never changed', 'permission denied', 'UPDATE reminder_log SET message=''x''');
SELECT sign_in(1, 13);
SELECT must('an accountant reads the reminders', (SELECT count(*) FROM reminder_log)=1);
SELECT must_fail('but opens none', 'only signed-in staff', pg_temp.remind(82,63));
SELECT sign_in(1, 12, 51);
SELECT must('a job worker reads no reminder and no limit', (SELECT (SELECT count(*) FROM reminder_log)+(SELECT count(*) FROM deadline_rule))=0);
SELECT must_fail('and opens no reminder', 'only signed-in staff', pg_temp.remind(82,62));
SELECT sign_in(2, 15);
SELECT must('another company reads no reminder', (SELECT count(*) FROM reminder_log)=0);

-- ===== What is out =====
SELECT sign_in(1, 11);
-- 100 challans of rod on 100 days, around the day on which 12 months end.
SELECT pg_temp.send(1000+10*n, 51, 41, india_today()-300-n) FROM generate_series(1,100) n;
CREATE TEMP VIEW o AS SELECT *, last_day_to_return(challan_date,12) AS should FROM goods_out WHERE item_id=u(41) AND job_worker_id=u(51);
SELECT must('there are challans before, in and after the alert days', (SELECT count(*) FILTER (WHERE limit_state IS NULL)>0 AND count(*) FILTER (WHERE limit_state='PASSED')>0 AND count(*) FILTER (WHERE limit_state='NEAR') BETWEEN 59 AND 63 AND count(*)=100 FROM o)); -- mostly 61; days share a last day at the end of short months
SELECT must('each has the last day of 12 months', (SELECT bool_and(last_day=should AND days_left=should-india_today() AND limit_from=challan_date) FROM o));
SELECT must('near from the first alert day to the last day, and past from the day after', (SELECT bool_and(limit_state IS NOT DISTINCT FROM CASE WHEN should<india_today() THEN 'PASSED' WHEN should-60<=india_today() THEN 'NEAR' END) FROM o));
SELECT must('the newest alert day is the day to look at', (SELECT bool_and(alert_since IS NOT DISTINCT FROM CASE WHEN should<india_today() THEN should+1 WHEN should-7<=india_today() THEN should-7 WHEN should-30<=india_today() THEN should-30 WHEN should-60<=india_today() THEN should-60 END) FROM o));
SELECT must('the age is counted from the challan date', (SELECT bool_and(age=india_today()-challan_date) FROM o));

SELECT pg_temp.send(3000,52,42,'2018-01-01'), pg_temp.send(3010,52,43,'2024-01-01');
SELECT must('a die that is out since 2018 has no limit', (SELECT last_day IS NULL AND days_left IS NULL AND limit_state IS NULL AND alert_since IS NULL FROM goods_out WHERE challan_id=u(3000)));
SELECT must('a machine has 36 months', (SELECT last_day='2026-12-31' FROM goods_out WHERE challan_id=u(3010)));
SELECT pg_temp.send(3020,52,42,india_today()-9,10,india_today()-1), pg_temp.send(3030,52,42,india_today()-9,10,india_today());
SELECT must('expected yesterday: 1 day late, since today', (SELECT late_days=1 AND alert_since=india_today() FROM goods_out WHERE challan_id=u(3020)));
SELECT must('expected today: not late yet', (SELECT late_days IS NULL AND alert_since IS NULL FROM goods_out WHERE challan_id=u(3030)));
COMMIT;

-- ===== Which limit counts =====
SELECT pg_temp.do(pg_temp.rule(75,'EXEMPT_TOOLING',6,'{10}','2026-04-01'));
COMMIT;
SELECT pg_temp.send(3040,52,42,'2026-03-31'), pg_temp.send(3050,52,42,'2026-04-01');
SELECT must('goods sent before the day of a new limit keep the old one', (SELECT last_day IS NULL FROM goods_out WHERE challan_id=u(3040)));
SELECT must('goods sent on that day get the new one', (SELECT last_day='2026-09-30' FROM goods_out WHERE challan_id=u(3050)));
SELECT pg_temp.do(pg_temp.rule(76,'EXEMPT_TOOLING',8,'{10}','2026-04-01'));
SELECT must('of two limits with the same day, the one saved last counts', (SELECT last_day='2026-11-30' FROM goods_out WHERE challan_id=u(3050)));
SELECT pg_temp.do(pg_temp.rule(77,'EXEMPT_TOOLING',3,'{10}','2026-01-01'));
SELECT must('a limit for earlier days, saved later, leaves later goods alone', (SELECT last_day='2026-11-30' FROM goods_out WHERE challan_id=u(3050)));
SELECT must('and counts from its own day', (SELECT last_day='2026-06-29' FROM goods_out WHERE challan_id=u(3040)));
SELECT must('a change for one kind of goods leaves the others alone', (SELECT last_day='2026-12-31' FROM goods_out WHERE challan_id=u(3010)));

-- ===== Who sees it =====
SELECT sign_in(1, 13);
SELECT must('an accountant sees all that is out', (SELECT count(*) FROM goods_out)=106 AND (SELECT sum(quantity) FROM goods_held)=1060);
SELECT sign_in(1, 12, 51);
SELECT must('a job worker sees only their own goods', (SELECT count(*) FROM goods_out WHERE job_worker_id<>u(51))=0 AND (SELECT count(*) FROM goods_out)=100 AND (SELECT sum(quantity) FROM goods_held)=1000);
SELECT must('and not our limits', (SELECT count(*) FROM goods_out WHERE last_day IS NOT NULL OR limit_state IS NOT NULL)=0);
SELECT sign_in(2, 15);
SELECT must('another company sees nothing of this', (SELECT (SELECT count(*) FROM goods_out)+(SELECT count(*) FROM goods_held))=0);
COMMIT;
