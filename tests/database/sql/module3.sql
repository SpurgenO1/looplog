-- Module 3 rules in the database itself. 1 company; 11,12 people; 61,62 memberships; 21 unit; 31 process; 41 item; 51 job worker.

INSERT INTO company(id,name,address,state_code) VALUES (u(1),'Kaveri','1 Old Street','33');
INSERT INTO app_user(id,phone,name) VALUES (u(11),'911','Owner A'),(u(12),'912','Worker');
INSERT INTO unit(id,company_id,code,name,decimals) VALUES (u(21),u(1),'KG','Kilogram',3);
INSERT INTO process(id,company_id,name,name_ta) VALUES (u(31),u(1),'Plating','முலாம்');
INSERT INTO item(id,company_id,code,name,unit_id,hsn) VALUES (u(41),u(1),'ROD','Rod',u(21),'7214');
INSERT INTO job_worker(id,company_id,code,name,address) VALUES (u(51),u(1),'JW1','Platers','2 Old Street');
INSERT INTO membership(id,company_id,user_id,role,job_worker_id) VALUES (u(61),u(1),u(11),'OWNER',NULL),(u(62),u(1),u(12),'JOB_WORKER',u(51));
SET ROLE looplog_app;
SELECT sign_in(1, 11);
INSERT INTO challan(id,company_id,job_worker_id,challan_date,qr_token,client_request_id,created_by) VALUES (u(100),u(1),u(51),'2026-04-01','q1',u(100),u(61));

-- ===== Drafts =====
SELECT must_fail('a challan without lines cannot be issued', 'at least one line', $q$UPDATE challan SET status='ISSUED', number='JW/1' WHERE id=u(100)$q$);
INSERT INTO challan_line(id,company_id,challan_id,line_no,item_id,process_id,quantity) VALUES (u(101),u(1),u(100),1,u(41),u(31),100);
SELECT must('a line copies the names, unit, HSN and kind of goods', (SELECT (item_code,item_name,unit_code,hsn,process_name,process_name_ta,goods_class::text)=('ROD','Rod','KG','7214','Plating','முலாம்','INPUT') FROM challan_line WHERE id=u(101)));
SELECT must_fail('a taxable value is above zero', 'value_positive', 'UPDATE challan_line SET taxable_value=0 WHERE id=u(101)');
SELECT must_fail('goods cannot be expected before they are sent', 'return_after_sending', $q$UPDATE challan SET expected_return_date='2026-03-31' WHERE id=u(100)$q$);
SELECT must_fail('a draft is deleted, not cancelled', 'not cancelled', $q$UPDATE challan SET status='CANCELLED', number='JW/1' WHERE id=u(100)$q$);
SELECT must_fail('a draft moves no stock', 'issue the challan first', $q$INSERT INTO stock_movement(id,company_id,kind,challan_line_id,created_by) VALUES (u(102),u(1),'DISPATCH',u(101),u(61))$q$);
INSERT INTO attachment(id,company_id,challan_id,storage_key,mime_type,size_bytes,created_by) VALUES (u(120),u(1),u(100),'a','image/jpeg',1,u(61)),(u(121),u(1),u(100),'b','image/jpeg',1,u(61));
DELETE FROM attachment WHERE id=u(120);
SELECT must('a photo of a draft can be removed', NOT EXISTS (SELECT 1 FROM attachment WHERE id=u(120)));
SELECT must_fail('a photo cannot be exchanged', 'permission denied', $q$UPDATE attachment SET storage_key='c'$q$);
SELECT sign_in(1, 12, 51);
SELECT must('a job worker does not see a draft, its lines, its photos or its items', (SELECT (SELECT count(*) FROM challan)+(SELECT count(*) FROM challan_line)+(SELECT count(*) FROM attachment)+(SELECT count(*) FROM item))=0);
SELECT sign_in(1, 11);

-- ===== Issue =====
SELECT must_fail('a challan cannot be issued without moving the stock', 'needs a stock movement', $q$DO $d$ BEGIN
  UPDATE challan SET status='ISSUED', number='JW/1' WHERE id=u(100); SET CONSTRAINTS challan_dispatched IMMEDIATE; END $d$ $q$);
UPDATE item SET name='Steel rod' WHERE id=u(41);
UPDATE job_worker SET address='3 New Street' WHERE id=u(51);
BEGIN;
UPDATE challan SET status='ISSUED', number='JW/1' WHERE id=u(100);
INSERT INTO stock_movement(id,company_id,kind,challan_line_id,created_by) VALUES (u(102),u(1),'DISPATCH',u(101),u(61));
COMMIT;
SELECT must('issuing takes the names as they are at that moment', (SELECT item_name FROM challan_line WHERE id=u(101))='Steel rod' AND (SELECT (from_name,from_address,to_name,to_address)=('Kaveri','1 Old Street','Platers','3 New Street') FROM challan WHERE id=u(100)));
SELECT must('the time of issue comes from the database', (SELECT issued_at > now() - interval '1 minute' FROM challan WHERE id=u(100)));
UPDATE item SET name='Renamed', hsn='7215' WHERE id=u(41);
UPDATE process SET name='Renamed' WHERE id=u(31);
UPDATE job_worker SET name='Renamed', address='Renamed' WHERE id=u(51);
UPDATE company SET name='Renamed', address='Renamed' WHERE id=u(1);
SELECT must('after issue, renaming anything does not change the challan', (SELECT (item_name,hsn,process_name)=('Steel rod','7214','Plating') FROM challan_line WHERE id=u(101)) AND (SELECT (from_name,to_name,to_address)=('Kaveri','Platers','3 New Street') FROM challan WHERE id=u(100)));
SELECT must_fail('the printed names cannot be edited', 'cannot be edited', $q$UPDATE challan SET to_name='X' WHERE id=u(100)$q$);
SELECT must_fail('a line of an issued challan cannot be edited', 'cannot be changed', $q$UPDATE challan_line SET item_name='X' WHERE id=u(101)$q$);
SELECT must_fail('a photo of an issued challan stays', 'append-only', 'DELETE FROM attachment WHERE id=u(121)');
SELECT sign_in(1, 12, 51);
SELECT must('a job worker sees the issued challan with its photo', (SELECT count(*) FROM challan)=1 AND (SELECT count(*) FROM challan_line)=1 AND (SELECT count(*) FROM attachment)=1);
RESET ROLE;
