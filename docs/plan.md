# LOOPLOG Phase 1 plan (approved with changes, 31 December 2026)

"What went out, who has it, and what has not come back."

Related files: [schema.prisma](../prisma/schema.prisma) (33 tables), [database rules](../prisma/migrations/20261231000200_phase1_guards/migration.sql), [how to run](run.md).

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

### Job worker confirmation

- A one-time invite is sent by click-to-send WhatsApp and signs in one phone. No password and no SMS.
- The QR code only finds the challan. The database refuses a confirmation without a signed-in person.
- Backup: staff upload a photo of the signed challan. It is stored and shown as "recorded by staff".
- A different quantity marks the challan as disputed. Both numbers stay and the sent quantity does not change. A person closes the dispute with a note; any stock correction is a separate movement.

## 2. Permissions

| Action | Owner | Store | Job worker | Accountant |
|---|---|---|---|---|
| Company, people, deadline rules, research consent | Yes | - | - | - |
| Items, units, processes, job workers | Yes | Yes | - | Read |
| Challans and inward entries | Yes | Yes | Own, read | Read |
| Confirm quantity received (login) | - | - | Own | - |
| Record a signed challan (photo) | Yes | Yes | - | - |
| Close a dispute, with a note | Yes | Yes | - | - |
| Change a standard conversion, with a reason | Yes | Yes | - | Read |
| Approve matches, add corrections | Yes | Yes | - | Read |
| Dashboard, alerts | Yes | Yes | Own pending only | Read |
| WhatsApp reminder | Yes | Yes | - | - |
| Excel import | Yes | Yes | - | - |
| Reports and Excel export | Yes | Yes | - | Yes |
| Research export | Yes | - | - | - |

## 3. Screens

| # | Screen | Path | Who |
|---|---|---|---|
| 1 | Login, language switch | `/login` | All |
| 2 | Accept invite (press a button; opening the link does nothing) | `/invite/[token]` | Invited person |
| 3 | Create company | `/setup` | New owner |
| 4 | Choose company (only if in several) | `/choose-company` | All |
| 5 | Dashboard: pending by job worker, age, overdue | `/` | Owner, store, accountant |
| 6 | Job worker home: my pending goods | `/my` | Job worker |
| 7 | Challan list and filters | `/challans` | All (own for job worker) |
| 8 | New or draft challan | `/challans/new`, `/challans/[id]/edit` | Owner, store |
| 9 | Challan detail: balance, dispute, signed photo, history, PDF, correction | `/challans/[id]` | All (own for job worker) |
| 10 | QR page: confirm quantity received, after login | `/q/[token]` | Job worker (staff see detail) |
| 11 | Inward list | `/receipts` | Owner, store, accountant |
| 12 | New inward entry: item, unit, conversion or weight, live equivalent | `/receipts/new` | Owner, store |
| 13 | Inward detail and correction | `/receipts/[id]` | Owner, store, accountant |
| 14 | Matching: job workers with unmatched returns | `/matching` | Owner, store |
| 15 | Matching: suggestions, reasons, approve or change | `/matching/[jobWorkerId]` | Owner, store |
| 16 | Alerts, with WhatsApp button | `/alerts` | Owner, store, accountant |
| 17 | Items, units, processes, standard conversions | `/masters/items` | Owner, store |
| 18 | Job workers; send invite by WhatsApp; sign out a lost phone | `/masters/job-workers` | Owner, store |
| 19 | Excel import: upload, preview errors, confirm | `/import` | Owner, store |
| 20 | Accountant report and Excel export | `/reports` | Owner, store, accountant |
| 21 | Settings: company, people, deadline rules, matching method, research export | `/settings/*` | Owner |
| 22 | Activity log | `/settings/activity` | Owner |

Layout is designed for a 360 px phone first: large buttons, number keypad for quantities, bottom navigation.

## 4. Folder structure

```
looplog/
  docs/                     plan, run instructions, later designs
  prisma/
    schema.prisma
    migrations/             tables, then database rules
    seed.ts                 two sample companies (clearly fake data)
  messages/                 en.json, ta.json
  src/
    app/
      (auth)/               login, invite, setup, choose-company
      (app)/                dashboard, challans, receipts, matching, alerts,
                            masters, import, reports, settings, my
      q/[token]/            QR page
      api/                  PDF, photo and Excel downloads
    modules/                business logic, one folder per area
      auth/  company/  masters/  challan/  receipt/  ledger/
      deadline/  dashboard/  reminder/  excel/  research/  audit/
      matching/
        engine/             pure code: no database, no Next.js
          types.ts          input, output and the Matcher interface
          score.ts          shared by rule-score and min-cost flow
          fifo.ts  rule-score.ts  min-cost-flow.ts
          index.ts          picks the method by name
        service.ts          loads data, runs engine, logs, saves approval
    lib/                    db (tenant wrapper), decimal, dates, i18n, storage
    components/             shared UI
  tests/
    engine/                 fast, no database
    database/               real PostgreSQL
    e2e/                    phone-sized browser tests
    vectors/                matching cases as JSON, shared with the Python study
  storage/                  photos in development (not in git)
```

All database access goes through one wrapper in `lib/db`. It opens a transaction and sets the company, user and job worker from the session. A lint rule blocks direct use of the Prisma client elsewhere.

## 5. Matching engine

```ts
interface Matcher {
  method: "FIFO" | "RULE_SCORE" | "MIN_COST_FLOW";
  match(input: MatchInput, config: MatchConfig): MatchResult; // same input, same output
}
```

- One run takes **all** unmatched returns of one job worker together. With a single return line and simple per-unit costs, min-cost flow gives the same answer as picking the best scores, so it can only add value on a batch.
- Rule-score and min-cost flow share `score.ts`. Any difference then comes from the matching method, not the scoring.
- All three methods work on equivalent quantities in the challan's unit, so 480 pieces are matched as 96 kg.
- Quantities become whole thousandths (`BigInt`) inside the flow method. No floating point.
- "Leave unmatched" is always an option, with a cost. Excess returns end up there.
- Reasons are codes such as `CHALLAN_NUMBER_EXACT`, `OLDEST_OPEN`, `QUANTITY_EQUALS_PENDING`, shown in English or Tamil.
- Every run stores its input, settings, engine version, timings and the suggestions of all three methods. Only the chosen method is shown.

**Research export.** Off until the owner consents. IDs become random codes that change with every export, dates shift by a random number of days per company, and names, phones, notes, photos and challan numbers are left out. This is pseudonymised, not perfectly anonymous: unusual quantities could still identify a firm.

**Research warning.** A person who sees a suggestion tends to accept it. Approved matches are therefore not proof of the true match, and the paper must say so. The log records which method was shown, so this can be analysed.

## 6. Defaults I chose

| Topic | Default |
|---|---|
| Login | Staff: phone number + password. Job workers: one-time invite, no password. No SMS. A forgotten owner password is reset by a command-line script |
| Login length | A phone stays signed in for one year, renewed on use. Staff can sign out a lost phone |
| Invite length | 3 days, one use. A new phone needs a new invite |
| Challan number | Given on issue, e.g. `JW/26-27/0001`, restarts each April, at most 16 characters |
| Extra challan fields | GSTIN, HSN, taxable value, and three marked copies, as Rule 55 lists them. Printed only, no filing |
| Deadline clock | Starts on the challan date. If goods went straight from a supplier, it starts when the job worker received them |
| Last safe date | One day before the anniversary, the cautious reading. Accountant to confirm |
| Editing a deadline rule | Adds a new version with a "goods sent on or after" date; old versions stay visible |
| Small remainders | A rounding remainder such as 0.016 kg stays pending until someone records it as process loss |
| Rejected goods | Count as returned. Sending them for rework needs a new challan |
| Unused material returned | Entered as good, as the same item that was sent |
| WhatsApp | Logged as "opened", because WhatsApp does not tell us whether it was sent |
| PDF | Made by headless Chromium, which draws Tamil letters correctly |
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
| Partial returns | Module 6 | Module 5 | Module 7 |
| One return across three challans | Module 6 | Module 7 | Module 7 |
| Excess return | Module 6 | Module 7 | Module 7 |
| Scrap | Module 6 | Module 5 | - |
| Missing challan number | Module 6 | Module 7 | Module 7 |
| Two users saving at once | - | Module 7 | - |
| One company opening another's data | - | Every module | Module 1 onward |

| 100 kg rod, 480 pieces and 4 kg scrap | Module 6 | Module 0 | Module 7 |
| Confirmation, dispute, one-time invite | - | Module 0 | Module 4 |

Also: random sequences of dispatches, returns, matches and corrections must always keep the balance rule.

The database rules for all of Phase 1 are already in module 0, with their checks in `tests/database/sql/phase1.sql`. Later modules test the screens and server code on top of them.

## 9. Not in Phase 1

- GST filing, payments, AI prediction, route planning.
- Goods moving directly from one job worker to another. For now, record a return and then a new challan.
- Offline use. Entries need a connection.
- Crates (extension 1) are a design only. Rentals are not designed yet.

## 10. Known traps

- Prisma 7.10.1 `migrate diff` prints nothing and reports success if the config has no database URL. Always check that its output is not empty.
- Row security also applies to the table owner. A later migration that changes existing rows must lift `FORCE ROW LEVEL SECURITY` for that step and put it back, or it silently finds no rows.
- WhatsApp opens links to build a preview. An invite must be used only when a person presses the button, never when the page is opened.
- An invite link can be forwarded. Whoever presses the button first is signed in, so the page shows the job worker's name and staff see which phone was signed in.
- Tamil text is drafted by Claude and needs checking by a fluent Tamil speaker who knows shop-floor words.
- PostgreSQL 18 is installed on this computer but is not on the PATH. Docker is installed, but its engine did not respond.
