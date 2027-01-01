import { describe, expect, test } from "vitest";
import { chooseLanguage } from "@/i18n/languages";
import { showTime } from "@/i18n/time";
import { ACTIONS } from "@/modules/audit";
import en from "../../messages/en.json";
import ta from "../../messages/ta.json";

type Messages = { [key: string]: string | Messages };

/** Turns nested messages into "home.title" => text. */
function flatten(messages: Messages, prefix = ""): Map<string, string> {
  return new Map(
    Object.entries(messages).flatMap(([key, value]) =>
      typeof value === "string" ? [[prefix + key, value] as const] : [...flatten(value, `${prefix}${key}.`)],
    ),
  );
}

/** "{count, plural, one {# day} other {# days}}" becomes "{count} # day # days", so that only words and names are left. */
const plain = (text = "") =>
  text.replace(/\{(\w+), plural,((?: (?:=\d+|one|other) \{[^{}]*\})+)\}/g, (_, name, forms: string) => `{${name}}${forms.replace(/(?:=\d+|one|other) \{([^{}]*)\}/g, "$1")}`);

describe("messages", () => {
  const english = flatten(en);
  const tamil = flatten(ta);

  test("English and Tamil have the same keys", () => {
    expect([...tamil.keys()].sort()).toEqual([...english.keys()].sort());
  });

  test("both languages use the same {placeholders}, and none is empty", () => {
    const names = (text = "") => [...plain(text).matchAll(/\{(\w+)/g)].map((m) => m[1]).sort();
    for (const [key, text] of english) {
      expect(names(tamil.get(key)), key).toEqual(names(text));
      expect(text.trim() && tamil.get(key)?.trim(), key).toBeTruthy();
    }
  });
});

describe("chooseLanguage", () => {
  test.each([
    ["ta", "en-IN", "ta"],
    ["en", "ta-IN", "en"],
    [undefined, "ta-IN,ta;q=0.9,en;q=0.8", "ta"],
    [undefined, "en-IN,ta;q=0.5", "en"],
    [undefined, null, "en"],
    ["fr", "ta", "ta"],
  ])("saved %s, phone prefers %s: %s", (saved, header, expected) => {
    expect(chooseLanguage(saved, header)).toBe(expected);
  });
});

test("times are Indian time, with Tamil words in Tamil", () => {
  const evening = new Date("2026-12-31T16:22:00Z");
  expect(showTime("en", evening)).toMatch(/^31 Dec 2026, 9:52.pm$/);
  expect(showTime("ta", evening)).toBe("31 டிச., 2026, இரவு 9:52");
});

describe("Tamil text", () => {
  test("has no English words left in it, apart from names", () => {
    const names = /LOOPLOG|GSTIN|HSN|PCS|KG|MTR|LTR|SET|MB|JPEG|PNG|WebP|\.xlsx|\{\w+\}/g;
    const english = [...flatten(ta)].filter(([, text]) => /[A-Za-z]/.test(plain(text).replace(names, "")));
    expect(english).toEqual([]);
  });

  test("every kind of activity has a sentence", () => {
    const written = [...flatten(ta).keys()].filter((key) => key.startsWith("activity.action.")).map((key) => key.replace("activity.action.", ""));
    expect(written.sort()).toEqual([...ACTIONS].sort());
  });
});
