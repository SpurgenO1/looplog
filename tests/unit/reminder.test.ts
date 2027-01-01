// The words of a reminder, and what the owner types for a return limit.
import { describe, expect, test } from "vitest";
import { readDay } from "@/lib/dates";
import { readLimit } from "@/modules/deadline";
import { isDue } from "@/modules/reminder";
import { reminderMessage, whatsappAddress, type ReminderFacts, type ReminderItem } from "@/modules/reminder/message";

const day = (text: string) => readDay(text)!;
const rod: ReminderItem = { name: "Steel rod", nameTa: "எஃகு கம்பி", unit: "KG", quantity: "1100.5", challans: [{ number: "JW/26-27/0001", date: day("2026-04-01") }, { number: "JW/26-27/0004", date: day("2026-05-02") }], moreChallans: 0 };
const facts: ReminderFacts = { worker: "Murugan Works", company: "Kaveri", items: [rod], by: null, link: null };

describe("the message", () => {
  test("says who asks, what is still there, and from which challans", () => {
    expect(reminderMessage("en", facts)).toBe(
      "Hello Murugan Works. This is Kaveri.\nThese goods are still with you:\n\n- 1,100.5 KG Steel rod (JW/26-27/0001, 1 Apr 2026; JW/26-27/0004, 2 May 2026)\n\nPlease send them back, or tell us when they will come.",
    );
  });
  test("is in Tamil for a job worker who chose Tamil, with the Tamil name of the item", () => {
    const words = reminderMessage("ta", facts);
    expect(words).toContain("- எஃகு கம்பி: 1,100.5 KG (JW/26-27/0001, 1 ஏப்., 2026; ");
    expect(words.replace(/Murugan Works|Kaveri|KG|JW/g, "")).not.toMatch(/[A-Za-z]/);
  });
  test("names the day when a return limit is near, and gives the link only to someone with a login", () => {
    const words = reminderMessage("en", { ...facts, by: day("2027-03-31"), link: "https://looplog.example" });
    expect(words).toContain("Please send them back by 31 Mar 2027.\n\nYour list: https://looplog.example");
    expect(words).not.toContain("tell us when");
  });
  test("says so when there are more challans or items than it names", () => {
    const words = reminderMessage("en", { ...facts, items: Array.from({ length: 8 }, () => ({ ...rod, moreChallans: 2 })) });
    expect(words.match(/Steel rod/g)).toHaveLength(6);
    expect(words).toContain("; and 2 more)");
    expect(words).toContain("- and 2 more items");
  });
  test("stays short enough for the address that opens WhatsApp, also with the longest Tamil names", () => {
    const long = { ...rod, nameTa: "எஃகு கம்பி ".repeat(20), moreChallans: 99, challans: Array.from({ length: 3 }, () => rod.challans[0]!) };
    const words = reminderMessage("ta", { worker: "முருகன் ".repeat(20), company: "காவேரி ".repeat(20), items: Array.from({ length: 50 }, () => long), by: day("2027-03-31"), link: "https://looplog.example" });
    expect(whatsappAddress("+919876543210", words).length).toBeLessThan(8_000);
  });
  test("opens the chat of the right number, with every sign of the message kept", () => {
    const address = new URL(whatsappAddress("+919876543210", "a & b = 1 + 1?\n# கம்பி"));
    expect(address.origin + address.pathname).toBe("https://wa.me/919876543210");
    expect(address.searchParams.get("text")).toBe("a & b = 1 + 1?\n# கம்பி");
  });
});

test("a reminder is due when something new happened after the day of the last one, in Indian time", () => {
  const last = (at: string) => ({ at: new Date(at), who: "Owner", message: "x" });
  expect(isDue(null, null)).toBe(false);
  expect(isDue(day("2027-01-10"), null)).toBe(true);
  expect(isDue(day("2027-01-10"), last("2027-01-09T18:00:00Z"))).toBe(true); // 11:30 pm on the 9th in India
  expect(isDue(day("2027-01-10"), last("2027-01-09T19:00:00Z"))).toBe(false); // half past midnight on the 10th
  expect(isDue(day("2027-01-10"), last("2027-01-12T10:00:00Z"))).toBe(false);
});

describe("what the owner types for a limit", () => {
  const read = (fields: Record<string, string>) => {
    const form = new FormData();
    for (const [name, value] of Object.entries({ goodsClass: "INPUT", months: "12", alertDays: "60, 30, 7", from: "2027-01-01", seen: "x", ...fields })) form.set(name, value);
    return readLimit(form);
  };
  test("is read as it was meant", () => {
    expect(read({})).toEqual({ goodsClass: "INPUT", months: 12, alertDays: [60, 30, 7], from: day("2027-01-01"), seen: "x" });
    expect(read({ alertDays: " 7 30,30  90 " })).toMatchObject({ alertDays: [90, 30, 7] });
    expect(read({ noLimit: "on", months: "" })).toMatchObject({ months: null, alertDays: [60, 30, 7] });
    expect(read({ noLimit: "on", months: "12", alertDays: "" })).toMatchObject({ months: null, alertDays: [60, 30, 7] });
  });
  test.each([["", "monthsWrong"], ["0", "monthsWrong"], ["121", "monthsWrong"], ["1.5", "monthsWrong"], ["-3", "monthsWrong"], ["1e2", "monthsWrong"]])("months %j: %s", (months, problem) => {
    expect(read({ months })).toBe(problem);
  });
  test.each(["", "0", "366", "x", "30.5", "6,5,4,3,2,1"])("alert days %j are refused", (alertDays) => expect(read({ alertDays })).toBe("alertDaysWrong"));
  test("a wrong day or an unknown kind of goods is refused", () => {
    expect(read({ from: "2027-02-30" })).toBe("dateWrong");
    expect(read({ goodsClass: "GOLD" })).toBe("notFound");
  });
});
