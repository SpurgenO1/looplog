# The research file

A file for studies about matching returned goods to challans. It shows what the three methods suggested and what people decided. An owner downloads it under Menu, "Data for research". LOOPLOG sends it to nobody.

## Permission

- It is off until an owner presses "Allow the file", and an owner can stop it at any time. The activity log keeps both, and every download.
- A file that was already given away cannot be called back.
- Ask the firm in writing before you use its file in a paper. Your college may also need an ethics approval.

## What is hidden

| In LOOPLOG | In the file |
|---|---|
| Firms, people, items, job workers, entries, challans | A random code, such as `W-3f9a12c4`. The same thing has the same code in one file, and another code in the next file |
| Dates | All moved by the same random number of whole weeks, between 10 and 30 years. The days between two dates and the day of the week stay true. The file does not say how many weeks |
| The challan number that the job worker wrote | Only which coded challan it fits, and how well. The number itself is left out |
| A unit that the firm made itself | `OTHER` |
| Names, phone numbers, addresses, GSTINs, notes, photos, values in rupees, database ids | Not in the file |

This is **pseudonymised, not perfectly anonymous**. Quantities are real. Someone who knows the firm could recognise an unusual quantity. Look at the file before you share it.

## Fields

`format` is `looplog-research-1`. `sampleData` is `true` when the company has sample data from `npm run db:seed`; do not use such a file as real data. `cutToNewestRuns` is a number when the log was too long and only its newest part is in the file.

**`items`**: `item`, `unit`, `decimals`, and `goodsClass` (`INPUT`, `CAPITAL_GOODS` or `EXEMPT_TOOLING`).

**`runs`**: one for each time a person saved on the matching screen.

| Field | Meaning |
|---|---|
| `run`, `day`, `jobWorker` | Codes, and the moved date |
| `shownMethod` | The only method that the person saw: `FIFO`, `RULE_SCORE` or `MIN_COST_FLOW` |
| `engineVersion`, `config` | To repeat the calculation |
| `microseconds` | The time that each method took |
| `open` | Every challan line that was open then: `line`, `item`, `challan`, `lineNo`, `challanDate`, `pending` |
| `full` | Challans that were already full, because a job worker may still write their number |
| `returns` | Every line that waited: `line`, `entry`, `lineNo`, `item`, `receivedDate`, `quantity` (in the unit of the goods that were sent), `stated` |
| `stated` | `null`: no number was written. `{"fits": []}`: a number was written, and it fits no challan. Otherwise the challans that it fits, with `EXACT` or `PART` |
| `suggestions` | What **all three** methods suggested for the lines that were decided: `method`, `return`, `open` (`null` means no challan), `quantity`, `score`, `reasons` |

**`decisions`**: one for each line that a person decided.

| Field | Meaning |
|---|---|
| `run` | The run that it belongs to |
| `return`, `item`, `outcome` | The line. `outcome` is `GOOD`, `SCRAP`, `SCRAP_KEPT`, `REJECTED`, `PROCESS_LOSS` or `SHORT` |
| `type` | `ACCEPTED` (exactly as shown), `CHANGED`, `MANUAL` (nothing was suggested), `LEFT_UNMATCHED` or `EXCESS_KEPT` |
| `matches` | `open`, `quantity`, and `takenBackLater` when someone took the match back afterwards |
| `keptQuantity` | The extra that was kept without a challan |

Quantities and scores are text, so that no decimal is lost. In Python, read them with `decimal.Decimal`.

## Limits of this data

- **A decision is not proof of the true match.** People tend to accept what they see, and they saw only `shownMethod`. A paper must say so. Lines where the job worker wrote an exact number are a better check.
- The other two methods were calculated for the same moment, but nobody saw their suggestions.
- Only saved decisions are in the log. A person who looked and left saved nothing.
- Entries that were cancelled before matching are not in it.
