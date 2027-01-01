# Putting LOOPLOG on the internet

For the person who looks after the server. Do these steps in this order, then run `npm run live:check`.

LOOPLOG is made for one server with one PostgreSQL. A small one is enough to begin with: 2 processors, 4 GB of memory and 40 GB of disk. The PDF needs Chrome, which takes the most memory.

## 1. What the server needs

- Linux, or Windows with PostgreSQL 18, Node.js 24.11 or newer, and Google Chrome
- A Tamil font for the PDF. On Debian or Ubuntu: `apt install fonts-noto-core`
- A name such as `looplog.example.in` that leads to the server
- Only the ports for the web (80 and 443) open to the internet. PostgreSQL and the app itself (port 3000) must not be reachable from outside

Run the app as its own user, not as `root`.

## 2. The database

In `psql`, as the admin of PostgreSQL. Use three different long random passwords:

```sql
CREATE ROLE looplog_owner LOGIN PASSWORD 'first password';
CREATE ROLE looplog_app LOGIN PASSWORD 'second password';
CREATE ROLE looplog_backup LOGIN BYPASSRLS PASSWORD 'third password';
GRANT pg_read_all_data TO looplog_backup;
CREATE DATABASE looplog OWNER looplog_owner TEMPLATE template0 ENCODING 'UTF8' LOCALE 'C' LOCALE_PROVIDER icu ICU_LOCALE 'en-IN';
```

The names of the roles must be exactly these. Do not run `db:setup` on a server: it makes a database for one computer.

## 3. The settings

Make `.env` in the folder of LOOPLOG, and run `chmod 600 .env`:

```
DATABASE_URL="postgresql://looplog_app:SECOND@127.0.0.1:5432/looplog"
DATABASE_BACKUP_URL="postgresql://looplog_backup:THIRD@127.0.0.1:5432/looplog"
APP_URL="https://looplog.example.in"
STORAGE_DIR="/srv/looplog-data/photos"
BACKUP_DIR="/mnt/backup/looplog"
```

Leave out `DATABASE_OWNER_URL`, `DATABASE_ADMIN_URL`, `SAMPLE_PASSWORD` and `ALLOW_NEW_COMPANIES`.

## 4. Install and start

```
npm ci
DATABASE_OWNER_URL="postgresql://looplog_owner:FIRST@127.0.0.1:5432/looplog" npm run db:migrate
npm run build
npm start -- -H 127.0.0.1
```

`-H 127.0.0.1` keeps the app away from the internet; only the web server in front of it can reach it. Let the system start it again after a restart, for example with `systemd`.

Never run `npm run db:seed` on a server. The sample logins have known phone numbers.

## 5. HTTPS in front of it

Use a web server that gets a certificate by itself. With Caddy, this is the whole file:

```
looplog.example.in {
    request_body {
        max_size 12MB
    }
    reverse_proxy 127.0.0.1:3000
}
```

With another web server, take care of these:

- People who open `http://` are sent to `https://`.
- It adds the address of the visitor at the end of `X-Forwarded-For`, and sets `X-Forwarded-Proto`. LOOPLOG counts wrong passwords for each address.
- It passes on all headers of LOOPLOG, and lets 12 MB through for photos.
- It allows long headers in an answer, 16 KB. The address that opens WhatsApp holds the whole message. With nginx: `proxy_buffer_size 16k; proxy_buffers 8 16k;`

## 6. Your company

1. Add `ALLOW_NEW_COMPANIES="true"` to `.env`, and start the app again.
2. Open `/setup` and make your company.
3. Take the line out, and start the app again. Otherwise anybody can start a company on your server.

## 7. Backup

Make it run every day, as in [Backup and restore](backup.md). Then run `backup:check` on the first one.

## 8. Check

```
npm run live:check
```

It must say "Ready for people to use." Run it again after every change on the server.

## A new version

1. `npm run backup`
2. Get the new version, then `npm ci`
3. `DATABASE_OWNER_URL="…" npm run db:migrate`
4. `npm run build`, then start the app again
5. `npm run live:check`

## Before real goods are in it

These are not for a computer to decide:

- Let your accountant look at the challan, the report and the return limits (1 year and 3 years). LOOPLOG files nothing, and it does not know if the Commissioner gave you more time.
- Let somebody who speaks Tamil every day read the Tamil words. `npm run words` makes an Excel file for that.
- Tell the people whose names and phone numbers you enter what you use them for.

## If something is wrong

| What you see | What to do |
|---|---|
| A phone is lost | "People and phones", log out this phone |
| An owner forgot the password | `npm run owner:reset -- 9876543210` on the server |
| `/api/health` says `{"ok":false}` | The database does not answer, or `DATABASE_URL` has a login that may do too much. The app prints which |
| The PDF has empty boxes | The Tamil font is missing. See step 1 |
| The disk or the database is lost | [Backup and restore](backup.md) |
