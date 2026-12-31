// Login, passwords, people and the activity log, through the same code the screens use.
import { describe, expect, test } from "vitest";
import {
  PASSWORD, accept, account, admin, audit, company, invite, invites, join, lib, me, newCompany, newPhone, newestCode, people, secrets, sessions, signIn, stateOf, worker, testNothingSecretIsStored, UNIT_NAMES,
} from "./login-setup";

describe("company set-up", () => {
  test("the first person becomes the owner and is signed in", async () => {
    const { owner, phone } = await newCompany("First Company");
    expect(owner).toMatchObject({ role: "OWNER", companyName: "First Company", user: { phone, hasPassword: true } });
    expect(await signIn(phone)).toMatchObject({ ok: true });
  });

  test("a phone number that is already used cannot be taken over", async () => {
    const { phone } = await newCompany();
    const again = await company.createCompany(
      { name: "Copy", address: "x", stateCode: "33", gstin: null }, { name: "Thief", phone, password: "another pass 77", language: "en" }, null, UNIT_NAMES,
    );
    expect(again).toEqual({ ok: false, error: "phoneTaken" });
    expect(await signIn(phone, "another pass 77")).toMatchObject({ ok: false });
    expect((await admin.query("SELECT 1 FROM company WHERE name = 'Copy'")).rowCount).toBe(0);
  });
});

describe("login limits", () => {
  test("after 5 wrong tries even the right password waits, for that phone only", async () => {
    const [one, two] = await Promise.all([newCompany(), newCompany()]);
    for (let i = 0; i < 5; i++) expect(await signIn(one.phone, `wrong ${i}`, "a")).toEqual({ ok: false, error: "loginWrong" });
    expect(await signIn(one.phone, PASSWORD, "b")).toEqual({ ok: false, error: "tooManyTries" });
    expect(await signIn(two.phone, PASSWORD, "a")).toMatchObject({ ok: true });
    // 15 minutes later it works again.
    await admin.query("UPDATE login_throttle SET window_start = window_start - interval '16 minutes'");
    expect(await signIn(one.phone, PASSWORD, "b")).toMatchObject({ ok: true });
  });

  test("many tries sent at the same moment cannot pass the limit", async () => {
    const { phone } = await newCompany();
    const results = await Promise.all(Array.from({ length: 12 }, (_, i) => signIn(phone, `wrong ${i}`, "burst")));
    expect(results.filter((result) => !result.ok && result.error === "loginWrong")).toHaveLength(5);
  });

  test("one address trying many phone numbers is stopped", async () => {
    await admin.query("DELETE FROM login_throttle");
    const results = [];
    for (let i = 0; i < 32; i += 8) {
      results.push(...(await Promise.all(Array.from({ length: 8 }, () => signIn(newPhone(), "guess 1234", "attacker")))));
    }
    expect(results.filter((result) => !result.ok && result.error === "tooManyTries")).toHaveLength(2);
  });

  test("an unknown phone number and a wrong password give the same answer", async () => {
    const { phone } = await newCompany();
    expect(await signIn(phone, "wrong")).toEqual(await signIn(newPhone(), "wrong"));
  });
});

describe("passwords", () => {
  test("changing it needs the old one and logs out the other phones", async () => {
    const { owner, phone } = await newCompany();
    const other = await signIn(phone);
    if (!other.ok) throw new Error(other.error);
    const change = (current: string, next: string) => account.changePassword(owner, { current, next, address: "test" });
    expect(await change("wrong", "vaigai bridge 41")).toBe("currentWrong");
    expect(await change(PASSWORD, "12345678")).toBe("passwordEasy");
    expect(await change(PASSWORD, "vaigai bridge 41")).toBe("ok");
    expect(await stateOf(other.code)).toBe("signedOut");
    expect((await sessions.findSession((await newestCode(phone, "vaigai bridge 41"))!)).state).toBe("signedIn");
    expect(await signIn(phone)).toMatchObject({ error: "loginWrong" });
  });

  test("the command line can give an owner a new password, and only an owner", async () => {
    const { owner, phone, code } = await newCompany();
    const store = await join(owner);
    expect(await account.resetOwnerPassword(store.phone)).toBeNull();
    const temporary = await account.resetOwnerPassword(phone);
    secrets.add(temporary!);
    expect(await stateOf(code)).toBe("signedOut");
    expect(await signIn(phone, temporary!)).toMatchObject({ ok: true });
  });

  test("a second company for a signed-in owner opens on the same phone", async () => {
    const { owner, code } = await newCompany("One");
    expect(await company.createCompany({ name: "Two", address: "x", stateCode: "33", gstin: null }, owner, null, UNIT_NAMES)).toMatchObject({ ok: true });
    expect(await me(code)).toMatchObject({ companyName: "Two", companies: [{ companyName: "One" }, { companyName: "Two" }] });
  });
});

describe("people", () => {
  test("a removed user is out at once and cannot come back", async () => {
    const { owner } = await newCompany();
    const store = await join(owner);
    const open = await invites.createNewLink(owner, store.me.membershipId);
    if (!open.ok) throw new Error(open.error);
    expect(await people.removeMember(owner, store.me.membershipId)).toBe("ok");
    expect(await stateOf(store.code)).toBe("signedOut");
    expect(await signIn(store.phone)).toEqual({ ok: false, error: "noCompany" });
    expect(await accept(open.code)).toEqual({ ok: false, error: "inviteCancelled" });
    // A fresh invite from the owner brings them back, with the new role.
    const back = await join(owner, { phone: store.phone, role: "ACCOUNTANT" });
    expect(back.me).toMatchObject({ role: "ACCOUNTANT", membershipId: store.me.membershipId });
  });

  test("a switched-off membership is refused even if the phone's access was left behind", async () => {
    const { owner } = await newCompany();
    const store = await join(owner);
    await admin.query("UPDATE membership SET disabled_at = now() WHERE id = $1", [store.me.membershipId]);
    expect((await admin.query("SELECT 1 FROM session_access WHERE session_id = $1", [store.me.sessionId])).rowCount).toBe(1);
    expect(await stateOf(store.code)).toBe("signedOut");
  });

  test("removing someone while they accept an invite never leaves them signed in", async () => {
    const { owner } = await newCompany();
    for (let i = 0; i < 6; i++) {
      const jobWorker = await join(owner, worker(`Platers ${i}`));
      const link = await invites.createNewLink(owner, jobWorker.me.membershipId);
      if (!link.ok) throw new Error(link.error);
      const [accepted, removed] = await Promise.all([accept(link.code), people.removeMember(owner, jobWorker.me.membershipId)]);
      expect(removed).toBe("ok");
      if (accepted.ok) expect(await stateOf(accepted.code)).toBe("signedOut");
    }
  });

  test("the owner can log out one lost phone; the other phone stays", async () => {
    const { owner } = await newCompany();
    const store = await join(owner);
    const second = await signIn(store.phone);
    if (!second.ok) throw new Error(second.error);
    const phones = (await people.listPeople(owner)).people.find((person) => person.membershipId === store.me.membershipId)!.phones;
    expect(phones).toHaveLength(2);
    const lost = (await admin.query("SELECT a.id FROM session_access a WHERE a.session_id = $1", [store.me.sessionId])).rows[0].id;
    expect(await people.endPhone(owner, lost)).toBe(true);
    expect(await stateOf(store.code)).toBe("signedOut");
    expect(await stateOf(second.code)).toBe("signedIn");
  });

  test("the last owner stays; with two owners, removing each other at once leaves one", async () => {
    const { owner } = await newCompany();
    expect(await people.removeMember(owner, owner.membershipId)).toBe("lastOwner");
    for (let i = 0; i < 4; i++) {
      const fresh = await newCompany();
      const second = await join(fresh.owner, { role: "OWNER" });
      const results = await Promise.all([
        people.removeMember(fresh.owner, second.me.membershipId), people.removeMember(second.me, fresh.owner.membershipId),
      ]);
      expect(results.sort()).toEqual(["lastOwner", "ok"]);
      const left = await admin.query("SELECT 1 FROM membership WHERE company_id = $1 AND role = 'OWNER' AND disabled_at IS NULL", [fresh.owner.companyId]);
      expect(left.rowCount).toBe(1);
    }
  });
});

describe("activity log", () => {
  test("it says who did what", async () => {
    const { owner } = await newCompany();
    const store = await join(owner);
    await company.updateCompany(owner, { name: "New Name", address: "2 Test Street", stateCode: "33", gstin: null });
    await people.removeMember(owner, store.me.membershipId);
    const { rows } = await lib.inCompany(owner.actor, (tx) => audit.readLog(tx, 1));
    expect(rows.map((row) => [row.who, row.action])).toEqual([
      ["Owner", "member.remove"], ["Owner", "company.update"], ["Store Person", "login.invite"],
      ["Owner", "invite.create"], ["Owner", "login.password"], ...Array(5).fill(["Owner", "unit.create"]), ["Owner", "company.create"],
    ]);
    expect(rows[1]).toMatchObject({ before: { name: "Test Fasteners" }, after: { name: "New Name" } });
  });

  test("times set by the database are read correctly, whatever its time zone", async () => {
    const { owner } = await newCompany();
    await invite(owner);
    const { rows } = await lib.inCompany(owner.actor, (tx) => audit.readLog(tx, 1));
    for (const row of rows) expect(Math.abs(Date.now() - row.at.getTime())).toBeLessThan(60_000);
    const [open] = (await people.listPeople(owner)).invites;
    expect(Math.abs(open!.expiresAt.getTime() - Date.now() - 7 * 24 * 60 * 60 * 1000)).toBeLessThan(60_000);
    // And dates sent by the app are saved correctly.
    const saved = await admin.query("SELECT expires_at - now() BETWEEN interval '364 days 23 hours' AND interval '365 days' AS ok FROM session WHERE id = $1", [owner.sessionId]);
    expect(saved.rows[0].ok).toBe(true);
  });

  test("the app's own code cannot change or delete it", async () => {
    const { owner } = await newCompany();
    const attempt = (work: Parameters<typeof lib.inCompany>[1]) => expect(lib.inCompany(owner.actor, work)).rejects.toThrow(/permission denied/);
    await attempt((tx) => tx.auditEvent.updateMany({ data: { action: "nothing" } }));
    await attempt((tx) => tx.auditEvent.deleteMany());
  });

  test("a job worker cannot read it", async () => {
    const { owner } = await newCompany();
    const jobWorker = await join(owner, worker());
    expect((await lib.inCompany(jobWorker.me.actor, (tx) => audit.readLog(tx, 1))).rows).toEqual([]);
  });
});

testNothingSecretIsStored();
