# LOOPLOG

What went out, who has it, and what has not come back.

A phone-friendly web app for small Indian manufacturers that send goods for job work. English and Tamil.

**Status:** Phase 1 is built (modules 0 to 10):

- login, companies, roles, one-time invites and the activity log;
- items, units, processes, job workers, and the rules for what comes back (480 pins use up 96 kg of rod);
- outward challans with photos, the stock ledger, corrections with a reason, and a PDF in three copies with a QR code;
- job workers scan the paper, log in and confirm what arrived; a different quantity becomes a dispute that staff close with a note;
- inward entries: good, scrap, rejected, lost in the process or short, also as another item or unit; scrap comes back to the store or stays with the job worker; a wrong line is corrected with a reason;
- matching returned goods to challans: the app suggests with reasons, and a person approves, chooses differently, or keeps the extra with an explanation. Three methods: oldest challan first, best score first, and best for all returns together. Every suggestion and choice is logged for research;
- a dashboard of who has what and for how long, alerts for late goods and for goods near their return limit, limits that the owner can change, and a reminder that opens WhatsApp with the message typed in;
- import from Excel (items, job workers, goods that are out now), a report for the accountant on the screen and as an Excel file, and a file without names for research, only if the owner allows it;
- backup and restore of the database and the photos together, and a check of the settings of a server.

Before real use: an accountant should look at the challan, the report and the return limits, and somebody who speaks Tamil every day should read the Tamil words.

- [Handover: start here if you are new to the code](docs/handover.md)
- [How to run it](docs/run.md)
- [Backup and restore](docs/backup.md)
- [Putting it on the internet](docs/go-live.md)
- [Phase 1 plan](docs/plan.md)
- [What is in the research file](docs/research-file.md)
- [Crate design, not built](docs/extension-1.md)

LOOPLOG does not file GST returns or collect payments. Confirm GST treatment with your accountant.
