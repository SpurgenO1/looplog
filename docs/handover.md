# Handover: start here

For the person who takes over LOOPLOG. It takes about an hour to get the app running and to know where things are.

## Where it stands

LOOPLOG tells a small manufacturer what went out for job work, who has it, and what has not come back. Phase 1 is built and tested: login and roles, lists, challans with PDF and QR code, confirmation by the job worker, inward entries, matching, alerts and reminders, Excel import, reports, backup.

It is not in use at a real firm yet, and it is not on a server yet. [What is left](#what-is-left) is at the end.

## First day

1. Ask the owner of the GitHub repository to add you to it: Settings, Collaborators. Reading needs no access, because **the repository is public**.
2. Install what [How to run LOOPLOG](run.md) asks for: Node.js, PostgreSQL 18 and Google Chrome.
3. Then:

```
git clone https://github.com/SpurgenO1/looplog.git
cd looplog
npm install
npm run db:setup
npm run db:seed
npm run dev
```

4. Open http://localhost:3000. `db:seed` printed a login for each role.

Your computer makes its own passwords, in `.env`. Nobody has to send you a password or a file, and you should not ask for one.

### See the whole app in ten minutes

Use the sample company, SAMPLE Kaveri Fasteners.

1. Log in as the owner. The home page shows what needs attention and who has which goods.
2. Press "Inward entries to match". Read the reasons, then approve.
3. Press "Alerts" and open "See the message" under a job worker.
4. Make a new challan, issue it, and open the PDF.
5. Open the job worker's link (from `db:seed`) in a private window. Confirm the challan with a smaller quantity. Then look at it again as the owner.
6. Change the language to Tamil at the top, and look at the home page again.

## How the code is arranged

Every press of a button goes the same way. Units are the shortest example to read:

| Step | File | What it does |
|---|---|---|
| 1 | `src/app/(app)/masters/units/page.tsx` | The screen. Its first line, `requireMember(...)`, checks login, company and role |
| 2 | `src/app/(app)/masters/units/actions.ts` | What the button calls. `memberAction(STAFF, ...)` checks the same again |
| 3 | `src/modules/masters/units.ts` | The work: reads the form, saves, and writes the activity log |
| 4 | `inCompany(...)` in `src/lib/db/index.ts` | The only way to the data. Tells PostgreSQL who is asking |
| 5 | `prisma/migrations/` | Rules inside the database. They hold even if the code above is wrong |

| Folder | What is in it |
|---|---|
| `src/app/(auth)`, `src/app/(app)` | Screens before and after login |
| `src/modules` | The work, one folder for each area |
| `src/modules/matching/engine` | The three matching methods. No database in here, only calculation |
| `src/components` | Shared parts of screens |
| `messages/en.json`, `messages/ta.json` | Every sentence, in both languages |
| `tests/unit`, `tests/database`, `tests/e2e` | Fast tests, tests with a real database, tests in the browser |

[The plan](plan.md) explains why each part is the way it is.

## Rules that must never be broken

If a change breaks one of these, the change is wrong.

1. **Sent = good + scrap + rejected + process loss + short + pending.** Always, for every line of a challan.
2. **Never match more than was sent.**
3. **Never edit or delete a stock movement.** Add a correcting entry with a reason.
4. **Log who did what, and when.** In the same transaction as the change.
5. **Keep every company's data separate.** Check on the server, not only on the screen. Reach data only through `inCompany`.
6. **Quantities are decimals.** Use `decimal.js`, never `Number`, to calculate. `0.1 + 0.2` is not `0.3` in JavaScript.
7. **A QR code only finds a challan.** Only a person who is logged in and presses the button confirms anything.
8. **English and Tamil on every screen.**
9. **No secrets in git.** Passwords and keys only in `.env`. Real firm data, backups and photos stay out too. Everybody can read this repository, and an old version stays readable after you delete it.

Show "Confirm GST treatment with your accountant" wherever the app talks about limits, scrap or reports.

Do not build GST filing, payments, AI prediction or route planning. Do not build crates or design rentals until the project owner asks for it.

## How to do common work

**Change a sentence.** Change it in `messages/en.json` and `messages/ta.json`. A test fails if one of them is missing.

**Change how things look.**
- Colours: top of `src/app/globals.css`. Yellow means "soon" or "look at this", pink means "wrong" or "too late", green means "agreed" or "saved", and blue can be pressed.
- Buttons, cards, notices, marks: `src/components/looks.ts`.
- Cards and rows that open a page, empty lists, the bar of what came back: `src/components/parts.tsx`.
- Icons: `src/components/icons.tsx`. They are drawn there, and nothing is downloaded.
- Do not write `style="..."` in a page. The security rule of the site refuses it, so it works in development and not after the build.

**Add a screen.**
1. Make `src/app/(app)/<name>/page.tsx`. Its first line must be `const me = await requireMember(...)`, or a test fails.
2. Put the work in `src/modules/<area>`, not in the page.
3. Add the sentences in both languages.
4. Add it to `tests/e2e/screens.spec.ts`. That test opens it at phone and computer size, in both languages, and looks for text that does not fit, small buttons and poor contrast.

**Change the database.**
1. Change `prisma/schema.prisma`, and add a new folder in `prisma/migrations`. Never change a migration that is already in git.
2. A new table needs `company_id`, row security and permissions. Copy them from a table in an earlier migration. A test fails if they are missing.
3. Run `npm run db:setup` to apply it.

Before you lose an afternoon, look at [Known traps](plan.md#10-known-traps). Each of them cost one already.

## Before you push

```
npm run check
npm run build
npm run test:e2e
```

- All three must pass. There is no automatic check on GitHub yet, so nobody else will notice.
- Run one test command at a time. Each makes its own databases, and two at once slow each other down until some fail.
- Read `git status` and `git diff` once more. Look for names, phone numbers, passwords and invite links.
- Keep one change small, and make a branch for it.

To see pictures of every screen after a change, set `SCREENSHOTS` to a folder outside the project:

```
SCREENSHOTS=../pictures npx playwright test screens
```

In PowerShell: `$env:SCREENSHOTS="../pictures"; npx playwright test screens`

## What is left

### Before a real firm uses it

These need a person, not code.

| What | Who | How |
|---|---|---|
| Read the Tamil | Somebody who speaks Tamil every day and knows shop-floor words. The Tamil was written by an AI, and nobody fluent has checked it yet | `npm run words` makes an Excel file with every sentence. Put it back with `npm run words -- looplog-words.xlsx` |
| Look at the challan, the report and the return limits | An accountant | Print a sample challan, and download the report from "Reports" |
| Put it on a server with HTTPS | You | [Putting LOOPLOG on the internet](go-live.md), until `npm run live:check` says "Ready for people to use." |
| Backup every day, and try one restore | You | [Backup and restore](backup.md) |
| Try it with one friendly firm | You and the project owner | Import their lists and the goods that are out now from Excel. Watch them use it, and write down where they stop |

Do the trial before building anything new. What the firm finds difficult is more useful than any list here.

### Later, only when the project owner asks

| Next | State |
|---|---|
| Returnable crates | [Designed](extension-1.md) and accepted as a design. Not built |
| Rentals | Not designed |
| Purchase orders and goods receipt | Not designed |
| Stock by location | Not designed |
| Proof of delivery | Not designed |
| More time given by the GST Commissioner for one challan | Cannot be recorded yet. The alert stays until the goods are back |
| Automatic checks on GitHub | Not set up |

Each of these starts the same way: write the user story, database changes, screens, risks and tests, and wait for a yes. They must use the same stock movements. A second stock system beside the first would soon disagree with it.

### The research paper

A separate paper compares the three matching methods. It needs data from real use. An owner can allow a file without names under Menu, "Data for research". [What is in the file](research-file.md). Never use a firm's data without that permission, and never call sample data real.

## If something breaks

| What you see | What to do |
|---|---|
| "Something went wrong" on every page | `npm run db:start`. The database stops when the computer restarts |
| The terminal says port 3000 is in use | The app is already running in another window. Close that one first |
| A change in the database does not show | Stop `npm run dev`, run `npm run db:setup`, and start it again |
| Browser tests fail on a laptop | Plug it in, close other programs, then `npx playwright test --last-failed` |
| Anything else | [Known traps](plan.md#10-known-traps) |
