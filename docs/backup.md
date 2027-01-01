# Backup and restore

A backup is one folder with the database and the photos together. Keep the folder whole. One without the other is of little use.

| Command | What it does |
|---|---|
| `npm run backup` | Makes a backup in `backups/`. People can keep working |
| `npm run backup -- --to E:/looplog --keep 14` | Makes it in another place, and then deletes all but the newest 14 backups there |
| `npm run backup:check -- <folder>` | Puts a backup into a temporary database and checks it. Your data is not touched |
| `npm run restore -- <folder>` | Puts a backup in the place of the database |

The folder has a name such as `looplog-2027-01-01-213005`: the day and the time in India.

## Rules for good backups

1. **Every day, by the computer, not by a person.** See below.
2. **Not only on the same computer.** A broken disk takes both. Copy the folder to another disk or another place, or set `BACKUP_DIR` in `.env` to a folder there.
3. **Check one every month** with `backup:check`, best on another computer. A backup that nobody ever tried is only a hope.
4. **Keep it private.** It has the names, phone numbers, addresses and photos of every company, and the scrambled passwords. Use a disk with a password (BitLocker on Windows). Never put it in git, in a chat or in a mail. Git leaves out the folder `backups/`.

## What the check looks at

- Every file is exactly as it was written (SHA-256).
- Every table has as many rows as on the day of the backup, and all rules of the database are there.
- Every balance is again added up from the stock movements and the matches: who has the goods, what is still out, and what is matched.
- Every photo that the database names is there. If a photo was already missing on that day, both the backup and the check say so.

## Every day by itself

**Windows:** open Task Scheduler, "Create Basic Task", daily, "Start a program":

- Program: `cmd`
- Arguments: `/c npm run backup -- --to E:/looplog --keep 14 >> E:\looplog\backup.log 2>&1`
- Start in: the folder of LOOPLOG

The database must be running at that time. On your own computer that means: `npm run db:start` was run after the last restart.

**Linux:** `crontab -e`, then for 1:30 at night:

```
30 1 * * * cd /srv/looplog && npm run backup -- --to /mnt/backup/looplog --keep 14 >> /var/log/looplog-backup.log 2>&1
```

Look at the newest folder once a week. `npm run live:check` also says if the last backup is older than two days.

## The login for backups, on a server

The login of the app sees only one company at a time, so it cannot make a backup. Make a login that reads everything and changes nothing. Run this once in `psql`, as the admin of PostgreSQL:

```sql
CREATE ROLE looplog_backup LOGIN BYPASSRLS PASSWORD 'a long random password';
GRANT pg_read_all_data TO looplog_backup;
```

Then in `.env`:

```
DATABASE_BACKUP_URL="postgresql://looplog_backup:PASSWORD@127.0.0.1:5432/looplog"
```

With a wrong login the command stops with an error. It never makes an empty or partly empty backup.

On your own computer, leave it empty. The command then uses the admin login that `db:setup` made.

## Restore

Do this when the database is lost or damaged, or when you move to another computer. **Not** for a mistake in an entry: correct that in the app, with a reason.

1. On a new computer, first follow [How to run it](run.md) up to `npm run db:setup`. Do not run `db:seed`.
2. Stop the app.
3. Run `npm run restore -- <folder>`. On a server, `DATABASE_ADMIN_URL` and `DATABASE_OWNER_URL` must be set for this one command.
4. If the database already has companies, the command stops and says so. Add `--replace` if you are sure: `npm run restore -- <folder> --replace`.
5. Start the app.

The backup first goes into a new database and is checked there. Only then does it take the name of the old one. If anything is wrong, nothing changes. **The old database is not deleted**: it stays under a name such as `looplog_before_20270101213005`. Photos are only added, never deleted.

When you are sure that you do not need the old one: `DROP DATABASE looplog_before_20270101213005;` in `psql`.

A backup from an older version of LOOPLOG works too: the restore also brings the tables up to date. A backup from a newer version is refused.

### After a restore

- **Everybody logs in again**, and invite links that were not used no longer work. This is for safety: a phone that was lost after the backup must not be let in again. Job workers need a new link.
- **Passwords and access are as on the day of the backup.** Open "People and phones", and remove again whoever left since then.
- **Type in the challans from after the backup again, in the order of their numbers**, before any new one. They then get the same numbers as on the paper. Without this, a number would be used for two papers. The QR codes on those papers no longer work, so the job worker finds the challan under "Goods to confirm".
- Then the inward entries and the matches from after the backup.
- The activity log of every company says that the data was put back, and from which backup.
