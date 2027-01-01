// The words of a WhatsApp reminder, in the language of the job worker. Staff see it in WhatsApp, and can change it there, before they send it.
import { createTranslator } from "next-intl";
import { nameIn } from "@/i18n/name";
import { showDay } from "@/i18n/time";
import type { Language } from "@/i18n/languages";
import { showQuantity } from "@/lib/decimal";
import en from "../../../messages/en.json";
import ta from "../../../messages/ta.json";

const MOST_ITEMS = 6;
const LONGEST = 60; // the address that opens WhatsApp holds the whole message, so it must not grow without end

export type ReminderItem = { name: string; nameTa: string | null; unit: string; quantity: string; challans: { number: string; date: Date }[]; /** How many more challans have this item. */ moreChallans: number };
export type ReminderFacts = {
  worker: string; company: string; items: ReminderItem[];
  /** The first limit that is near. Null when there is none, or when one has passed. */
  by: Date | null;
  /** Their list in the app. Null when they have no login. */
  link: string | null;
};

export function reminderMessage(language: Language, { worker, company, items, by, link }: ReminderFacts): string {
  const t = createTranslator({ locale: language, messages: language === "ta" ? ta : en, namespace: "reminder.message" });
  const short = (words: string) => (words.length > LONGEST ? `${words.slice(0, LONGEST - 1).trimEnd()}…` : words);
  const rows = items.slice(0, MOST_ITEMS).map((item) => {
    const challans = item.challans.map(({ number, date }) => t("challan", { number, day: showDay(language, date) }));
    if (item.moreChallans > 0) challans.push(t("moreChallans", { count: item.moreChallans }));
    return `- ${t("item", { quantity: showQuantity(item.quantity), unit: item.unit, item: short(nameIn(language, item)), challans: challans.join("; ") })}`;
  });
  if (items.length > MOST_ITEMS) rows.push(`- ${t("moreItems", { count: items.length - MOST_ITEMS })}`);
  return [
    `${t("hello", { worker: short(worker), company: short(company) })}\n${t("still")}`,
    rows.join("\n"),
    by ? t("by", { day: showDay(language, by) }) : t("soon"),
    ...(link ? [t("list", { link })] : []),
  ].join("\n\n");
}

/** A click-to-send link. It opens a chat with the message typed in; nothing is sent until the person presses send. */
export const whatsappAddress = (phone: string, message: string) => `https://wa.me/${phone.replace(/\D/g, "")}?text=${encodeURIComponent(message)}`;
