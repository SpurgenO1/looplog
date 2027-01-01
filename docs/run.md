# How to run LOOPLOG

## You need

- Node.js 24.11 or newer
- PostgreSQL 18 or newer, installed. It does not have to be running
- Google Chrome. The app uses it to make the challan PDF, and the browser tests use it too. If it is not in the usual place, set `CHROME_PATH` in `.env`

## First time

```
npm install
npm run db:setup
npm run db:seed
npm run dev
```

Open http://localhost:3000. Check the database at http://localhost:3000/api/health; it should say `{"ok":true}`.

`db:setup` creates a separate database inside this folder (`.local/pg`, port 55433). It does not touch any other PostgreSQL on the computer. If PostgreSQL is not found, set `PG_BIN` to its `bin` folder.

To try it on a phone on the same Wi-Fi:

1. In `.env`, add `APP_URL="http://<this computer's IP address>:3000"`, so invite links and QR codes open on the phone.
2. Stop `npm run dev`. Run `npm run build`, then `npm start`. Development mode does not serve other devices.
3. Open that address on the phone.

## After getting a new version

```
npm install
npm run db:setup
npm run db:seed
```

`db:setup` keeps your data and only adds what is new. Stop `npm run dev` first and start it again afterwards.

## Photos

Photos of challans and inward entries are saved in the `storage` folder, which is not in git. To keep them somewhere else, set `STORAGE_DIR` in `.env`. `npm run backup` saves them together with the database.

Imported Excel files are not kept. The activity log has the name of the file and what was added.

## Every day

| Command | What it does |
|---|---|
| `npm run db:start` | Start the database (needed after a restart) |
| `npm run dev` | Start the app for development |
| `npm run db:stop` | Stop the database |
| `npm run backup` | Save the database and the photos in one folder. [More about it](backup.md) |
| `npm run backup:check -- <folder>` | Prove that a backup is good |
| `npm run restore -- <folder>` | Put a backup in the place of the database |
| `npm run owner:reset -- 9876543210` | Give an owner who forgot the password a temporary one |

## Checks

| Command | What it does |
|---|---|
| `npm run check` | Lint, types, unit tests and database tests |
| `npm run build` then `npm run test:e2e` | Browser tests, phone and desktop size |
| `npm run samples` | Makes the sample Excel files in `samples/` again |
| `npm run words` | Makes an Excel file with every English and Tamil sentence. Write better Tamil in the last column, then `npm run words -- looplog-words.xlsx` puts it into the app |
| `npm run live:check` | For a server: says which settings are not safe yet. [Putting it on the internet](go-live.md) |
| `npm run match:try` | Shows what the three matching methods suggest for made-up cases, and why. `npm run match:try -- 15` shows one case, and `npm run match:try -- 15 ta` gives the reasons in Tamil |

Tests make their own temporary databases. They never touch your data. If the computer goes to sleep or runs on a low battery during the browser tests, some fail. Plug it in, then run `npx playwright test --last-failed`.

## Passwords

`db:setup` writes random passwords to `.env`. Git ignores every `.env` file except `.env.example`, which has no real values. Never put a password or API key in any other file.

For a server, follow [Putting LOOPLOG on the internet](go-live.md).

## Sample data

`npm run db:seed` adds two made-up companies whose names start with "SAMPLE", and prints a login for each role. The password is random, made on your computer, and kept in `.env` as `SAMPLE_PASSWORD`.

| Role | Mobile number | Company |
|---|---|---|
| Owner | 00000 00001 | SAMPLE Kaveri Fasteners |
| Store staff | 00000 00011 | SAMPLE Kaveri Fasteners |
| Accountant | 00000 00012 | SAMPLE Kaveri Fasteners |
| Job worker | 00000 00013, by the one-time link that `db:seed` prints | SAMPLE Kaveri Fasteners |
| Owner | 00000 00002 | SAMPLE Vaigai Tools |

Each sample company has five items (rod, pin, rod scrap, a cutting die and a plating jig), one rule (1 PCS of pin uses 0.2 KG of rod), two processes, one or two job workers, four issued challans and one draft. On one of the challans of SAMPLE Kaveri Fasteners, the job worker counted 195 of 200 pins, so there is a difference to look at. Of the same pins, 150 good and 3 rejected came back, as a sample inward entry. It waits to be matched: press "Inward entries to match" on the home page.

Two of the challans are for the alerts. A plating jig at Sample Platers should have come back three days before you first ran the command. 40 KG of rod at Sample Turning Works was sent about 11 months earlier, so its limit of 12 months is near. Sample Platers has a mobile number, so you can open a reminder. The number is made up: put your own number in the list of job workers to see the message in a real chat. Sample Turning Works has none, so the app asks for it.

For the Excel import, the folder `samples/` has four files with made-up rows. They fit SAMPLE Kaveri Fasteners. Use them in this order under Menu, "Import from Excel":

1. `1-items.xlsx` under "Items"
2. `2-job-workers.xlsx` under "Job workers"
3. `3-goods-out.xlsx` under "Goods that are out now". One of its two challans is from 12 March 2026 and was expected on 30 March, so it is late at once. Its return limit is 11 March 2027
4. `4-with-mistakes.xlsx` also under "Goods that are out now". It shows what is wrong, and adds nothing

The sample challans and the inward entry are added once. If you issue, match, cancel, correct or delete them, they stay that way.

Running it again puts these five logins back as they were (password, role, access) and prints a new job worker link. It refuses to run on a database that is not on this computer.
