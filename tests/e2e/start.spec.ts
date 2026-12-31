import { expect, test } from "@playwright/test";

test("switches to Tamil and remembers it", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL("/login");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Log in");

  await page.getByRole("button", { name: "தமிழ்" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "ta");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("உள்நுழைக");

  await page.reload();
  await expect(page.getByRole("button", { name: "தமிழ்" })).toHaveAttribute("aria-pressed", "true");
});

test("health check reaches the database and hides details", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ ok: true });
  expect(response.headers()["referrer-policy"]).toBe("same-origin");
  expect(response.headers()["x-powered-by"]).toBeUndefined();
});
