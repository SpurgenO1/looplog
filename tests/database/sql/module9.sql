-- Module 9 rules in the database itself. 2 companies; 11 owner, 12 job worker, 13 accountant, 14 store, 15 owner of the other company; 61..65 memberships; 51 firm; 41 rod.

INSERT INTO company(id,name,address,state_code) VALUES (u(1),'Kaveri','1 Old Street','33'),(u(2),'Vaigai','2 Old Street','33');
INSERT INTO app_user(id,phone,name) VALUES (u(11),'911','Owner A'),(u(12),'912','Worker'),(u(13),'913','Accountant'),(u(14),'914','Store'),(u(15),'915','Owner B');
INSERT INTO unit(id,company_id,code,name,decimals) VALUES (u(21),u(1),'KG','Kilogram',3);
INSERT INTO process(id,company_id,name) VALUES (u(31),u(1),'Cutting');
INSERT INTO item(id,company_id,code,name,unit_id,goods_class) VALUES (u(41),u(1),'ROD','Rod',u(21),'INPUT');
INSERT INTO job_worker(id,company_id,code,name) VALUES (u(51),u(1),'JW1','Turners');
INSERT INTO membership(id,company_id,user_id,role,job_worker_id) VALUES (u(61),u(1),u(11),'OWNER',NULL),(u(62),u(1),u(12),'JOB_WORKER',u(51)),(u(63),u(1),u(13),'ACCOUNTANT',NULL),(u(64),u(1),u(14),'STORE',NULL),(u(65),u(2),u(15),'OWNER',NULL);

-- Text of the statement, so that one place writes it. "hash" is one letter, 64 times.
CREATE FUNCTION pg_temp.batch(n int, by int DEFAULT 61, hash text DEFAULT 'a', kind text DEFAULT 'items', rows int DEFAULT 5, company int DEFAULT 1) RETURNS text LANGUAGE sql AS $f$
  SELECT format('INSERT INTO import_batch(id,company_id,kind,file_name,file_sha256,row_count,created_by,created_at) VALUES (%L,%L,%L,''items.xlsx'',%L,%L,%L,''2099-01-01'');', u(n),u(company),kind,repeat(hash,64),rows,u(by)) $f$;
CREATE FUNCTION pg_temp.do(statements text) RETURNS void LANGUAGE plpgsql AS $f$ BEGIN EXECUTE statements; END $f$;
CREATE FUNCTION pg_temp.agree(by text, company int DEFAULT 1) RETURNS text LANGUAGE sql AS $f$
  SELECT format('UPDATE company SET research_consent_at=''2001-01-01'', research_consent_by=%s WHERE id=%L;', by, u(company)) $f$;
-- Challan n has line n+1 and movement n+2.
CREATE FUNCTION pg_temp.send(n int, day date, source text) RETURNS void LANGUAGE sql AS $f$
  INSERT INTO challan(id,company_id,job_worker_id,challan_date,source,qr_token,client_request_id,created_by) VALUES (u(n),u(1),u(51),day,source::"DispatchSource",'q'||n,u(n),u(61));
  INSERT INTO challan_line(id,company_id,challan_id,line_no,item_id,process_id,quantity) VALUES (u(n+1),u(1),u(n),1,u(41),u(31),10);
  UPDATE challan SET status='ISSUED', number='JW/'||n WHERE id=u(n);
  INSERT INTO stock_movement(id,company_id,kind,challan_line_id,created_by) VALUES (u(n+2),u(1),'DISPATCH',u(n+1),u(61)) $f$;

-- ===== Imports =====
SET ROLE looplog_app;
SELECT sign_in(1, 14);
SELECT pg_temp.do(pg_temp.batch(71, 64));
SELECT must('the time of an import comes from the database', (SELECT created_at=now()::timestamptz(3) FROM import_batch));
SELECT must_fail('the same file twice is refused', 'import_batch_company_id_kind_file_sha256_key', pg_temp.batch(72, 64));
SELECT pg_temp.do(pg_temp.batch(72, 64, 'a', 'job_workers'));
SELECT must('the same file as another kind is fine', (SELECT count(*) FROM import_batch)=2);
SELECT must_fail('an unknown kind is refused', 'import_kind', pg_temp.batch(73, 64, 'b', 'stock'));
SELECT must_fail('a file without rows is refused', 'import_rows', pg_temp.batch(73, 64, 'b', 'items', 0));
SELECT must_fail('a wrong fingerprint is refused', 'import_hash', pg_temp.batch(73, 64, 'z'));
SELECT must_fail('nobody imports in another person''s name', 'only signed-in staff can import', pg_temp.batch(73, 61, 'b'));
SELECT must_fail('an import is never changed', 'permission denied', 'UPDATE import_batch SET file_name=''x''');
SELECT must_fail('nor deleted', 'permission denied', 'DELETE FROM import_batch');
SELECT sign_in(1, 13);
SELECT must_fail('an accountant cannot import', 'only signed-in staff can import', pg_temp.batch(73, 63, 'b'));
SELECT sign_in(1, 12, 51);
SELECT must('a job worker does not see imports', (SELECT count(*) FROM import_batch)=0);
SELECT must_fail('and cannot import', 'only signed-in staff can import', pg_temp.batch(73, 62, 'b'));
SELECT sign_in(2, 15);
SELECT must('another company does not see imports', (SELECT count(*) FROM import_batch)=0);
SELECT must_fail('and cannot add one here', 'only signed-in staff can import', pg_temp.batch(73, 65, 'b'));
RESET ROLE;
SELECT must_fail('not even the owner of the database changes an import by mistake', 'append-only', 'UPDATE import_batch SET file_name=''x''');

-- ===== Permission for research =====
SET ROLE looplog_app;
SELECT sign_in(1, 14);
SELECT must_fail('store staff cannot allow it', 'only a signed-in owner can decide', pg_temp.agree(quote_literal(u(64))));
SELECT must_fail('also not in the name of the owner', 'only a signed-in owner can decide', pg_temp.agree(quote_literal(u(61))));
SELECT sign_in(1, 13);
SELECT must_fail('an accountant cannot allow it', 'only a signed-in owner can decide', pg_temp.agree(quote_literal(u(63))));
SELECT sign_in(1, 11);
SELECT must_fail('without a name it is refused', 'only a signed-in owner can decide', pg_temp.agree('NULL'));
SELECT pg_temp.do(pg_temp.agree(quote_literal(u(61))));
SELECT must('the time comes from the database', (SELECT research_consent_at=now()::timestamptz(3) AND research_consent_by=u(61) FROM company));
SELECT sign_in(1, 14);
SELECT must_fail('store staff cannot stop it', 'only a signed-in owner can decide', 'UPDATE company SET research_consent_at=NULL, research_consent_by=NULL');
SELECT pg_temp.do('UPDATE company SET name=''Kaveri Fasteners''');
SELECT must('other changes of the company still work, and keep the permission', (SELECT name='Kaveri Fasteners' AND research_consent_by=u(61) FROM company));
SELECT sign_in(1, 11);
SELECT pg_temp.do('UPDATE company SET research_consent_at=NULL');
SELECT must('when it stops, the name goes too', (SELECT research_consent_at IS NULL AND research_consent_by IS NULL FROM company));
SELECT sign_in(3, 11);
SELECT must_fail('a new company has not agreed', 'has not agreed', format('INSERT INTO company(id,name,address,research_consent_at) VALUES (%L,''New'',''x'',now())', u(3)));

-- ===== Goods from before LOOPLOG =====
SELECT sign_in(1, 11);
SELECT pg_temp.do(format('INSERT INTO deadline_rule(id,company_id,goods_class,months,alert_days_before,effective_from,created_by) VALUES (%L,%L,''INPUT'',12,''{60,30,7}'',''2017-07-01'',%L)', u(81), u(1), u(61)));
SELECT pg_temp.send(110, india_today()-400, 'OPENING'), pg_temp.send(120, india_today()-3, 'STORE'), pg_temp.send(130, india_today()-3, 'SUPPLIER');
SELECT must('nobody is asked to count them', (SELECT array_agg(challan_id ORDER BY challan_id) FROM challan_arrival WHERE state='WAITING')=ARRAY[u(120),u(130)]);
SELECT must('they have no state of arrival at all', NOT EXISTS (SELECT 1 FROM challan_arrival WHERE challan_id=u(110)));
SELECT must('their limit counts from the old paper', (SELECT limit_state FROM goods_out WHERE challan_id=u(110))='PASSED');
SELECT must('goods from a supplier still count from the challan until someone confirms', (SELECT not_confirmed AND limit_from=india_today()-3 FROM goods_out WHERE challan_id=u(130)));
SELECT must('every issued line has its last day', (SELECT count(last_day) FROM goods_limit)=3);
SELECT sign_in(1, 12, 51);
SELECT must_fail('a job worker cannot confirm them', 'goods from before LOOPLOG are not confirmed',
  format('INSERT INTO challan_confirmation(id,company_id,challan_id,source,received_date,recorded_by) VALUES (%L,%L,%L,''JOB_WORKER'',india_today(),%L)', u(82),u(1),u(110),u(62)));
SELECT sign_in(2, 15);
SELECT must('another company does not see the limits of goods', (SELECT count(*) FROM goods_limit)=0);
RESET ROLE;
