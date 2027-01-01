// Fails when someone adds a page or an action without the server-side check.
import { globSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";

const files = (pattern: string) => globSync(pattern, { cwd: "src/app" }).map((file) => file.replaceAll("\\", "/")).sort();
const read = (file: string) => readFileSync(`src/app/${file}`, "utf8");

test.each(files("(app)/**/page.tsx"))("%s checks login, company and role first", (file) => {
  const body = read(file).split("export default async function")[1] ?? "";
  expect(body.split("\n")[1]).toMatch(/^ {2}(const me = )?await requireMember\((EVERYONE|READERS|STAFF|JOB_WORKERS|OWNER_ONLY)(, params\.then\(.+\))?\);$/);
});

test.each(files("(app)/**/confirm/page.tsx"))("%s is for job workers only", (file) => {
  expect(read(file)).toContain("await requireMember(JOB_WORKERS)");
});

const REMIND = "(app)/alerts/remind/route.ts"; // the only address, apart from the actions, that saves something
test.each(files("(app)/**/route.ts").filter((file) => file !== REMIND))("%s checks login, company and role first, and only gives something out", (file) => {
  const [before, body] = read(file).split(/export async function GET\(.*\{$/m);
  expect(body!.split("\n")[1]).toMatch(/^ {2}const me = await requireMember\((EVERYONE|READERS|STAFF|OWNER_ONLY)\);$/);
  expect(before + body!).not.toMatch(/^export /m);
});

test("opening a reminder is for staff only, and not for other websites", () => {
  const [before, body] = read(REMIND).split(/export async function POST\(.*\{$/m);
  expect(body!.split("\n")[1]).toBe("  const me = await requireMember(STAFF);");
  expect(body).toContain('if (site && site !== "same-origin") return new Response(null, { status: 403 });');
  expect(before + body!).not.toMatch(/^export /m);
});

test.each(["(app)/alerts/page.tsx", "(app)/pending/[jobWorkerId]/page.tsx", "(app)/menu/page.tsx"])("%s is closed to job workers", (file) => {
  expect(read(file)).toContain("await requireMember(READERS)");
});

test.each(files("(app)/{challans,receipts}/**/{new,edit}/page.tsx"))("%s is for staff only", (file) => {
  expect(read(file)).toContain("await requireMember(STAFF)");
});

test.each(files("(app)/matching/**/page.tsx"))("%s is for staff only", (file) => {
  expect(read(file)).toContain("await requireMember(STAFF)");
});

test.each(files("(app)/settings/**/page.tsx"))("%s is for owners only", (file) => {
  expect(read(file)).toContain("await requireMember(OWNER_ONLY)");
});

test.each(files("(app)/masters/**/page.tsx"))("%s is closed to job workers", (file) => {
  expect(read(file)).toMatch(file.endsWith("/new/page.tsx") ? /await requireMember\(STAFF\)/ : /await requireMember\(READERS\)/);
});

test.each(files("(app)/import/**/*.{tsx,ts}").filter((file) => /\/(page\.tsx|route\.ts)$/.test(file)))("%s is for staff only", (file) => {
  expect(read(file)).toContain("await requireMember(STAFF)");
});

test.each([...files("(app)/reports/**/page.tsx"), ...files("(app)/reports/**/route.ts")])("%s is closed to job workers", (file) => {
  expect(read(file)).toContain("await requireMember(READERS)");
});

test("the research file is for owners only", () => {
  expect(read("(app)/settings/research/file/route.ts")).toContain("await requireMember(OWNER_ONLY)");
});

test.each(files("(app)/{reports,settings}/**/route.ts"))("%s refuses a download that another website started", (file) => {
  expect(read(file)).toContain("fromElsewhere(request)");
});

test.each(files("(app)/**/actions.ts"))("every action in %s is wrapped in memberAction", (file) => {
  const exported = read(file).match(/^export (?!type ).*$/gm) ?? [];
  expect(exported.length).toBeGreaterThan(0);
  for (const line of exported) expect(line).toMatch(/^export const \w+ = memberAction\((EVERYONE|STAFF|JOB_WORKERS|OWNER_ONLY), async /);
  if (file.includes("/settings/")) expect(read(file)).not.toMatch(/memberAction\((EVERYONE|STAFF)/);
  if (/\/(masters|challans|receipts|matching|import)\//.test(file)) expect(read(file)).not.toMatch(/memberAction\(EVERYONE/);
  // Confirming is the one thing that a job worker may save.
  expect(exported.filter((line) => line.includes("(JOB_WORKERS,"))).toEqual(file.includes("/challans/") ? [expect.stringContaining("const confirm = ")] : []);
});

test("only these pages, actions and addresses work without being signed in", () => {
  expect(files("**/page.tsx").filter((file) => !file.startsWith("(app)/"))).toEqual([
    "(auth)/choose-company/page.tsx", "(auth)/invite/page.tsx", "(auth)/login/page.tsx", "(auth)/setup/page.tsx",
  ]);
  expect(files("**/route.ts").filter((file) => !file.startsWith("(app)/"))).toEqual(["api/health/route.ts"]);
  const open = files("**/*.{ts,tsx}").filter((file) => /^\s*["']use server["']/m.test(read(file)) && !file.startsWith("(app)/"));
  expect(open).toEqual(["(auth)/actions.ts", "actions/language.ts"]);
  expect(read("(auth)/actions.ts").match(/^export async function \w+/gm)?.map((line) => line.split(" ").at(-1))).toEqual([
    "logIn", "logOut", "pickCompany", "startCompany", "readInvite", "pressInvite",
  ]);
});
