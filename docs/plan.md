# LOOPLOG Phase 1 plan (approved with changes, 31 December 2026)

"What went out, who has it, and what has not come back."

Related files: [schema.prisma](../prisma/schema.prisma) (34 tables), [database rules](../prisma/migrations/20261231000200_phase1_guards/migration.sql), [login rules](../prisma/migrations/20261231000300_module1_login/migration.sql), [list rules](../prisma/migrations/20270101000100_module2_lists/migration.sql), [challan rules](../prisma/migrations/20270101000200_module3_challans/migration.sql), [confirmation rules](../prisma/migrations/20270101000300_module4_confirmation/migration.sql), [inward rules](../prisma/migrations/20270101000500_module5_inward/migration.sql), [matching rules](../prisma/migrations/20270101000600_module7_matching/migration.sql), [limit and alert rules](../prisma/migrations/20270101000700_module8_deadlines/migration.sql), [import and research rules](../prisma/migrations/20270101000800_module9_excel/migration.sql), [how to run](run.md).

## 1. How the data rules are enforced

| Rule | Where it is enforced |
|---|---|
| Sent = good + scrap + rejected + process loss + short + pending, in the challan's unit | CHECK on `challan_line_balance`, which only the ledger trigger can write |
| Never match more than was sent | CHECK `pending >= 0`, under a row lock |
| Never match more than came back | CHECK `matched <= equivalent` on `receipt_line_balance` |
| Every movement has a "from" and a "to" holder | Both columns are NOT NULL; the database fills them from the document |
| Never edit or delete a movement or match | Trigger refuses it; the app's database role has no permission either |
| Log who did what | `audit_event`, append-only, saved in the same transaction |
| Companies kept separate | Server checks + PostgreSQL row security + (company, id) foreign keys |
| Decimal quantities | `numeric(18,3)` in the database, `decimal.js` in code, text in JSON |

### Units and conversions

One return line = one item, one outcome, one unit. 480 good pieces and 4 kg of scrap are two lines. Each line stores:
- item, quantity and unit actually received;
- the item that was sent, and the equivalent quantity used up in its unit;
- the conversion factor, and the method: `SAME_UNIT`, `STANDARD` or `WEIGHED`.

A standard conversion is versioned. A change adds a version and needs a reason. Return lines copy the factor, so old records never change. A new return must use the current standard or a weighed quantity; there is no "typed guess" option.

An item's unit cannot change once it is used. This makes "the challan's unit" known even when the challan number is missing.

### Holders: who or where has the goods

| Holder | Used for |
|---|---|
| Main store | Our own stock. Scrap and rejects in our store are a *condition* of stock, not a separate place |
| Each job worker | Goods out for job work |
| Supplier | Goods sent straight from a supplier to a job worker; they never were in our store |
| Opening | Goods already out when the firm starts using LOOPLOG |
| Lost | Short quantities. Never our store |
| Process loss | Material burnt, cut or dissolved away |

Matching links a return to a challan and moves no goods, so it has its own append-only table, `match_allocation`.

### Corrections

A reversal exactly mirrors one earlier row and needs a reason. Then the right figure is added.
- Dispatch: add the new row first, then the reversal.
- Return line: reverse its matches, reverse its movement, then add a replacement line.
- Match: add the reversal first, then the new match.

### Excess returns

The full receipt goes into stock. The extra stays unmatched until a person reviews it: match it to another challan, correct the entry, or keep it with a written explanation (`EXCESS_KEPT`).

### Scrap kept by the job worker (module 5)

Scrap on a return is either **returned to our store** or **kept by job worker**. One return can have both, as separate lines.

Kept scrap:
- counts as scrap in the balance rule, so it is not pending or short;
- is never added to our store. The movement goes from the job worker's goods to the same job worker's scrap;
- stores quantity, unit, and an optional agreed value or note;
- has its own section in the accountant report, with "Confirm GST treatment with your accountant". The inward entry shows that sentence too.

Each job worker has a usual choice. Staff can change it on each return.

Required test: send 100 kg; receive 96 kg good, 1 kg scrap returned, 3 kg scrap kept. Pending is 0 kg, and our scrap stock rises by 1 kg only.

### Job worker confirmation

- A one-time invite is sent by click-to-send WhatsApp and signs in one phone. No password and no SMS.
- The QR code only finds the challan. The database refuses a confirmation without a signed-in person.
- Backup: staff upload a photo of the signed challan. It is stored and shown as "recorded by staff".
- A different quantity marks the challan as disputed. Both numbers stay and the sent quantity does not change. A person closes the dispute with a note; any stock correction is a separate movement.

### Login, invites and the activity log (module 1)

| Rule | How it is kept |
|---|---|
| An invite works once | One UPDATE that succeeds for one person only; the database also refuses a second use |
| An invite lasts 7 days | Counted by the database's own clock, with a CHECK |
| The code in a link stays secret | Only its SHA-256 fingerprint is stored. In the link it sits after "#", which browsers never send to a server, so it is not in server logs or WhatsApp previews |
| Passwords | Only a salted scrypt hash is stored; the database refuses anything else |
| Wrong tries | 5 per phone number and 30 per network address in 15 minutes, counted before the password is checked |
| A phone opens only companies it was given | One `session_access` row per phone and company. Logging out a phone or removing a person deletes the rows |
| One company cannot use an invite to reach another | One phone number is one person everywhere. A link can set a password only if the person belongs to no other company; an account that has a password must prove it |
| Always one owner | Database trigger, also when two owners remove each other at the same moment |
| Role and company on every request | `requireMember` in every page, `memberAction` around every action. A test fails if one is missing. A wrong role gets "not found" |
| The activity log cannot be changed | No permission for the app, a trigger for everyone. The person and the time are checked by the database |

### Items, units, processes and job workers (module 2)

| Rule | How it is kept |
|---|---|
| Nothing on these lists is deleted | The app has no permission. Items, processes and job workers are marked "not in use"; old records keep their names |
| A code is used once in a company | Unique in the database. Codes are saved in capital letters. An empty code is numbered: I1, I2, JW1, JW2 |
| An item's unit is locked once the item is on a challan, a return or a rule | Database trigger. The screen shows the field switched off |
| A unit's short name is locked once the unit is on a challan, a return or a rule, and its decimal places cannot be fewer. Before that, a typing mistake can still be fixed | Database triggers |
| A rule is for a real difference | Same item in the same unit is refused. Another item is always counted in its own unit |
| People enter a batch, not a factor | "480 PCS come back and use up 96 KG" is stored as 0.2, with up to 9 decimal places |
| A changed rule needs a reason and adds a version | Database trigger. If someone else changed it first, the person is told to look again |
| Names in Tamil are optional | A Tamil screen shows the Tamil name if there is one, or else the first name |
| Every change is in the activity log | Same transaction. Only the fields that changed are stored |

A new company starts with PCS, KG, MTR, LTR and SET.

### Outward challans (module 3)

| Rule | How it is kept |
|---|---|
| A draft moves nothing. Issuing gives the number and moves the stock | One transaction. The database refuses an issued challan that has a line without a movement |
| Numbers have no gaps and are never used twice | Counted per company and financial year under a row lock. A cancelled challan keeps its number |
| A challan is issued only as it was seen on the screen | The page sends a fingerprint of what it showed. If someone changed the draft meanwhile, the person is told to look again |
| Pressing twice does it once | Saving a draft carries a request number. Issuing or cancelling a second time does nothing |
| An issued challan cannot be edited | Database trigger. Names, addresses, GSTIN, units and HSN codes are copied when it is issued, so a later change to the lists does not change the paper. Only the expected date can change, and that is logged |
| A wrong quantity is corrected, with a reason | The ledger gets a new row with the right quantity and a row that reverses the old one. The paper quantity stays, and a new print shows both |
| A correction cannot go below what already came back | CHECK on the balance |
| A challan date is today or earlier | Checked on issue. The date in India counts |
| A job worker sees only their own issued challans | Row security, also for the PDF, the photos and the QR address |
| Photos are private | Kept outside the public folder and given out only after the login check. Every photo is drawn again as a JPEG of at most 1600 px, which removes the place where it was taken. At most 10 MB each and 10 per challan |
| A photo can be removed only from a draft | Database trigger |
| The QR code proves nothing alone | It holds only an address with a random code. Opening it needs a login and changes nothing |

The paper has the details listed in [Rule 55 of the CGST Rules](https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/rules/cgst_rules/active/chapter6/rule55_v1.00.html), in three marked copies. The app warns when the address, HSN code or taxable value is missing, but still lets the person issue it. It has no tax columns. Confirm GST treatment with your accountant.

Left for module 10: a backup must hold the database and the photo folder together.

### Confirming what arrived (module 4)

| Rule | How it is kept |
|---|---|
| Scanning or opening a page confirms nothing | The job worker must be signed in, choose an answer and press a button. No answer is chosen beforehand |
| Only the job worker of the challan confirms it | Database trigger, and row security. The owner or store staff cannot do it in their name |
| The backup is a signed paper | Staff need a photo of it. It is always shown as "recorded by staff" |
| Staff never replace the job worker's own count | Database trigger. The job worker can replace one that staff recorded |
| A new count never erases an old one | Each count names the one it replaces. The database allows one first count, and one replacement for each, so two at the same moment cannot both be saved |
| Nobody confirms a number they did not see | The form sends back the sent quantity that was on the screen. If it was corrected meanwhile, nothing is saved |
| A different quantity is a dispute | The sent quantity and the stock do not change. Only a note from the owner or store staff closes it, also when a new count agrees |
| A quantity corrected after the count is confirmed again | The challan returns to the job worker's list, unless the new quantity is the one they counted |
| Goods that arrived cannot be cancelled | The newest count must be 0 for every item |
| A scan leads back to the challan after login | Only an address of the form `/q/…` is accepted, so a prepared link cannot send anyone to another website |
| One phone can work for several companies | A scan also looks in the other companies this phone may open. It asks before it switches |

The database view `challan_arrival` decides where each challan stands: not confirmed, confirmed, different, settled, or a new count needed.

A job worker who is not signed in has no password, so the login page tells them to open their WhatsApp link. After that, the challan is at the top of their home page.

### Inward entries (module 5)

| Rule | How it is kept |
|---|---|
| An entry is saved whole | One transaction. The database refuses an entry without lines, a line without a stock movement, and a new line on a saved entry |
| Pressing twice saves one entry | The form carries a request number. The same form with other details is refused, so nobody thinks that a change was saved |
| The person says how each line came back | Good, scrap, rejected, process loss or short. Nothing is chosen beforehand |
| Short goods and process loss never enter our store | The line decides the kind of movement, in the database |
| Another item or unit uses the newest rule, or a quantity weighed this time | The form shows how much of the sent item is used up. The database works it out by itself. If the rule changed while the form was open, the person must look again |
| More than the job worker has can be saved | The form says so first. The real quantity goes into stock, and the extra waits for a person |
| The challan number is kept as the job worker wrote it | It may be missing or wrong. Matching uses it as a hint only |
| A wrong line is corrected, with a reason | Its matches and its movement are reversed, then the right line is added. 0 means that it did not come. Both lines stay visible |
| A wrong entry is cancelled, with a reason | Every line is taken back. Nothing is deleted |
| Two people correct the same line | Only one is saved. The other is told to try again |
| Only a signed-in owner or store person can move stock | Database trigger, for every kind of movement |
| A job worker reads their own entries only | Row security. They do not see our staff's names or the reasons for corrections |

Until a person matches an entry, the challan still shows its goods as out. The job worker's home page and the inward form already count them as returned.

### Matching returns to challans (module 7)

| Rule | How it is kept |
|---|---|
| The app suggests, a person decides | Opening the screen saves nothing. Only an owner or store person who is signed in can save a match, a decision or a run. The database checks it |
| Nobody approves something they did not see | The page sends a fingerprint of the entry, its open challans and the suggestions. If anything changed, nothing is saved and the person looks again |
| Pressing twice saves one decision | Each form carries a request number |
| Two people at the same moment | They wait for each other, one job worker at a time. Matches of different goods are both saved. For the same goods, the second person looks again |
| What a person chose is saved whole | Decision and matches are one transaction. The database refuses a later addition to a decision, and a decision that does not fit its matches |
| Not more than is out, and not more than came back | Checked before saving, and again by the two CHECKs on the balances |
| The extra goes nowhere by itself | It stays on the list until a person matches it, or keeps it without a challan and writes why |
| "Kept" holds for one quantity only | The database writes down how much was kept. If that changes, for example because a match is taken back, a person is asked again |
| A match is never deleted | It is taken back with a reason. The challan shows the goods as out again. Correcting or cancelling an entry takes its matches back first |
| A challan dated after the goods came back | It is never suggested. A person can still choose it, with a warning, because dates can be wrong |
| A job worker sees nothing of this | Row security on runs, suggestions, decisions and matches. The accountant can read the matches |

A new company starts with the rule-based score, because FIFO ignores the challan number on the paper. The owner can change the method in the company settings. That changes only the suggestion, and the change is logged.

What the log for the study holds:

| Table | One row for |
|---|---|
| `match_run` | Each time a person saved: the method on the screen, the engine version, the points, the microseconds of each method, and everything that was open at that moment |
| `match_suggestion` | Each suggestion of **all three** methods, for the lines that were decided. For other open lines it can be worked out again from the run |
| `match_decision` | The person's choice for each line: `ACCEPTED` (exactly as shown), `CHANGED`, `MANUAL` (nothing was suggested), `LEFT_UNMATCHED` or `EXCESS_KEPT` |
| `match_allocation` | Each quantity that was matched, or taken back |

An owner can allow an export of it without names. See [the research file](research-file.md).

### Dashboard, return limits and reminders (module 8)

Two dates are kept apart. The **expected date** is what the two firms agreed, and goods after it are "late". The **return limit** comes from the GST rules for job work, and the owner can change it. An accountant must confirm the limits.

| Rule | How it is kept |
|---|---|
| Nothing can be out of date | What is out, its age and its limit are worked out when someone looks. There is no nightly job that could fail |
| The last day | One day before the anniversary: sent on 1 January with 12 months, back by 31 December. The day in India counts |
| Goods straight from a supplier | The limit counts from the day on which the job worker received them. Until they confirm, it counts from the challan date, which is earlier, and the screen says so |
| A changed limit | Is a new row with "for goods sent on or after". Goods follow the row with the latest such day. Of two rows with the same day, the one saved last counts. Old rows stay visible and are never changed |
| Who may change it | Only an owner who is signed in. The database checks it. A page that was open before someone else's change is refused |
| Close to the limit | From the first alert day on (60 days before, unless the owner changes it). Each later alert day, such as 30 and 7, makes a new reminder due |
| What a job worker has | Goods that came back are gone from there at once, also before a person matches them. Goods kept without a challan are not counted, because they belong to no challan |
| Different units | Are never added. 100 KG and 480 PCS stay two lines |
| The order | Past the limit first, then close to it, then late, then the oldest |
| WhatsApp reminder | A link that opens the chat with the message typed in. A person presses send. Every opening is logged with its message. There is no paid service, and LOOPLOG cannot know if it was sent |
| What the message asks for | Only what is late or close to its limit, if there is any. Otherwise all goods with them. Never goods that already came back. It names the first limit that is near, but no date when something is past its limit |
| Its language | The language of the job worker, set in the list of job workers. A link to the app is added only if they have a login |
| A job worker sees no limits and no alerts | They see their goods, and the expected date on the challan |

### Excel import, report and research file (module 9)

**Import.** Three kinds: items, job workers, and goods that are out now.

| Rule | How it is kept |
|---|---|
| Look first | The first press only checks the file and shows what would be added. The second press adds exactly that. If the file or the lists changed in between, it is checked again |
| All or nothing | One mistake, and no row is added. Each mistake is shown with its row and column |
| It only adds | A row that is in LOOPLOG already is left as it is, and is listed. An import never changes or deletes anything |
| The same file | Is added once. The database refuses a second time |
| Own files | Work too, when the first sheet has the same titles, in English or Tamil, in any order. Other columns are ignored and named |
| Numbers and days | Quantities keep their exact decimals. "1,5" is refused, because it can mean two things. 05-04-2026 is 5 April |
| Limits | 1000 rows and 2 MB for one file |
| Text stays text | Nothing in a file is ever run as a formula, when we read it or when we write it |

**Goods from before LOOPLOG** keep the number and the date of their old paper, so their return limit counts from the right day. Only what is still out is entered. They go through the same stock ledger: the movement comes from "opening" and not from the store, so the store does not go below zero. They cannot be printed, and a job worker is not asked to confirm them. The numbers that LOOPLOG gives itself skip numbers that an old paper already has.

**Report.** It is counted from the movements, for any days up to today, for each job worker and item in its own unit:

at the start + sent + out before LOOPLOG − good − scrap returned − scrap kept − rejected − process loss − short + extra = at the end

- Everything counts on the day of its paper. A correction counts on the day of the paper that it corrects, so a past period can change. The report says so.
- "Extra" is what was kept without a challan. It came back, but it was never sent, so it is added again.
- At the end of today it is the same number as on the home page. A test checks this.
- The Excel file also has every challan (cancelled ones too, so no number is missing), every returned line, every match with its days and the last day, kept scrap, and what is still open today.
- It is not a GST return, and it says "Confirm GST treatment with your accountant".
- Every download is in the activity log. Another website cannot start one.

**Research file.** Off until an owner allows it. [What is in it](research-file.md).

### Safety, backup and the walk-through (module 10)

**In the browser.**

- Every page says which scripts may run: only ours, with a number that is new each time (`src/proxy.ts`). If somebody ever got a script into a page, the browser would refuse it. No page can be shown inside another website, and no form can send to another one except WhatsApp.
- After the first visit over HTTPS, a browser never opens LOOPLOG without it again.
- The server does not resize pictures on request, so nobody can keep it busy with that.

**Who may open what.** One test has a table of every address of the app and the four roles, and opens each one as each role. A new page without a line in that table fails the test. It also opens every record address as the owner of another company, and as somebody who is not logged in.

**In the database.** A test lists the tables in which the app may change or delete rows, so a later change cannot widen that by accident. Balances can never be written by the app.

**Backup.** [One folder with the database and the photos](backup.md), made while people work. The check puts it into a temporary database, compares it, and adds up every balance again. A restore never deletes anything: the old database stays under another name. After it, everybody logs in again and unused invites end, because a phone that was lost after the backup must not be let in again. The activity log says that the data was put back.

**Live check.** `npm run live:check` looks at the settings of a server and says what to fix. [Putting it on the internet](go-live.md).

**For everybody.** Every screen is checked in both languages with the rules of WCAG 2.2 (A and AA), for people who see badly or use a screen reader, and every button and field is at least 44 pixels high. One test goes through a working day on a small phone, in English and in Tamil, only by tapping.

**Tamil words.** `npm run words` makes an Excel file with every sentence, for somebody who speaks Tamil every day. The same command puts their corrections into the app.

## 2. Permissions

| Action | Owner | Store | Job worker | Accountant |
|---|---|---|---|---|
| Company, people, deadline rules, matching method, research consent | Yes | - | - | - |
| Items, units, processes, job workers | Yes | Yes | - | Read |
| Challans and inward entries | Yes | Yes | Own, read | Read |
| Confirm quantity received (login), send a new count | - | - | Own | - |
| Record a signed challan (photo) | Yes | Yes | - | - |
| Close a dispute, with a note | Yes | Yes | - | - |
| Change a standard conversion, with a reason | Yes | Yes | - | Read |
| Approve matches, take them back, add corrections | Yes | Yes | - | Read |
| Dashboard, alerts | Yes | Yes | Own pending only | Read |
| WhatsApp reminder | Yes | Yes | - | - |
| Excel import | Yes | Yes | - | - |
| Reports and Excel export | Yes | Yes | - | Yes |
| Research export | Yes | - | - | - |

## 3. Screens

| # | Screen | Path | Who |
|---|---|---|---|
| 1 | Login, language switch | `/login` | All |
| 2 | Accept invite (press a button; opening the link does nothing) | `/invite#code` | Invited person |
| 3 | Create company | `/setup` | New owner |
| 4 | Choose company (only if in several) | `/choose-company` | All |
| 5 | Dashboard: what needs attention, and pending by job worker with age and overdue | `/` | Owner, store, accountant |
| 24 | Goods with one job worker, by challan, with the reminder | `/pending/[jobWorkerId]` | Owner, store, accountant |
| 25 | Menu: everything that is not used many times a day | `/menu` | Owner, store, accountant |
| 6 | Job worker home: goods to confirm, goods with me | `/` | Job worker |
| 7 | Challan list and filters | `/challans` | All (own for job worker) |
| 8 | New or draft challan | `/challans/new`, `/challans/[id]/edit` | Owner, store |
| 9 | Challan detail: balance, dispute, signed photo, history, PDF, correction | `/challans/[id]`, `/challans/[id]/pdf`, `/photos/[id]` | All (own for job worker) |
| 10 | QR address, then confirm quantity received | `/q/[token]`, `/challans/[id]/confirm` | Job worker (others see the challan) |
| 11 | Inward list | `/receipts` | All (own for job worker) |
| 12 | New inward entry: who brought the goods, then item, unit, conversion or weight, live equivalent | `/receipts/new` | Owner, store |
| 13 | Inward detail, correction, cancelling, photos | `/receipts/[id]` | All (own for job worker) |
| 14 | Matching: job workers with unmatched returns | `/matching` | Owner, store |
| 15 | Matching: suggestions, reasons, approve, choose, or keep without a challan | `/matching/[jobWorkerId]` | Owner, store |
| 16 | Alerts, with WhatsApp button for owner and store | `/alerts`, `/alerts/remind` | Owner, store, accountant |
| 17 | Items with standard conversions, units, processes | `/masters/items`, `/masters/units`, `/masters/processes` | Owner, store; accountant can read |
| 18 | Job workers | `/masters/job-workers` | Owner, store; accountant can read |
| 19 | Excel import: download the form, check the file, add | `/import`, `/import/[kind]` | Owner, store |
| 20 | Accountant report and Excel export | `/reports` | Owner, store, accountant |
| 21 | Settings: company, people (invites, lost phones, removal), return limits (`/settings/limits`), research file (`/settings/research`) | `/settings/*` | Owner |
| 23 | My account: change password, log out | `/account` | All |
| 22 | Activity log | `/settings/activity` | Owner |

Layout is designed for a 360 px phone first: large buttons, number keypad for quantities, and the menu at the bottom, near the thumb. On a wide screen the menu is at the side.

Colours follow the paper challan book. Yellow means "soon" or "look at this", pink means "wrong" or "too late", green means "agreed" or "saved", and the blue of carbon paper is for what can be pressed. The words always say it too, so nobody has to see the colour. The looks are in `src/app/globals.css` and `src/components/looks.ts`; the shared parts of screens are in `src/components/parts.tsx`.

## 4. Folder structure

```
looplog/
  docs/                     plan, run instructions, later designs
  prisma/
    schema.prisma
    migrations/             tables, then database rules
    seed.ts                 two sample companies (clearly fake data)
  messages/                 en.json, ta.json
  samples/                  Excel files to try the import with
  src/
    app/
      (auth)/               login, invite, setup, choose-company
      (app)/                dashboard, pending, challans, receipts, matching,
                            alerts, menu, masters, import, reports, settings
                            also q/[token] (QR address), photos and the challan PDF
      api/                  health check
    modules/                business logic, one folder per area
      auth/  company/  masters/  challan/  receipt/  ledger/
      deadline/  dashboard/  reminder/  excel/  report/  research/  audit/
      matching/
        engine/             pure code: no database, no Next.js
          types.ts          input, output, points and the Matcher interface
          prepare.ts        reads the input and writes the result, for all three
          score.ts          shared by rule-score and min-cost flow
          fifo.ts  rule-score.ts  min-cost-flow.ts
          index.ts          picks the method by name
        work.ts             what waits, with the suggestions; only reads
        decide.ts           saves what a person decided, with the log for the study
    lib/                    db (tenant wrapper), decimal, dates, i18n, storage, xlsx (reads and writes Excel files)
    components/             shared UI
  scripts/                  local database, backup and restore, live check, words
  tests/
    unit/                   fast, no database; the matching engine too
    database/               real PostgreSQL
    e2e/                    phone-sized browser tests
    vectors/                matching cases as JSON, shared with the Python study
  storage/                  photos in development (not in git)
```

All database access goes through one wrapper in `lib/db`. It opens a transaction and sets the company, user and job worker from the session. A lint rule blocks direct use of the Prisma client elsewhere.

## 5. Matching engine (module 6)

The engine is pure code in [src/modules/matching/engine](../src/modules/matching/engine/index.ts). It takes the open challan lines and the unmatched returns of one job worker, and gives suggestions with reasons. It knows no database and no screen. A person decides, and the database has the last word.

```ts
interface Matcher {
  method: "FIFO" | "RULE_SCORE" | "MIN_COST_FLOW";
  match(input: MatchInput, config: MatchConfig): MatchResult; // same input, same output
}
```

| Method | What it does | Its weak point |
|---|---|---|
| `FIFO`: oldest challan first | Returns in the order in which they came, each to the oldest challan with goods out | Ignores the number and the quantity on the paper |
| `RULE_SCORE`: best score first | The best pair gets as much as possible, then the next best | An early choice can spoil a later one |
| `MIN_COST_FLOW`: best for all returns together | The highest sum of score x quantity over all returns | It may split a return that fits one challan exactly, because each unit counts alone |

The last two share the same points, so a difference between them comes from the method and not from the points.

| Clue | Points |
|---|---|
| They wrote this challan number (`jw 26-27/7` is read as `JW/26-27/0007`) | 5000 |
| They wrote a part of it, such as `7` | 3000 |
| What came back together is exactly what is still out. Goods and scrap of one entry are added up | 3000 |
| It is less than what is still out | 1500 |
| Age: the oldest challan. Newer ones get less, in equal steps | 2000 |

10000 points are a score of 1. These points are my first choice, not measured. They are settings (`MatchConfig`), so the study can test others.

Rules for every method:

- Rod is never matched to a challan of bar, and no return is matched to a challan that was made later.
- Every quantity is accounted for. What does not fit is left for a person, with the reason.
- If they wrote the number of one open challan, another one is suggested only when its quantity is exact, and with a warning. So 104 for a challan of 100 leaves 4 for a person. This also holds later, when that challan is full: the engine gets the numbers of full challans too (added in module 7). FIFO does not look at numbers.
- All quantities are equivalent quantities in the challan's unit, so 480 pieces are matched as 96 kg. They are whole thousandths (`BigInt`). No floating point.
- When two results are equally good, older returns go to older challans. The order in which the lines are given does not matter.
- One run takes **all** unmatched returns of one job worker together. For a single return line, the flow gives the same answer as the rule score, so it can only add value on a batch.
- Reasons are codes, such as `CHALLAN_NUMBER_EXACT`, shown in English or Tamil.

For the log, `matchAll` runs all three on the same input and gives the engine version, the settings and the time of each. Only the chosen method is shown.

[matching.json](../tests/vectors/matching.json) has made-up cases with the answers of all three methods, worked out by hand. The tests use them, and a later study in Python can use the same file. `npm run match:try` prints them.

**Research export.** Off until the owner consents. IDs become random codes that change with every export, all dates move by a random number of weeks that also changes, and names, phones, notes, photos and challan numbers are left out. This is pseudonymised, not perfectly anonymous: unusual quantities could still identify a firm. [Each field is explained here](research-file.md).

**Research warning.** A person who sees a suggestion tends to accept it. Approved matches are therefore not proof of the true match, and the paper must say so. The log records which method was shown, so this can be analysed.

## 6. Defaults I chose

| Topic | Default |
|---|---|
| Login | Staff: phone number + password. Job workers: one-time invite, no password. No SMS. A forgotten owner password is reset by a command-line script |
| Login length | A phone stays signed in for one year, renewed when something is saved. The owner can log out a lost phone |
| Invite length | 7 days, one use. A new phone needs a new link from the owner |
| New companies | `/setup` is open only when `ALLOW_NEW_COMPANIES` is "true". Turn it on in production only while adding a company |
| Challan number | Given on issue, e.g. `JW/26-27/0001`, restarts each April, at most 16 characters |
| Extra challan fields | GSTIN, HSN, taxable value, and three marked copies, as Rule 55 lists them. Printed only, no filing |
| Deadline clock | Starts on the challan date. If goods went straight from a supplier, it starts when the job worker received them |
| Last safe date | One day before the anniversary, the cautious reading. Accountant to confirm |
| Editing a deadline rule | Adds a new version with a "goods sent on or after" date; old versions stay visible |
| Alert days | 60, 30 and 7 days before the limit |
| More time given by the GST Commissioner | Cannot be recorded for one challan yet. The alert stays until the goods are back |
| Small remainders | A rounding remainder such as 0.016 kg stays pending until someone records it as process loss |
| Rejected goods | Count as returned. Sending them for rework needs a new challan |
| Unused material returned | Entered as good, as the same item that was sent |
| Goods from before LOOPLOG | Keep the old number and date. Not confirmed by the job worker, and not printed |
| An imported number that a cancelled challan has | Is refused. Add a letter at the end |
| Extra columns in an Excel file | Ignored, and named on the screen |
| First period of the report | This financial year, from 1 April until today |
| WhatsApp | Logged as "opened", because WhatsApp does not tell us whether it was sent |
| PDF | Made by Chrome without a window, which draws Tamil letters correctly. One at a time, about a second each |
| Prisma | 7.10.1, not the new 8.x |

## 7. Build plan

Each module ends with passing tests, sample data, run instructions, and a stop for approval.

| Module | Contents | Your item |
|---|---|---|
| 0 | Project setup, database roles, migrations, tenant wrapper, English/Tamil, test setup | - |
| 1 | Login, company setup, roles, invites, activity log | 1 |
| 2 | Items, units, processes, job workers | 2 |
| 3 | Outward challan, photo, ledger, PDF with QR (Tamil PDF tried first, as the riskiest part) | 3 |
| 4 | QR confirmation page, job worker home | 4 |
| 5 | Inward entry and corrections | 5 |
| 6 | Matching engine: three methods, shared test cases | 6 |
| 7 | Matching screen, approval, suggestion log | 6 |
| 8 | Dashboard, deadline rules, alerts, WhatsApp link | 7, 8, 10 |
| 9 | Excel import and export, accountant report, research export | 9 |
| 10 | Full phone walk-through in both languages, security pass, backup and restore guide | - |

## 8. Required tests

| Case | Engine | Database | Browser |
|---|---|---|---|
| Partial returns | Module 6 | Module 5 | Module 5 (correction), module 7 |
| One return across three challans | Module 6 | Module 5 (entry), module 7 | Module 7 |
| Excess return | Module 6 | Module 5 (entry), module 7 | Module 5 (entry), module 7 |
| Scrap | Module 6 | Module 5 | Module 5 |
| Missing challan number | Module 6 | Module 5 (entry), module 7 | Module 7 |
| Two users saving at once | - | Module 3 (issue, correction), module 5, module 7 | - |
| Challan from draft to PDF, correction, cancelling, photos | - | Module 3 | Module 3 |
| One company opening another's data | - | Every module | Module 1 onward |
| 100 kg rod, 480 pieces and 4 kg scrap | Module 6 | Modules 0 and 5 | Module 5 |
| Scrap kept by the job worker | Module 6 | Module 5 | Module 5 |
| Age, late goods, limits changed by the owner, leap years, goods from a supplier | - | Module 8 | Module 8 |
| Reminder: who may send it, what it asks for, never really sent by a test | - | Module 8 | Module 8 |
| Excel files of others: damaged, too big, formulas, old format, strange numbers | - | Module 9 | Module 9 |
| The report adds up, and agrees with the home page | - | Module 9 | Module 9 |
| The research file has nothing that names anyone | - | Module 9 | Module 9 |
| Confirmation, dispute, signed paper, two at once | - | Modules 0 and 4 | Module 4 |
| One phone in two companies; login after a scan | - | Module 4 | Module 4 |
| Backup and restore: whole, damaged, not finished, newer, wrong balances, a database that is in use | - | Module 10 | - |
| Every address for every role, another company, and nobody | - | Module 10 (tables) | Module 10 |
| A working day on a phone, in both languages | - | - | Module 10 |
| Used, expired or cancelled invite; two people at once; removed user | - | Module 1 | Module 1 |
| Conversion changed with a reason; old version kept; two people at once | - | Module 2 | Module 2 |

Also: random sequences of dispatches, returns, matches and corrections must always keep the balance rule.

The flow method is also compared with trying every possible matching, for 300 small random inputs.

The database rules for all of Phase 1 are already in module 0, with their checks in `tests/database/sql/phase1.sql`. Later modules test the screens and server code on top of them.

## 9. Not in Phase 1

- GST filing, payments, AI prediction, route planning.
- Goods moving directly from one job worker to another. For now, record a return and then a new challan.
- Offline use. Entries need a connection.
- Crates (extension 1) are a design only. Rentals are not designed yet.

## 10. Known traps

- Prisma's PostgreSQL adapter ignores the time zone the database sends. The connection must use UTC, or dates set by the database are 5½ hours wrong. `src/lib/db/client.ts` sets this and a test checks it.
- Some antivirus programs add their own script to pages opened over plain `http`, and that script makes requests too. A browser test that records a request must look for LOOPLOG's own (`copyAction` in `tests/e2e/helpers.ts`). In production, use HTTPS.
- Prisma's `contains` and `equals` (when capital and small letters count the same) treat `%` and `_` as wildcards. Use `containing` and `sameAs` in `src/modules/masters/shared.ts`.
- Development mode of Next.js prints everything sent to the server. `next.config.ts` turns that off, because it would print passwords and invite codes.
- A phone number is not checked by SMS. Anyone who may open `/setup` can register any number, so an existing password is always asked before an account joins another company.
- The limit per network address relies on the proxy in front of the app to report the address. In production, use a proxy that sets `X-Forwarded-For`, and HTTPS.
- Antivirus programs can also change the security rule of a page that comes over plain `http`, to let their own script in. So a browser test cannot compare the rule word for word with what the server sent.
- The security rule needs a new number for each page, so every page is made on request. A page that is made once, when the app is built, would have no number, and its scripts would be refused.
- Chrome lets a script that it trusts add other scripts. A test that adds a bad script from our own script therefore proves nothing. It must be in the HTML of the page, as in `tests/e2e/security.spec.ts`.
- Row security also stops `pg_dump`: with the login of the app or of the table owner it ends with an error. Never add `--enable-row-security` to make the error go away. It gives a backup with rows missing. Use the login from [the backup guide](backup.md).
- After a big import, PostgreSQL still believes that the tables are almost empty, and the home page took 12 seconds. The import now calls `learn_table_sizes()` at the end. A script that adds many rows in another way should do the same.
- The PDF needs Chrome and a Tamil font on the computer that runs the app. Windows has both once Chrome is installed. A Linux server needs Chromium (`CHROME_PATH`) and the Noto Sans Tamil font, or Tamil prints as empty boxes. A unit test checks that a Tamil font is inside the PDF.
- The QR code holds the address the app had when the PDF was opened. Set `APP_URL` before printing real challans, or a phone cannot open `localhost`.
- A database check that runs when a transaction ends sees only what the signed-in person may see at that moment. The app keeps one person for a whole transaction. A test script that changes the person must run the check first (`SET CONSTRAINTS … IMMEDIATE`).
- Prisma 7.10.1 reads related tables at the same moment inside one transaction, and `pg` prints a deprecation warning about it. It works with `pg` 8. Do not move to `pg` 9 before Prisma supports it.
- A new value of a PostgreSQL enum cannot be used in the migration that adds it. Add it in a migration of its own.
- In a PL/pgSQL `IF`, put a `CASE` in brackets, or the `IF` ends at the first `THEN` of the `CASE`.
- Prisma 7.10.1 `migrate diff` prints nothing and reports success if the config has no database URL. Always check that its output is not empty.
- Row security also applies to the table owner. A later migration that changes existing rows must lift `FORCE ROW LEVEL SECURITY` for that step and put it back, or it silently finds no rows.
- The address that opens WhatsApp holds the whole message, and a Tamil letter takes nine characters in it. The message lists at most six items. A proxy in front of the app must allow an answer with long headers (16 KB is enough; the usual 4 KB is not).
- A view reads as the person who made it, unless it says `security_invoker = true`. Without that, it shows the goods of every company. A test checks every view.
- WhatsApp opens links to build a preview. An invite must be used only when a person presses the button, never when the page is opened.
- An invite link can be forwarded. Whoever presses the button first is signed in, so the page shows the job worker's name and the owner sees which phone was signed in and can log it out.
- Tamil text is drafted by Claude and needs checking by a fluent Tamil speaker who knows shop-floor words.
- PostgreSQL 18 is installed on this computer but is not on the PATH. Docker is installed, but its engine did not respond.
