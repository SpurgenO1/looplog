// One-time invites, and keeping companies apart, through the same code the screens use.
import { describe, expect, test } from "vitest";
import {
  accept, admin, audit, invite, invites, join, lib, me, newCompany, newPhone, people, secrets, sessions, signIn, stateOf, worker, testNothingSecretIsStored,
} from "./login-setup";

describe("one-time invites", () => {
  test("an invite signs in one person with the invited role", async () => {
    const { owner } = await newCompany();
    const store = await join(owner);
    expect(store.me).toMatchObject({ role: "STORE", companyId: owner.companyId });
    const jobWorker = await join(owner, worker());
    expect(jobWorker.me).toMatchObject({ role: "JOB_WORKER", user: { hasPassword: false } });
    expect(jobWorker.me.actor.jobWorkerId).toBeTruthy();
  });

  test("opening the link does not use it, and shows only the end of the phone number", async () => {
    const { owner } = await newCompany();
    const { code, phone } = await invite(owner, worker("Shown Platers"));
    for (let i = 0; i < 3; i++) {
      expect(await invites.previewInvite(code)).toEqual({
        ok: true, step: "press", companyName: "Test Fasteners", name: "Worker", role: "JOB_WORKER", firm: "Shown Platers", phoneEnd: phone.slice(-4),
      });
    }
    expect(await accept(code)).toMatchObject({ ok: true });
  });

  test("a used invite does not work again", async () => {
    const { owner } = await newCompany();
    const { code } = await invite(owner);
    expect(await accept(code)).toMatchObject({ ok: true });
    expect(await accept(code)).toEqual({ ok: false, error: "inviteUsed" });
    expect(await invites.previewInvite(code)).toEqual({ ok: false, error: "inviteUsed" });
  });

  test("an expired invite does not work", async () => {
    const { owner } = await newCompany();
    const { code, inviteId } = await invite(owner);
    // Move the whole invite 8 days into the past. Only a test may do this, by switching the guard off.
    await admin.query("ALTER TABLE invite DISABLE TRIGGER invite_guard");
    await admin.query("UPDATE invite SET created_at = created_at - interval '8 days', expires_at = expires_at - interval '8 days' WHERE id = $1", [inviteId]);
    await admin.query("ALTER TABLE invite ENABLE TRIGGER invite_guard");
    expect(await accept(code)).toEqual({ ok: false, error: "inviteExpired" });
    expect(await invites.previewInvite(code)).toEqual({ ok: false, error: "inviteExpired" });
  });

  test("a cancelled invite does not work", async () => {
    const { owner } = await newCompany();
    const { code, inviteId } = await invite(owner);
    expect(await invites.cancelInvite(owner, inviteId)).toBe(true);
    expect(await accept(code)).toEqual({ ok: false, error: "inviteCancelled" });
    expect(await invites.cancelInvite(owner, inviteId)).toBe(false);
  });

  test("a wrong code finds nothing", async () => {
    expect(await accept("x".repeat(43))).toEqual({ ok: false, error: "inviteUnknown" });
  });

  test("a new invite for the same phone replaces the old one", async () => {
    const { owner } = await newCompany();
    const phone = newPhone();
    const old = await invite(owner, { phone });
    const fresh = await invite(owner, { phone });
    expect(await accept(old.code)).toEqual({ ok: false, error: "inviteCancelled" });
    expect(await accept(fresh.code)).toMatchObject({ ok: true });
    expect(await invites.createInvite(owner, { role: "STORE", name: "Again", phone })).toEqual({ ok: false, error: "alreadyMember" });
  });

  test("two people pressing at once: exactly one gets in", async () => {
    const { owner } = await newCompany();
    for (const input of [worker(), {}, worker("Other Platers")]) {
      const { code, phone } = await invite(owner, input);
      const results = await Promise.all([accept(code), accept(code), accept(code)]);
      expect(results.filter((result) => result.ok)).toHaveLength(1);
      for (const result of results) if (!result.ok) expect(["inviteUsed", "tryAgain"]).toContain(result.error);
      const saved = await admin.query(
        `SELECT count(DISTINCT u.id)::int AS people, count(DISTINCT m.id)::int AS memberships, count(a.id)::int AS phones
           FROM app_user u JOIN membership m ON m.user_id = u.id JOIN session_access a ON a.membership_id = m.id WHERE u.phone = $1`, [phone],
      );
      expect(saved.rows[0]).toEqual({ people: 1, memberships: 1, phones: 1 });
    }
  });

  test("a weak password is refused and the invite stays usable", async () => {
    const { owner } = await newCompany();
    const { code } = await invite(owner);
    expect(await accept(code, "12345678")).toEqual({ ok: false, error: "passwordEasy" });
    expect(await accept(code)).toMatchObject({ ok: true });
  });

  test("a new link lets staff set a new password and logs out their old phones", async () => {
    const { owner } = await newCompany();
    const store = await join(owner);
    const link = await invites.createNewLink(owner, store.me.membershipId);
    if (!link.ok) throw new Error(link.error);
    secrets.add(link.code).add("vaigai bridge 41");
    expect(await accept(link.code, "vaigai bridge 41")).toMatchObject({ ok: true });
    expect(await stateOf(store.code)).toBe("signedOut");
    expect(await signIn(store.phone)).toMatchObject({ error: "loginWrong" });
    expect(await signIn(store.phone, "vaigai bridge 41")).toMatchObject({ ok: true });
  });
});

describe("one person in two companies", () => {
  test("a job worker can work for two companies, each phone opening only what it was invited to", async () => {
    const [a, b] = await Promise.all([newCompany("A"), newCompany("B")]);
    const inA = await join(a.owner, worker());
    const inviteB = await invite(b.owner, { ...worker(), phone: inA.phone });
    // On another phone, the link from B opens B only.
    const other = await accept(inviteB.code);
    if (!other.ok) throw new Error(other.error);
    expect(await me(other.code)).toMatchObject({ companyName: "B", companies: [{ companyName: "B" }] });
    // On the phone already signed in to A, a second link adds B.
    const link = await invites.createNewLink(b.owner, (await me(other.code)).membershipId);
    if (!link.ok) throw new Error(link.error);
    secrets.add(link.code);
    const both = await accept(link.code, "", inA.code);
    if (!both.ok) throw new Error(both.error);
    const here = await me(both.code);
    expect(here).toMatchObject({ companyName: "B", companies: [{ companyName: "A" }, { companyName: "B" }] });
    expect(await stateOf(inA.code)).toBe("signedOut"); // the old code was replaced
    expect(await sessions.chooseCompany(both.code, inA.me.membershipId)).toBe(true);
    expect(await me(both.code)).toMatchObject({ companyName: "A" });
    // B logs out this phone: A still works on it.
    const phones = (await people.listPeople(b.owner)).people.find((person) => person.role === "JOB_WORKER")!.phones;
    for (const phone of phones) await people.endPhone(b.owner, phone.id);
    expect(await me(both.code)).toMatchObject({ companyName: "A", companies: [{ companyName: "A" }] });
    expect(await stateOf(other.code)).toBe("signedOut");
  });

  test("an invite from one company can never open another company", async () => {
    const [a, b] = await Promise.all([newCompany("A"), newCompany("B")]);
    // B invites the owner of A. The link holder must know the password of that account.
    const ownerOfA = await invite(b.owner, { phone: a.phone });
    expect(await invites.previewInvite(ownerOfA.code)).toMatchObject({ step: "currentPassword" });
    expect(await accept(ownerOfA.code, "a new password 5")).toEqual({ ok: false, error: "loginWrong" });
    // B invites a job worker of A as staff. A link may not set a password for them.
    const inA = await join(a.owner, worker());
    const asStaff = await invite(b.owner, { phone: inA.phone });
    expect(await accept(asStaff.code)).toEqual({ ok: false, error: "inviteOtherCompany" });
    // With the right password the owner of A may join B, and that phone opens only B.
    const joined = await accept(ownerOfA.code);
    if (!joined.ok) throw new Error(joined.error);
    expect(await me(joined.code)).toMatchObject({ companyName: "B", role: "STORE", companies: [{ companyName: "B" }] });
    // B cannot reset the password now, because the person also belongs to A.
    const reset = await invites.createNewLink(b.owner, (await me(joined.code)).membershipId);
    if (!reset.ok) throw new Error(reset.error);
    expect(await accept(reset.code, "a new password 5")).toEqual({ ok: false, error: "inviteOtherCompany" });
  });

  test("a stranger who registered the phone number first does not get in later", async () => {
    const [real, stranger] = await Promise.all([newCompany("Real"), newCompany("Stranger")]);
    const invited = await invite(real.owner, { ...worker(), phone: stranger.phone });
    // The real person does not know the stranger's password, so nothing is joined.
    expect(await accept(invited.code, "")).toEqual({ ok: false, error: "loginWrong" });
    const login = await signIn(stranger.phone);
    if (!login.ok) throw new Error(login.error);
    expect(await me(login.code)).toMatchObject({ companyName: "Stranger", companies: [{ companyName: "Stranger" }] });
  });

  test("a password login offers both companies, and only these", async () => {
    const [a, b] = await Promise.all([newCompany("A"), newCompany("B")]);
    const ready = await invite(b.owner, { phone: a.phone });
    expect(await accept(ready.code)).toMatchObject({ ok: true });
    const login = await signIn(a.phone);
    if (!login.ok) throw new Error(login.error);
    const found = await sessions.findSession(login.code);
    if (found.state !== "choose") throw new Error(found.state);
    expect(found.companies.map((row) => row.companyName).sort()).toEqual(["A", "B"]);
    expect(await sessions.chooseCompany(login.code, b.owner.membershipId)).toBe(false); // someone else's
    expect(await stateOf(login.code)).toBe("choose");
  });
});

describe("one company opening another company's data", () => {
  test("nothing of company A can be seen, cancelled, removed, logged out or changed by the owner of B", async () => {
    const [a, b] = await Promise.all([newCompany("A"), newCompany("B")]);
    const store = await join(a.owner);
    const waiting = await invite(a.owner);
    const access = (await admin.query("SELECT id FROM session_access WHERE session_id = $1", [store.me.sessionId])).rows[0].id;
    const firm = (await join(a.owner, worker())).me.actor.jobWorkerId!;

    expect((await people.listPeople(b.owner)).people.map((person) => person.phone)).toEqual([b.phone]);
    expect((await people.listPeople(b.owner)).invites).toEqual([]);
    expect(await invites.cancelInvite(b.owner, waiting.inviteId)).toBe(false);
    expect(await people.removeMember(b.owner, store.me.membershipId)).toBe("notFound");
    expect(await people.endPhone(b.owner, access)).toBe(false);
    expect(await invites.createNewLink(b.owner, store.me.membershipId)).toEqual({ ok: false, error: "notFound" });
    expect(await invites.createInvite(b.owner, { role: "JOB_WORKER", name: "X", phone: newPhone(), jobWorkerId: firm })).toEqual({ ok: false, error: "notFound" });
    const log = await lib.inCompany(b.owner.actor, (tx) => audit.readLog(tx, 1));
    expect(log.rows.every((row) => row.who === "Owner" && row.after.name !== "Store Person")).toBe(true);

    // Everything in A still works.
    expect(await stateOf(store.code)).toBe("signedIn");
    expect(await accept(waiting.code)).toMatchObject({ ok: true });
    // Even with company A's id put into B's session, the database shows no people of A.
    const forged = { ...b.owner.actor, companyId: a.owner.companyId };
    await expect(lib.inCompany(forged, (tx) => audit.log(tx, { companyId: a.owner.companyId, membershipId: b.owner.membershipId },
      { action: "company.update", entityType: "company", entityId: a.owner.companyId }))).rejects.toThrow();
  });
});

testNothingSecretIsStored();
