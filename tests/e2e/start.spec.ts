import { expect, test } from "@playwright/test";

test("switches to Tamil and remembers it", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Track the goods you send for job work");

  await page.getByRole("button", { name: "தமிழ்" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "ta");
  await expect(page.getByText("யாரிடம் உள்ளது")).toBeVisible();

  await page.reload();
  await expect(page.getByRole("button", { name: "தமிழ்" })).toHaveAttribute("aria-pressed", "true");
});

for (const language of ["en", "ta"]) {
  test(`fits the screen without sideways scrolling (${language})`, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: "lang", value: language, url: baseURL! }]);
    await page.goto("/");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBe(0);
  });
}

test("health check reaches the database and hides details", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ ok: true });
  expect(response.headers()["referrer-policy"]).toBe("same-origin");
  expect(response.headers()["x-powered-by"]).toBeUndefined();
});
