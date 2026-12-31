-- Module 4 rules in the database itself. 1 company; 11 owner, 12 and 14 job workers, 13 accountant; 61..64 memberships; 51,52 firms.

INSERT INTO company(id,name,address,state_code) VALUES (u(1),'Kaveri','1 Old Street','33');
INSERT INTO app_user(id,phone,name) VALUES (u(11),'911','Owner A'),(u(12),'912','Worker'),(u(13),'913','Accountant'),(u(14),'914','Other worker');
INSERT INTO unit(id,company_id,code,name,decimals) VALUES (u(21),u(1),'KG','Kilogram',3);
INSERT INTO process(id,company_id,name) VALUES (u(31),u(1),'Plating');
INSERT INTO item(id,company_id,code,name,unit_id) VALUES (u(41),u(1),'ROD','Rod',u(21)),(u(42),u(1),'BAR','Bar',u(21));
INSERT INTO job_worker(id,company_id,code,name) VALUES (u(51),u(1),'JW1','Platers'),(u(52),u(1),'JW2','Turners');
INSERT INTO membership(id,company_id,user_id,role,job_worker_id) VALUES (u(61),u(1),u(11),'OWNER',NULL),(u(62),u(1),u(12),'JOB_WORKER',u(51)),(u(63),u(1),u(13),'ACCOUNTANT',NULL),(u(64),u(1),u(14),'JOB_WORKER',u(52));
SET ROLE looplog_app;
SELECT sign_in(1, 11);
INSERT INTO challan(id,company_id,job_worker_id,challan_date,qr_token,client_request_id,created_by) SELECT u(n),u(1),u(51),'2026-04-10','q'||n,u(n),u(61) FROM unnest(ARRAY[100,200,300]) n;
INSERT INTO challan_line(id,company_id,challan_id,line_no,item_id,process_id,quantity) SELECT u(c+i),u(1),u(c),i,u(40+i),u(31),100 FROM unnest(ARRAY[100,200,300]) c, unnest(ARRAY[1,2]) i;
UPDATE challan SET status='ISSUED', number='JW/'||right(id::text,3) WHERE true;
INSERT INTO stock_movement(id,company_id,kind,challan_line_id,created_by) SELECT u(1000+c+i),u(1),'DISPATCH',u(c+i),u(61) FROM unnest(ARRAY[100,200,300]) c, unnest(ARRAY[1,2]) i;

-- The rule about every item is checked at the end of a transaction. These checks run in one long
-- transaction with several people, so each count is checked while its own person is signed in.
-- The two steps of a count: the head, and one line for each item.
CREATE FUNCTION pg_temp.head(n int, challan int, by int, replaces int DEFAULT NULL, day date DEFAULT '2026-04-12') RETURNS text LANGUAGE sql AS $f$
  SELECT format('INSERT INTO challan_confirmation(id,company_id,challan_id,source,received_date,recorded_by,replaces_id,recorded_at) VALUES (%L,%L,%L,''JOB_WORKER'',%L,%L,%L,''2020-01-01'')', u(n),u(1),u(challan),day,u(by),u(replaces)) $f$;

-- ===== The job worker's count =====
SELECT must('nobody counted yet: waiting', (SELECT state FROM challan_arrival WHERE challan_id=u(100))='WAITING');
SELECT sign_in(1, 14, 52);
SELECT must('another job worker sees nothing of it', (SELECT count(*) FROM challan_arrival)=0);
SELECT sign_in(1, 12, 51);
SELECT must('a job worker sees where their challans stand', (SELECT count(*) FROM challan_arrival WHERE state='WAITING')=3);
SELECT must_fail('goods cannot come before they were sent', 'between the challan date and today', pg_temp.head(500,100,62,NULL,'2026-04-09'));
SELECT must_fail('goods cannot come tomorrow', 'between the challan date and today', pg_temp.head(500,100,62,NULL,(now() AT TIME ZONE 'Asia/Kolkata')::date+1));
SELECT must_fail('a count needs quantities', 'a quantity for every line', pg_temp.head(500,100,62)||'; SET CONSTRAINTS challan_confirmation_counted IMMEDIATE');
SELECT must_fail('a count needs every item', 'a quantity for every line', pg_temp.head(500,100,62)||$q$; INSERT INTO challan_confirmation_line(id,company_id,confirmation_id,challan_line_id,received_quantity) VALUES (u(501),u(1),u(500),u(101),100); SET CONSTRAINTS challan_confirmation_counted IMMEDIATE$q$);
DO $$ BEGIN EXECUTE pg_temp.head(510,100,62); END $$;
INSERT INTO challan_confirmation_line(id,company_id,confirmation_id,challan_line_id,sent_quantity,received_quantity) VALUES (u(511),u(1),u(510),u(101),1,100),(u(512),u(1),u(510),u(102),1,100);
SET CONSTRAINTS challan_confirmation_counted IMMEDIATE; SET CONSTRAINTS challan_confirmation_counted DEFERRED;
SELECT must('the time comes from the database, and the sent quantity too', (SELECT recorded_at > now() - interval '1 hour' FROM challan_confirmation WHERE id=u(510)) AND (SELECT bool_and(sent_quantity=100) FROM challan_confirmation_line WHERE confirmation_id=u(510)));
SELECT must('the same quantities: agreed, by the job worker', (SELECT (state,source::text)=('AGREED','JOB_WORKER') FROM challan_arrival WHERE challan_id=u(100)));
SELECT must_fail('there is only one first count', 'replaces_id_key', pg_temp.head(520,100,62));
SELECT must_fail('a count cannot replace one of another challan', 'replaces_id_fkey', pg_temp.head(520,200,62,510));
DO $$ BEGIN EXECUTE pg_temp.head(520,100,62,510); END $$;
INSERT INTO challan_confirmation_line(id,company_id,confirmation_id,challan_line_id,received_quantity) VALUES (u(521),u(1),u(520),u(101),97),(u(522),u(1),u(520),u(102),100);
SET CONSTRAINTS challan_confirmation_counted IMMEDIATE; SET CONSTRAINTS challan_confirmation_counted DEFERRED;
SELECT must('a new count that differs: disputed, and the old count stays', (SELECT state FROM challan_arrival WHERE challan_id=u(100))='DIFFERS' AND (SELECT count(*) FROM challan_confirmation WHERE challan_id=u(100))=2);
SELECT must_fail('a count is replaced only once', 'replaces_id_key', pg_temp.head(530,100,62,510));
SELECT must_fail('a count is never changed', 'permission denied', $q$UPDATE challan_confirmation SET note='x'$q$);
SELECT must_fail('a job worker cannot close a dispute', 'only signed-in staff', $q$INSERT INTO dispute_resolution(id,company_id,challan_id,note,resolved_by) VALUES (u(600),u(1),u(100),'fine',u(62))$q$);

-- ===== Closing, correcting, cancelling =====
SELECT sign_in(1, 13);
SELECT must_fail('an accountant cannot close a dispute', 'only signed-in staff', $q$INSERT INTO dispute_resolution(id,company_id,challan_id,note,resolved_by) VALUES (u(600),u(1),u(100),'fine',u(63))$q$);
SELECT must_fail('nor in the name of the owner', 'only signed-in staff', $q$INSERT INTO dispute_resolution(id,company_id,challan_id,note,resolved_by) VALUES (u(600),u(1),u(100),'fine',u(61))$q$);
SELECT sign_in(1, 11);
INSERT INTO dispute_resolution(id,company_id,challan_id,note,resolved_by,resolved_at) VALUES (u(600),u(1),u(100),'counted together: 100',u(61),'2020-01-01');
SELECT must('closed with a note: settled, at the real time', (SELECT state FROM challan_arrival WHERE challan_id=u(100))='SETTLED' AND (SELECT resolved_at > now() - interval '1 hour' FROM dispute_resolution));
-- The sent quantity is corrected to 95, which nobody has confirmed.
INSERT INTO stock_movement(id,company_id,kind,challan_line_id,from_quantity,reason,created_by) VALUES (u(700),u(1),'DISPATCH',u(101),95,'weighed again',u(61));
INSERT INTO stock_movement(id,company_id,kind,challan_line_id,reverses_id,reason,created_by) VALUES (u(701),u(1),'DISPATCH',u(101),u(1101),'weighed again',u(61));
SELECT must('corrected after the count, to another number: a new count is needed', (SELECT state FROM challan_arrival WHERE challan_id=u(100))='RECOUNT');
INSERT INTO stock_movement(id,company_id,kind,challan_line_id,from_quantity,reason,created_by) VALUES (u(702),u(1),'DISPATCH',u(101),97,'the job worker was right',u(61));
INSERT INTO stock_movement(id,company_id,kind,challan_line_id,reverses_id,reason,created_by) VALUES (u(703),u(1),'DISPATCH',u(101),u(700),'the job worker was right',u(61));
SELECT must('corrected to what the job worker counted: no new count is needed', (SELECT state FROM challan_arrival WHERE challan_id=u(100))='SETTLED');
INSERT INTO stock_movement(id,company_id,kind,challan_line_id,reverses_id,reason,created_by) VALUES (u(704),u(1),'DISPATCH',u(101),u(702),'x',u(61)),(u(705),u(1),'DISPATCH',u(102),u(1102),'x',u(61));
SELECT must_fail('goods that arrived cannot be cancelled', 'confirmed as received', $q$UPDATE challan SET status='CANCELLED' WHERE id=u(100)$q$);
SELECT must('corrected to 0 after goods arrived: a new count is needed', (SELECT state FROM challan_arrival WHERE challan_id=u(100))='RECOUNT');

-- ===== Recorded by staff =====
INSERT INTO attachment(id,company_id,kind,challan_id,storage_key,mime_type,size_bytes,created_by) VALUES (u(800),u(1),'SIGNED_CHALLAN',u(200),'a','image/jpeg',1,u(61)),(u(801),u(1),'SIGNED_CHALLAN',u(100),'b','image/jpeg',1,u(61));
INSERT INTO challan_confirmation(id,company_id,challan_id,source,signed_attachment_id,received_date,recorded_by) VALUES (u(810),u(1),u(200),'STAFF',u(800),'2026-04-12',u(61));
INSERT INTO challan_confirmation_line(id,company_id,confirmation_id,challan_line_id,received_quantity) VALUES (u(811),u(1),u(810),u(201),0),(u(812),u(1),u(810),u(202),0);
SET CONSTRAINTS challan_confirmation_counted IMMEDIATE; SET CONSTRAINTS challan_confirmation_counted DEFERRED;
SELECT must('nothing arrived: disputed, and shown as recorded by staff', (SELECT (state,source::text)=('DIFFERS','STAFF') FROM challan_arrival WHERE challan_id=u(200)));
INSERT INTO stock_movement(id,company_id,kind,challan_line_id,reverses_id,reason,created_by) VALUES (u(820),u(1),'DISPATCH',u(201),u(1201),'x',u(61)),(u(821),u(1),'DISPATCH',u(202),u(1202),'x',u(61));
UPDATE challan SET status='CANCELLED' WHERE id=u(200);
SELECT must('a challan of which nothing arrived can be cancelled, and then stands nowhere', NOT EXISTS (SELECT 1 FROM challan_arrival WHERE challan_id=u(200)));
SELECT must_fail('staff cannot replace the count of the job worker', 'already confirmed', $q$INSERT INTO challan_confirmation(id,company_id,challan_id,source,signed_attachment_id,received_date,recorded_by,replaces_id) VALUES (u(830),u(1),u(100),'STAFF',u(801),'2026-04-12',u(61),u(520))$q$);
SELECT must_fail('nor use the paper of another challan', 'signed challan first', $q$INSERT INTO challan_confirmation(id,company_id,challan_id,source,signed_attachment_id,received_date,recorded_by) VALUES (u(830),u(1),u(300),'STAFF',u(801),'2026-04-12',u(61))$q$);
