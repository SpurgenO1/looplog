# Extension 1: returnable crates, bins and pallets

**Status: design accepted on 31 December 2026. Not built. Do not build until asked.**

Tested SQL draft: [extension-1.sql](extension-1.sql). It applies on top of the Phase 1 migrations.

## User story

> As store staff, I record crates sent to and returned by each customer in under a minute, so the owner can see who has how many, how much deposit we hold, and who should pay for damage or loss.

Done when:
- Each customer's balance = opening + sent - good - damaged - lost.
- A return can mix good and damaged crates, with a photo of the damage. Lost crates are reported separately.
- Damage and loss charges are suggested from the item's rates; staff can change them with a reason.
- A deposit refund can never be more than the deposit held.
- Owner and store staff can print a slip and send a WhatsApp reminder.

## Database changes

**A. Shared ledger.** Phase 1 now records a "from" and a "to" holder on every movement, so crates only add to it: customers become holders, `DAMAGED` becomes a stock condition, and `stock_movement` gains `returnable_line_id`. Nothing in Phase 1 has to change later.

**B. Crates.** `customer`, `returnable_note` (out, in, or lost), `returnable_line`; `item` gains a returnable type and deposit, damage and loss rates.

**C. Money record.** `money_entry` (append-only) and `customer_money_balance`. Rupees cannot share a column with quantities, so this is a separate record, not a second stock system. Extension 2 reuses it for rental charges.

## Screens

| Screen | Path | Who |
|---|---|---|
| Crate balance by customer: count, estimated age, deposit held, charges due | `/crates` | Owner, store, accountant |
| One customer: history, balance, money, slip, WhatsApp | `/crates/[customerId]` | Owner, store, accountant |
| Send crates | `/crates/out` | Owner, store |
| Receive crates: good or damaged, photo | `/crates/in` | Owner, store |
| Report lost crates | `/crates/lost` | Owner |
| Damaged crates in store: repair or write off | `/crates/damaged` | Owner, store (write-off: owner) |
| Deposit in, refund, charge | `/crates/[customerId]/money` | Owner (store: deposit in only) |
| Customers, and crate types with rates | `/masters/customers`, `/masters/items` | Owner, store |
| Opening balances from Excel | `/import` | Owner, store |

## Rules

- Crates are counted by type. No QR tag per crate.
- Lost crates are entered on a separate loss report. They go from the customer to Lost and are never recorded as received into our store.
- Age is an estimate: returns are assumed to clear the oldest crates first, using the Phase 1 FIFO method. Every screen, slip and export labels it "estimated".
- A customer returning more than their balance is recorded, because the crates really arrived. The balance goes below zero, shows a warning and asks for a reason.
- Until stock by location (extension 4) is on, the app does not stop staff sending more crates than the store has on record.
- Money entries record what happened elsewhere. No payment collection and no invoices.

## Risks

| Risk | Handling |
|---|---|
| Opening counts are wrong or disputed | Import with preview; print a statement for the customer to sign |
| Crates leave without being recorded | Quick entry now; extension 5 creates the crate note from the dispatch |
| Another firm's crates come back | Excess warning and a reason |
| Tax on kept deposits or charges is unclear | "Confirm GST treatment with your accountant" on slips and reports |
| Staff hide theft as "lost" or "damaged" | Photo, reason, activity log; write-offs and refunds by owner only |

## Tests

Already passing on the draft SQL: 18 crate checks (`tests/database/sql/extension1-design.sql`), applied to a database that already holds Phase 1 movements, and two refunds at once (one refused).

To add with the code:
- Partial returns over several weeks, and mixed good, damaged and lost lines.
- Estimated age against hand-worked cases.
- Charges from rates, with a changed charge needing a reason.
- Role limits, including refunds and write-offs; job workers see nothing.
- One company opening another's customer, slip PDF or photo.
- Opening balance import with errors, and the same file loaded twice.
- Random sequences: every item adds up to zero across all holders.
- Phone-sized browser run in English and Tamil.

## How extensions 2 to 5 use the same ledger

| Extension | Movement | New idea it needs |
|---|---|---|
| 2 Rental | Store to customer and back | Bookings by date (a promise, not a movement); reuses money record |
| 3 Purchase and receipt | Outside to store | Order balance per line, like challan pending |
| 4 Stock by location | Store to store | More store holders; opening count; "no negative stock" switched on (tested) |
| 5 Dispatch and proof | Store to customer | Vehicle, delivery photo or signature; creates crate notes |

Extension 4 can now tell raw and processed parts apart, because a return may be a different item from what was sent.
