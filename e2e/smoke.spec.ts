import { expect, test } from "@playwright/test";
import fs from "node:fs";

const HAS_DB = Boolean(process.env.E2E_DATABASE_URL);

test("main console: demo session, missing data shown as missing, no key in the browser", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await page.goto("/");
  await page.getByRole("button", { name: "Start demo session" }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("This is not a real account");
  await expect(dialog.locator('input[type="password"]')).toHaveCount(0);
  await dialog.getByRole("button", { name: "Start demo session" }).click();

  // Automotive has full detail on file.
  await expect(page.getByTestId("coverage-note")).toContainText("All profile sections are on file");
  await expect(page.locator("#live-console [data-empty-state]")).toHaveCount(HAS_DB ? 0 : 1);

  // An industry without detail shows empty states, not generic numbers.
  await page.getByPlaceholder(/search|filter/i).first().fill("Aerospace");
  await page.getByRole("button", { name: /Aerospace/ }).first().click();
  await expect(page.getByTestId("coverage-note")).toContainText("0 of 4 detail sections");
  await expect(page.locator("#live-console [data-empty-state]")).toHaveCount(6);
  await expect(page.getByText("Mass market consumers")).toHaveCount(0);

  // AI is server-configured; with no key the button is disabled and there is nowhere to type one.
  await expect(page.getByTestId("ai-status")).toContainText("AI is not configured");
  await expect(page.getByRole("button", { name: "Generate AI Report" })).toBeDisabled();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  expect(await page.evaluate(() => window.localStorage.getItem("openrouter_api_key"))).toBeNull();
  expect(errors).toEqual([]);
});

test("OS page: sample data is labeled and exports download real files", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await page.goto("/os");
  await expect(page.getByTestId("sample-banner")).toBeVisible();
  expect(await page.locator('[data-info-state="sample"]').count()).toBeGreaterThanOrEqual(8);
  await expect(page.getByRole("button", { name: "Run agents" })).toBeDisabled();

  const [md] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export Markdown" }).click()]);
  expect(md.suggestedFilename()).toMatch(/^market360-.+\.md$/);
  expect(fs.readFileSync(await md.path(), "utf8")).toContain("## Value chain");

  const [json] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export JSON snapshot" }).click()]);
  const snapshot = JSON.parse(fs.readFileSync(await json.path(), "utf8"));
  expect(snapshot.schemaVersion).toBe(1);
  expect(snapshot.industry.industry.id).toBeTruthy();
  expect(errors).toEqual([]);
});

test("observed data: real series with source and mapping, or an honest empty state", async ({ page, request }) => {
  expect((await request.get("/api/industries/does-not-exist/observed")).status()).toBe(404);

  await page.goto("/");
  await page.getByRole("button", { name: "Start demo session" }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Start demo session" }).click();
  const panel = page.getByTestId("observed-panel");

  if (!HAS_DB) {
    await expect(panel).toContainText("Data backend not connected");
    await expect(panel.locator('[data-info-state="observed"]')).toHaveCount(0);
    return;
  }

  // Values below are the real BLS figures in pipeline/tests/fixtures/qcew_us_2025q1.csv.
  await expect(panel.locator('[data-info-state="observed"]')).toBeVisible();
  await expect(panel.getByRole("tab", { name: /NAICS 3361 Motor Vehicle Manufacturing/ })).toHaveAttribute("aria-selected", "true");
  await expect(panel).toContainText("Partial match");
  await expect(panel.getByTestId("latest-employment")).toHaveText("294,467");
  await expect(panel.getByTestId("latest-establishments")).toHaveText("930");
  await expect(panel).toContainText("Mar 2025");
  await expect(panel).toContainText("Year-over-year change not available"); // only one quarter on file
  await expect(panel.getByTestId("observed-source")).toContainText("U.S. Bureau of Labor Statistics");
  await expect(panel.getByTestId("stale-warning")).toHaveCount(0);

  // A mapped code the fixture holds nothing for shows an empty state, not zeros.
  await panel.getByRole("tab", { name: /NAICS 3362/ }).click();
  await expect(panel).toContainText("No published values for NAICS 3362");

  // A profile with no NAICS equivalent says so.
  await page.getByPlaceholder("Search industries...").fill("E-commerce");
  await page.getByRole("button", { name: /^E-commerce/ }).first().click();
  await expect(panel).toContainText("No official statistics category for this profile");
});
