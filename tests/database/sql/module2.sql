-- Module 2 rules in the database itself. 1 company; 11 owner; 61 membership; 21-23 units; 41-43 items; 51 job worker.

INSERT INTO company(id,name,address) VALUES (u(1),'A','x');
INSERT INTO app_user(id,phone,name) VALUES (u(11),'911','Owner A');
INSERT INTO membership(id,company_id,user_id,role) VALUES (u(61),u(1),u(11),'OWNER');
SET ROLE looplog_app;
SELECT sign_in(1, 11);
INSERT INTO unit(id,company_id,code,name,decimals) VALUES (u(21),u(1),'PCS','Pieces',0),(u(22),u(1),'KG','Kilogram',3),(u(23),u(1),'SPARE','Not used',0);
INSERT INTO item(id,company_id,code,name,unit_id) VALUES (u(41),u(1),'ROD','Rod',u(22)),(u(42),u(1),'PIN','Pin',u(21));
INSERT INTO job_worker(id,company_id,code,name) VALUES (u(51),u(1),'JW1','Platers');

-- ===== Codes and names =====
SELECT must_fail('a code in small letters is refused, so ROD and rod cannot both exist', 'item_code_form', $q$INSERT INTO item(id,company_id,code,name,unit_id) VALUES (u(49),u(1),'rod','Rod',u(22))$q$);
SELECT must_fail('the same item code cannot be used twice', 'duplicate key', $q$INSERT INTO item(id,company_id,code,name,unit_id) VALUES (u(49),u(1),'ROD','Other',u(22))$q$);
SELECT must_fail('an item needs a name', 'item_has_name', $q$INSERT INTO item(id,company_id,code,name,unit_id) VALUES (u(49),u(1),'X',' ',u(22))$q$);
SELECT must_fail('an HSN code has 4, 6 or 8 digits', 'item_hsn_form', $q$UPDATE item SET hsn='73A' WHERE id=u(41)$q$);
SELECT must_fail('a job worker needs a name', 'job_worker_has_name', $q$UPDATE job_worker SET name='' WHERE id=u(51)$q$);
SELECT must('a new job worker has a place in the stock ledger', (SELECT count(*) FROM holder WHERE job_worker_id=u(51) AND type='JOB_WORKER')=1);

-- ===== Conversions =====
SELECT must_fail('the same item in the same unit needs no conversion', 'needs no conversion', 'INSERT INTO item_conversion(id,company_id,source_item_id,received_item_id,received_unit_id,factor,created_by) VALUES (u(70),u(1),u(41),u(41),u(22),2,u(61))');
SELECT must_fail('another item is counted in its own unit', 'in its own unit', 'INSERT INTO item_conversion(id,company_id,source_item_id,received_item_id,received_unit_id,factor,created_by) VALUES (u(70),u(1),u(41),u(42),u(22),2,u(61))');
SELECT must_fail('a conversion is above zero', 'factor_positive', 'INSERT INTO item_conversion(id,company_id,source_item_id,received_item_id,received_unit_id,factor,created_by) VALUES (u(70),u(1),u(41),u(42),u(21),0,u(61))');
INSERT INTO item_conversion(id,company_id,source_item_id,received_item_id,received_unit_id,factor,created_by) VALUES (u(71),u(1),u(41),u(42),u(21),0.2,u(61));
SELECT must_fail('a change needs a reason', 'needs a reason', 'INSERT INTO item_conversion(id,company_id,source_item_id,received_item_id,received_unit_id,factor,created_by) VALUES (u(72),u(1),u(41),u(42),u(21),0.21,u(61))');
SELECT must_fail('a saved conversion cannot be edited', 'permission denied', 'UPDATE item_conversion SET factor=0.3');

-- ===== Units =====
UPDATE unit SET code='BOX', name='Box' WHERE id=u(23);
SELECT must('an unused unit can be renamed', (SELECT code FROM unit WHERE id=u(23))='BOX');
SELECT must_fail('a used unit keeps its code (returned item)', 'once it is used', 'UPDATE unit SET code=''NOS'' WHERE id=u(21)');
SELECT must_fail('a used unit keeps its code (sent item)', 'once it is used', 'UPDATE unit SET code=''LB'' WHERE id=u(22)');
SELECT must_fail('an item keeps its unit once it has a conversion', 'once it is used', 'UPDATE item SET unit_id=u(21) WHERE id=u(41)');
SELECT must_fail('lists cannot be deleted from', 'permission denied', 'DELETE FROM item WHERE id=u(42)');
RESET ROLE;
