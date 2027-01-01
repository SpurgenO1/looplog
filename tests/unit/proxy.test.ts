// The rule that tells a browser which scripts may run. Without "nonce" and "strict-dynamic" nothing of ours would run;
// with "unsafe-inline" anything would.
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { config, contentPolicy } from "@/proxy";

const rule = (policy: string, name: string) => policy.split(";").map((part) => part.trim().split(" ")).find(([first]) => first === name)?.slice(1);

describe("the security rule of a page", () => {
  const live = contentPolicy("abc", false);

  test("in use: only scripts with the number of this page", () => {
    expect(rule(live, "script-src")).toEqual(["'self'", "'nonce-abc'", "'strict-dynamic'"]);
    expect(rule(live, "default-src")).toEqual(["'self'"]);
    for (const nothing of ["object-src", "base-uri", "frame-ancestors"]) expect(rule(live, nothing), nothing).toEqual(["'none'"]);
    expect(rule(live, "form-action")).toEqual(["'self'", "https://wa.me", "https://*.whatsapp.com"]);
    expect(live).not.toMatch(/unsafe|\*(?!\.whatsapp\.com)|http:/);
  });

  test("only development, which needs it for its tools, is less strict", () => {
    expect(contentPolicy("abc", true)).toContain("'unsafe-eval'");
  });
});

test("every page gets the rule; files and downloads need none", () => {
  const { source } = config.matcher[0]!;
  const gets = (path: string) => new RegExp(`^${source}$`).test(path);
  for (const path of ["/", "/login", "/invite", "/challans/new", "/challans/0190a000-0000-7000-8000-000000000000", "/reports", "/nothing-here"]) expect(gets(path), path).toBe(true);
  for (const path of ["/_next/static/x.js", "/api/health", "/icon.svg", "/challans/0190a000-0000-7000-8000-000000000000/pdf", "/reports/file"]) expect(gets(path), path).toBe(false);
  expect(readFileSync("next.config.ts", "utf8")).not.toContain("Content-Security-Policy"); // two rules would both count
});
