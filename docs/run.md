# How to run LOOPLOG

## You need

- Node.js 24.11 or newer
- PostgreSQL 18 or newer, installed. It does not have to be running
- Google Chrome, for the browser tests only

## First time

```
npm install
npm run db:setup
npm run db:seed
npm run dev
```

Open http://localhost:3000. Check the database at http://localhost:3000/api/health; it should say `{"ok":true}`.

`db:setup` creates a separate database inside this folder (`.local/pg`, port 55433). It does not touch any other PostgreSQL on the computer. If PostgreSQL is not found, set `PG_BIN` to its `bin` folder.

To try it on a phone on the same Wi-Fi, stop `npm run dev`, run `npm run build` and `npm start`, then open `http://<this computer's IP address>:3000` on the phone. Development mode does not serve other devices.

## Every day

| Command | What it does |
|---|---|
| `npm run db:start` | Start the database (needed after a restart) |
| `npm run dev` | Start the app for development |
| `npm run db:stop` | Stop the database |

## Checks

| Command | What it does |
|---|---|
| `npm run check` | Lint, types, unit tests and database tests |
| `npm run build` then `npm run test:e2e` | Browser tests, phone and desktop size |

Tests make their own temporary databases. They never touch your data.

## Passwords

`db:setup` writes random passwords to `.env`. Git ignores every `.env` file except `.env.example`, which has no real values. Never put a password or API key in any other file.

In production, set `DATABASE_URL` (role `looplog_app`) for the app and `DATABASE_OWNER_URL` (role `looplog_owner`) only while running migrations. Leave `DATABASE_ADMIN_URL` empty.

## Sample data

`npm run db:seed` adds two made-up companies whose names start with "SAMPLE". Running it again changes nothing.
