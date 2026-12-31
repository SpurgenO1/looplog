-- Module 1 rules in the database itself: they hold even if the app's code has a bug.
-- 1,2 companies; 11-15 people; 51,52 job workers; 61-65 memberships; 71-73 sessions.

INSERT INTO company(id,name,address) VALUES (u(1),'A','x'),(u(2),'B','y');
INSERT INTO app_user(id,phone,name) VALUES (u(11),'911','Owner A'),(u(12),'912','Owner B'),(u(13),'913','Worker'),(u(14),'914','Second owner A'),(u(15),'915','Worker 2');
INSERT INTO job_worker(id,company_id,code,name) VALUES (u(51),u(1),'W1','W1'),(u(52),u(1),'W2','W2');
INSERT INTO membership(id,company_id,user_id,role,job_worker_id) VALUES (u(61),u(1),u(11),'OWNER',NULL),(u(62),u(2),u(12),'OWNER',NULL),
  (u(63),u(1),u(13),'JOB_WORKER',u(51)),(u(64),u(1),u(14),'OWNER',NULL),(u(65),u(1),u(15),'JOB_WORKER',u(52));
INSERT INTO session(id,token_hash,user_id,expires_at) VALUES (u(71),repeat('a',64),u(11),now()+interval '1 day'),(u(72),repeat('b',64),u(12),now()+interval '1 day'),(u(73),repeat('c',64),u(13),now()+interval '1 day');
SET ROLE looplog_app;

-- ===== Secrets =====
SELECT sign_in(1, 11);
SELECT must_fail('a password cannot be stored as plain text', 'password_is_hashed', $q$UPDATE app_user SET password_hash='kaveri-river-88' WHERE id=u(11)$q$);
SELECT must_fail('a login code cannot be stored as plain text', 'token_is_hashed', $q$INSERT INTO session(id,token_hash,user_id,expires_at) VALUES (u(79),'plain-code',u(11),now()+interval '1 day')$q$);
SELECT must_fail('an invite code cannot be stored as plain text', 'token_is_hashed', $q$INSERT INTO invite(id,company_id,token_hash,phone,role,created_by) VALUES (u(80),u(1),'plain-code','999','STORE',u(61))$q$);

-- ===== Invites =====
INSERT INTO invite(id,company_id,token_hash,phone,role,created_by) VALUES (u(81),u(1),repeat('1',64),'999','STORE',u(61));
SELECT must('an invite lasts 7 days', (SELECT expires_at - created_at FROM invite WHERE id=u(81)) = interval '7 days');
SELECT must_fail('an invite cannot last longer than 7 days', 'invite_lasts_7_days', $q$INSERT INTO invite(id,company_id,token_hash,phone,role,expires_at,created_by) VALUES (u(82),u(1),repeat('2',64),'999','STORE',now()+interval '8 days',u(61))$q$);
SELECT must_fail('a false start date does not give an invite more days', 'invite_lasts_7_days', $q$INSERT INTO invite(id,company_id,token_hash,phone,role,created_at,expires_at,created_by) VALUES (u(83),u(1),repeat('3',64),'999','STORE',now()+interval '9 days',now()+interval '15 days',u(61))$q$);
SELECT must_fail('the end date of an invite cannot be moved', 'used, cancelled or expired', 'UPDATE invite SET expires_at=now()+interval ''1 day'' WHERE id=u(81)');
UPDATE invite SET revoked_at=now() WHERE id=u(81);
SELECT must_fail('a cancelled invite does not work', 'used, cancelled or expired', 'UPDATE invite SET used_at=now() WHERE id=u(81)');

-- ===== Signed-in phones =====
SELECT sign_in(1, 13);
INSERT INTO session_access(id,company_id,session_id,membership_id,user_id) VALUES (u(91),u(1),u(73),u(63),u(13));
SELECT sign_in(1, 11);
INSERT INTO session_access(id,company_id,session_id,membership_id,user_id) VALUES (u(92),u(1),u(71),u(61),u(11));
SELECT must_fail('a phone cannot be given another person''s access', 'cannot open this company', 'INSERT INTO session_access(id,company_id,session_id,membership_id,user_id) VALUES (u(93),u(1),u(71),u(64),u(11))');
SELECT must('an owner sees the signed-in phones of the company', (SELECT count(*) FROM session_access)=2);
SELECT must('an owner cannot read the login codes of others', (SELECT count(*) FROM session)=1);
SELECT must_fail('a phone''s access cannot be moved', 'permission denied', 'UPDATE session_access SET membership_id=u(64)');
SELECT sign_in(1, 13, 51);
SELECT must('a job worker sees only their own phone', (SELECT count(*) FROM session_access)=1);
SELECT sign_in(2, 12);
SELECT must('company B sees no phones of company A', (SELECT count(*) FROM session_access)=0);
DELETE FROM session_access;
SELECT sign_in(1, 11);
SELECT must('company B cannot log out a phone of company A', (SELECT count(*) FROM session_access)=2);
DELETE FROM session_access WHERE id=u(91);
SELECT must('an owner can log out a phone', (SELECT count(*) FROM session_access)=1);
UPDATE membership SET disabled_at=now() WHERE id=u(63);
SELECT sign_in(1, 13);
SELECT must_fail('a removed person cannot be signed in again', 'cannot open this company', 'INSERT INTO session_access(id,company_id,session_id,membership_id,user_id) VALUES (u(94),u(1),u(73),u(63),u(13))');

-- ===== At least one owner =====
SELECT sign_in(1, 11);
UPDATE membership SET disabled_at=now() WHERE id=u(64);
SELECT must('one of two owners can be removed', (SELECT count(*) FROM membership WHERE role='OWNER' AND disabled_at IS NULL)=1);
SELECT must_fail('the last owner cannot be removed', 'at least one owner', 'UPDATE membership SET disabled_at=now() WHERE id=u(61)');
SELECT must_fail('the last owner cannot be given another role', 'at least one owner', 'UPDATE membership SET role=''STORE'' WHERE id=u(61)');
SELECT must_fail('a membership cannot be moved to another person', 'cannot move', 'UPDATE membership SET user_id=u(12) WHERE id=u(61)');
SELECT must_fail('a membership cannot be deleted from the app', 'permission denied', 'DELETE FROM membership WHERE id=u(65)');
SELECT sign_in(3, 11);
SELECT must_fail('a company without an owner cannot be saved', 'at least one owner', $q$DO $d$ BEGIN INSERT INTO company(id,name,address) VALUES (u(3),'C','z'); SET CONSTRAINTS company_owner IMMEDIATE; END $d$$q$);

-- ===== Activity log =====
SELECT sign_in(1, 11);
INSERT INTO audit_event(id,company_id,actor_id,action,entity_type,after,created_at) VALUES (u(101),u(1),u(61),'member.remove','membership','{"name":"Password Kumar"}','2001-01-01');
SELECT must('the log uses the real time, not a time sent by the app', (SELECT created_at > now() - interval '1 hour' FROM audit_event WHERE id=u(101)));
SELECT must_fail('nobody can log in another person''s name', 'only for the person who did it', $q$INSERT INTO audit_event(id,company_id,actor_id,action,entity_type) VALUES (u(102),u(1),u(65),'x','x')$q$);
SELECT must_fail('a password cannot be logged', 'never logged', $q$INSERT INTO audit_event(id,company_id,actor_id,action,entity_type,after) VALUES (u(103),u(1),u(61),'x','x','{"password":"p"}')$q$);
SELECT must_fail('a secret code inside other details cannot be logged', 'never logged', $q$INSERT INTO audit_event(id,company_id,actor_id,action,entity_type,before) VALUES (u(104),u(1),u(61),'x','x','{"list":[{"inviteToken":"p"}]}')$q$);
SELECT must_fail('the app cannot edit the log', 'permission denied', 'UPDATE audit_event SET action=''y''');
SELECT must_fail('the app cannot delete from the log', 'permission denied', 'DELETE FROM audit_event');
SELECT must_fail('the app cannot empty the log', 'permission denied', 'TRUNCATE audit_event');
SELECT sign_in(2, 12);
SELECT must('company B cannot read the log of company A', (SELECT count(*) FROM audit_event)=0);
RESET ROLE;
