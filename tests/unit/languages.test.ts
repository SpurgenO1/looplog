import { describe, expect, test } from "vitest";
import { chooseLanguage } from "@/i18n/languages";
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

describe("messages", () => {
  const english = flatten(en);
  const tamil = flatten(ta);

  test("English and Tamil have the same keys", () => {
    expect([...tamil.keys()].sort()).toEqual([...english.keys()].sort());
  });

  test("both languages use the same {placeholders}, and none is empty", () => {
    const names = (text = "") => [...text.matchAll(/\{(\w+)/g)].map((m) => m[1]).sort();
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
