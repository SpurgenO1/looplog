import type { Language } from "@/i18n/languages";
import { nameIn } from "@/i18n/name";
import type { ItemChoice } from "@/modules/receipt/choices";
import type { Item } from "./entry-form";

/** Only what the form needs, with the name in the language of the page. */
export const itemChoices = (items: ItemChoice[], language: Language): Item[] =>
  items.map((item) => ({ id: item.id, name: `${nameIn(language, item)} (${item.code})`, unitId: item.unitId, unit: item.unit, decimals: item.decimals, held: item.held }));
