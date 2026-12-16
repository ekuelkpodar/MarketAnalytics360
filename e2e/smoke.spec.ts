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
  // Without a database the observed-data, linkages, other-countries and regime panels each say so.
  await expect(page.locator("#live-console [data-empty-state]")).toHaveCount(HAS_DB ? 0 : 4);
  if (HAS_DB) {
    // Suppliers and customers come from BEA's benchmark table; the shares are calculated, so the panel is "derived".
    const linkages = page.getByTestId("linkages-panel");
    await expect(linkages.locator('[data-info-state="derived"]')).toBeVisible();
    await expect(linkages.getByTestId("linkages-match")).toContainText("3 BEA industries");
    await expect(linkages.getByTestId("linkages-totals")).toContainText("$279B");
    await expect(linkages.getByTestId("linkages-suppliers")).toContainText("Motor vehicle metal stamping");
    await expect(linkages.getByTestId("linkages-customers")).toContainText("final use");
    await expect(linkages.getByTestId("linkages-source")).toContainText("Benchmark year 2017");

    // Abroad, the profile can only be shown as the whole of manufacturing, and the panel says so.
    const abroad = page.getByTestId("international-panel");
    await expect(abroad.getByTestId("international-scope")).toContainText("wider industry than the profile");
    await expect(abroad.getByTestId("international-employment-section")).toContainText("Manufacturing");
    await abroad.getByTestId("international-country").selectOption("DEU");
    await expect(abroad.locator("tr.bg-sky-50")).toContainText("Germany");
  }

  // An industry without detail shows empty states, not generic numbers.
  await page.getByPlaceholder(/search|filter/i).first().fill("Aerospace");
  await page.getByRole("button", { name: /Aerospace/ }).first().click();
  await expect(page.getByTestId("coverage-note")).toContainText("0 of 4 detail sections");
  // With a database there are two more: the Census and BEA sections have nothing for this category either.
  // Without one, the regime panel says so too; with one, aerospace maps to the aircraft portfolio.
  await expect(page.locator("#live-console [data-empty-state]")).toHaveCount(HAS_DB ? 8 : 9);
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

  // The macro strip is real data or an honest empty state, never a sample.
  const macro = page.getByTestId("macro-strip");
  if (HAS_DB) {
    await expect(macro).toContainText("United States: GDP growth");
    await expect(macro.locator('[data-info-state="forecast"]').first()).toBeVisible();
    await expect(macro).toContainText("International Monetary Fund");
    await expect(macro.locator('[data-info-state="sample"]')).toHaveCount(0);
  } else {
    await expect(macro.locator("[data-empty-state]")).toContainText("Data backend not connected");
  }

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

  // County Business Patterns sits below, matched through the NAICS concordance. The Census values
  // are the synthetic test extract in pipeline/tests/fixtures/cbp_us_synthetic.json.
  const annual = panel.getByTestId("annual-section");
  await expect(annual.getByTestId("annual-match")).toContainText("NAICS 2017 3361 covers the same businesses as NAICS 2022 3361");
  await expect(annual.getByTestId("annual-latest-establishments")).toHaveText("408");
  await expect(annual.getByTestId("annual-latest-employment_mid_march")).toHaveText("153,000");
  await expect(annual.getByTestId("annual-latest-annual_payroll")).toHaveText("$12.24B");
  await expect(annual).toContainText("+2.0% vs. a year earlier");
  await expect(annual).toContainText("Census noise applied to this value: 2% to under 5%");
  await expect(annual.getByTestId("annual-source")).toContainText("U.S. Census Bureau");
  await expect(annual.getByTestId("annual-stale-warning")).toHaveCount(0);
  await annual.getByRole("button", { name: "Show as table" }).click();
  await expect(annual.getByRole("cell", { name: "150,000" })).toBeVisible();

  // BEA value added, also a synthetic test extract (pipeline/tests/fixtures/bea_synthetic.json).
  // BEA has no industry for NAICS 3361 alone, so the containing industry is shown and labeled.
  const va = panel.getByTestId("value-added-section");
  await expect(va.getByTestId("value-added-broader")).toContainText("Broader industry");
  await expect(va.getByTestId("value-added-broader")).toContainText("3361MV, Motor vehicles, bodies and trailers, and parts");
  await expect(va.getByTestId("value-added-match")).toHaveCount(0);
  await expect(va.getByTestId("va-latest-value_added")).toHaveText("$168B");
  await expect(va).toContainText("+5.0% vs. a year earlier");
  await expect(va.getByTestId("value-added-source")).toContainText("U.S. Bureau of Economic Analysis");
  await expect(va.getByTestId("value-added-stale-warning")).toHaveCount(0);

  // A mapped code the fixtures hold nothing for shows empty states, not zeros.
  await panel.getByRole("tab", { name: /NAICS 3362/ }).click();
  await expect(panel).toContainText("No published values for NAICS 3362");
  await expect(annual).toContainText("No published Census values for NAICS 3362");

  // Census withheld employment and payroll for this one: only the establishment count appears.
  await panel.getByRole("tab", { name: /NAICS 3363/ }).click();
  await expect(annual.getByTestId("annual-latest-establishments")).toHaveText("5,100");
  await expect(annual.getByTestId("annual-latest-employment_mid_march")).toHaveCount(0);
  await expect(annual.getByTestId("annual-latest-annual_payroll")).toHaveCount(0);

  // Shoe retailers were reorganised in NAICS 2022. Census has 2017-coded shoe store values on
  // file, and they must not be shown as if they were the 2022 category.
  await page.getByPlaceholder("Search industries...").fill("Footwear");
  await page.getByRole("button", { name: /^Footwear/ }).first().click();
  await panel.getByRole("tab", { name: /NAICS 4582/ }).click();
  await expect(annual).toContainText("Not shown for NAICS 4582");
  await expect(annual).toContainText("4482 Shoe Stores");
  await expect(annual.locator('[data-testid^="annual-latest-"]')).toHaveCount(0);

  // Oil and gas extraction is one industry in both NAICS and BEA's codes: shown without the warning.
  await page.getByPlaceholder("Search industries...").fill("Oil and Gas Exploration");
  await page.getByRole("button", { name: /^Oil and Gas Exploration/ }).first().click();
  await expect(va.getByTestId("value-added-match")).toContainText("BEA industry 211, Oil and gas extraction, covers the same industries as NAICS 2022 211");
  await expect(va.getByTestId("value-added-broader")).toHaveCount(0);
  await expect(va.getByTestId("va-latest-value_added")).toHaveText("$270B");
  await expect(va).toContainText("-10.0% vs. a year earlier");

  // Aerospace has a matching BEA industry, but the fixture holds no values for it.
  await page.getByPlaceholder("Search industries...").fill("Aerospace and Defense");
  await page.getByRole("button", { name: /^Aerospace and Defense/ }).first().click();
  await expect(va).toContainText("No BEA values on file for Aerospace product and parts manufacturing");

  // A profile with no NAICS equivalent says so.
  await page.getByPlaceholder("Search industries...").fill("E-commerce");
  await page.getByRole("button", { name: /^E-commerce/ }).first().click();
  await expect(panel).toContainText("No official statistics category for this profile");
});

test("world view: country values, drill-down, comparison and labels", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/world");
  await expect(page.getByRole("heading", { name: "World view" })).toBeVisible();

  if (!HAS_DB) {
    await expect(page.locator("[data-empty-state]")).toContainText("Data backend not connected");
    await expect(page.getByTestId("world-tiles")).toHaveCount(0);
    expect(errors).toEqual([]);
    return;
  }

  // The seeded extract holds real published values for 13 economies and four groups.
  const overview = page.getByTestId("world-overview");
  await expect(overview.locator('[data-info-state="observed"]')).toBeVisible();
  // The map is the default layout; tiles and the table list every economy.
  await expect(page.getByTestId("world-map").locator('path[data-iso3="DEU"] title')).toContainText("Germany:");
  await page.getByTestId("display-tiles").click();
  await expect(page.locator("[data-testid=world-tiles] button")).toHaveCount(13);
  await expect(page.getByTestId("world-aggregates")).toContainText("World");
  await expect(overview.getByTestId("world-source")).toContainText("World Bank");

  // Drill into a country: derived cycle position with its method, projections labeled as forecasts.
  await page.locator('[data-testid=world-tiles] button[data-iso3="DEU"]').click();
  const country = page.getByTestId("country-panel");
  await expect(country.getByRole("heading", { name: "Germany", exact: true })).toBeVisible();
  await expect(page.getByTestId("cycle-position").locator('[data-info-state="derived"]')).toBeVisible();
  await expect(page.getByTestId("cycle-position")).toContainText("ten-year average");
  await expect(country.locator('[data-info-state="forecast"]').first()).toBeVisible();
  await expect(page.getByTestId("outlook-chart")).toContainText("projections, not measurements");
  await expect(page).toHaveURL(/country=DEU/);

  // Monthly and quarterly readings, the peer scorecard, trade and industry structure.
  await expect(page.getByTestId("country-conditions")).toContainText("a year earlier");
  await expect(page.getByTestId("country-conditions").locator('[data-info-state="derived"]')).toBeVisible();
  await expect(page.getByTestId("country-trade")).toContainText("United States");
  await expect(page.getByTestId("country-trade")).toContainText("goods, 2023");
  await expect(page.getByTestId("country-industries")).toContainText("Manufacturing");
  await expect(page.getByTestId("country-industries")).toContainText("Gross value added");
  await expect(page.getByTestId("country-scorecard")).toContainText("beside its peers: High income");
  await expect(page.getByTestId("country-scorecard")).toContainText(/\d of 5/);

  // Rule-of-thumb checks, two forecasters side by side, similar past years, and a growth estimate that states its own record.
  const pressure = page.getByTestId("country-pressure");
  await expect(pressure).toContainText(/Pressure points: \d of \d lines crossed/);
  await expect(pressure).toContainText("not a rating or a prediction");
  await expect(pressure).toContainText("Not applied to high-income economies");
  await expect(pressure.locator('[data-info-state="derived"]')).toBeVisible();
  await expect(page.getByTestId("country-projections").locator('[data-info-state="forecast"]')).toBeVisible();
  await expect(page.getByTestId("country-projections")).toContainText("OECD");
  await expect(page.getByTestId("country-analogues")).toContainText("history, not a forecast");
  await expect(page.getByTestId("country-nowcast").locator('[data-info-state="estimated"]')).toBeVisible();
  await expect(page.getByTestId("nowcast-track")).toContainText(/Record over \d+ past quarters/);
  await expect(page.getByTestId("country-trade")).toContainText("the largest three");

  // Watching an indicator keeps it in a list in this browser.
  await page.getByTestId("watch-button").click();
  await expect(page.getByTestId("watchlist")).toContainText("Germany: GDP growth");
  await expect(page.getByTestId("watchlist")).toContainText("No change");

  // Two indicators against each other: a calculation, with a table behind the chart.
  const scatter = page.getByTestId("scatter-panel");
  await expect(scatter.locator('[data-info-state="derived"]')).toBeVisible();
  await expect(scatter.getByTestId("scatter-summary")).toContainText("13 economies have both values");
  await scatter.getByRole("button", { name: "Show table" }).click();
  await expect(scatter.getByTestId("scatter-table")).toContainText("Germany");

  // A calculated indicator is labeled as such.
  await page.getByTestId("indicator-select").selectOption("real_policy_rate");
  await expect(page.getByTestId("world-overview").locator('[data-info-state="derived"]')).toBeVisible();
  await page.getByTestId("indicator-select").selectOption("gdp_growth");

  // Narrowing to a group shows its middle value.
  await page.getByTestId("group-select").selectOption("income:High income");
  await expect(page.getByTestId("group-summary")).toContainText("middle value");
  await page.getByTestId("group-select").selectOption("");

  // Down to industry profiles through ISIC, and from there to the console.
  await page.getByTestId("country-structure").getByRole("button", { name: /Show \d+ industry profiles?/ }).nth(1).click();
  await expect(page.getByTestId("country-structure").getByRole("link", { name: /Automotive/ }).first()).toHaveAttribute("href", /\/\?industry=.+#live-console/);

  // Comparison: indexing is a calculation, so the label changes to derived.
  const compare = page.getByTestId("compare-panel");
  await expect(compare.getByTestId("compare-table")).toContainText("United States");
  await expect(compare.locator('[data-info-state="observed"]')).toBeVisible();
  await page.getByTestId("indexed-toggle").check();
  await expect(compare.locator('[data-info-state="derived"]')).toBeVisible();

  // An outlook indicator is labeled as a forecast everywhere it appears.
  await page.getByTestId("indicator-select").selectOption("weo_gdp_growth");
  await expect(overview.locator('[data-info-state="forecast"]')).toBeVisible();
  await expect(page.getByTestId("world-aggregates")).toContainText("projection");

  // As known on a date before anything was loaded: nothing is shown, and the page says why.
  await page.getByTestId("as-of").fill("2020-01-01");
  await expect(overview.locator("[data-empty-state]")).toContainText("had been loaded by 2020-01-01");

  await expect(page.getByTestId("commodities-panel")).toContainText("Crude oil, Brent");
  await expect(page.getByTestId("changes-panel").locator('[data-info-state="derived"]')).toBeVisible();

  const csv = await page.request.get("/api/world?indicator=gdp_growth&format=csv");
  expect(csv.headers()["content-type"]).toContain("text/csv");
  expect(await csv.text()).toContain("DEU,Germany");
  expect(errors).toEqual([]);
});

test("global dashboard: headline numbers, breadth, regions and the cycle map, all labeled", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/overview");
  await expect(page.getByRole("heading", { name: "Global dashboard" })).toBeVisible();

  if (!HAS_DB) {
    await expect(page.locator("[data-empty-state]")).toContainText("Data backend not connected");
    await expect(page.getByTestId("overview-headlines")).toHaveCount(0);
    expect(errors).toEqual([]);
    return;
  }

  // World totals are the IMF's projections; medians are calculated here and say so.
  const headlines = page.getByTestId("overview-headlines");
  await expect(headlines).toContainText("World growth");
  await expect(headlines.locator('[data-info-state="forecast"]').first()).toBeVisible();
  await expect(headlines.locator('[data-info-state="derived"]').first()).toBeVisible();
  await expect(headlines).toContainText("Middle value across central banks");
  await expect(headlines).toContainText("Market stress, United States");

  // Breadth: a share of reporting economies, with the count it is based on.
  const breadth = page.getByTestId("overview-breadth");
  await expect(breadth.locator('[data-info-state="derived"]')).toBeVisible();
  await expect(page.getByTestId("breadth-inflation_rising")).toContainText(/\d+%\s*of \d+ economies/);

  await expect(page.getByTestId("overview-regions")).toContainText("Europe & Central Asia");

  // Every economy against its own past: the four counts add up, and a table sits behind the chart.
  const cycle = page.getByTestId("cycle-map");
  await expect(cycle.locator('[data-info-state="derived"]')).toBeVisible();
  await expect(cycle.getByTestId("cycle-counts")).toContainText("of 13");
  await cycle.getByRole("button", { name: "Show table" }).click();
  await expect(cycle.getByTestId("cycle-table").locator("tbody tr")).toHaveCount(13);
  await cycle.getByTestId("cycle-region").selectOption("North America");
  await expect(cycle.getByTestId("cycle-table").locator("tbody tr")).toHaveCount(1);

  // Central banks: counts by direction, and the limits of month-end data are stated.
  const policy = page.getByTestId("policy-tracker");
  await expect(policy.getByTestId("policy-counts")).toContainText(/\d+ raising, \d+ cutting, \d+ on hold/);
  await expect(policy).toContainText("exact meeting date is not on file");
  await expect(policy.getByTestId("policy-table").locator("tbody tr")).toHaveCount(12);
  await policy.getByTestId("policy-stance").selectOption("on hold");
  await expect(policy.getByTestId("policy-table")).not.toContainText("▲ Raising");

  await expect(page.getByTestId("overview-sources")).toContainText("International Monetary Fund");

  // A headline opens its indicator in the world view.
  await headlines.getByRole("link", { name: /Typical policy rate/ }).click();
  await expect(page).toHaveURL(/\/world\?indicator=policy_rate/);
  expect(errors).toEqual([]);
});

test("connections: trade flows on a map, who relies on whom, and partner concentration", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/links");
  await expect(page.getByRole("heading", { name: "Connections" })).toBeVisible();

  if (!HAS_DB) {
    await expect(page.locator("[data-empty-state]")).toContainText("Data backend not connected");
    await expect(page.getByTestId("flow-map")).toHaveCount(0);
    expect(errors).toEqual([]);
    return;
  }

  // The world: the largest declared flows as lines, with the same flows in a table.
  await expect(page.getByTestId("links-title")).toContainText("largest goods flows");
  await expect(page.getByTestId("flow-map").locator("path[data-arc]").first()).toBeAttached();
  await expect(page.getByTestId("links-flows").locator("tbody tr").first()).toBeVisible();
  await expect(page.getByTestId("links-concentration").locator('[data-info-state="derived"]')).toBeVisible();
  await expect(page.getByTestId("concentration-table").locator("tbody tr")).toHaveCount(13);
  await expect(page.getByTestId("links-sources")).toContainText("two countries' figures for the same flow often differ");

  // One economy: its partners (observed) and who relies on it (calculated here).
  await page.getByTestId("links-country").selectOption("DEU");
  await expect(page.getByTestId("links-title")).toContainText("Germany: where its goods go, 2023");
  await expect(page.getByTestId("links-partners")).toContainText("United States");
  await expect(page.getByTestId("links-partners")).toContainText("The largest buyer takes");
  await expect(page.getByTestId("flow-map").locator('path[data-arc="DEU-USA"]')).toBeAttached();
  await expect(page.getByTestId("links-dependence").locator('[data-info-state="derived"]')).toBeVisible();
  await expect(page.getByTestId("links-sellers").locator("tbody tr").first()).toBeVisible();
  // Bank lending between countries, with its gaps stated.
  const banks = page.getByTestId("links-banks");
  await expect(banks.locator('[data-info-state="observed"]')).toBeVisible();
  await expect(banks).toContainText("a lender missing from a list may still lend");
  await expect(banks.getByTestId("banks-lenders").locator("tbody tr").first()).toBeVisible();
  await page.getByTestId("links-import").click();
  await expect(page.getByTestId("links-title")).toContainText("where its goods come from");
  await expect(page).toHaveURL(/country=DEU&flow=import/);
  expect(errors).toEqual([]);
});

test("pressure points: every economy side by side, with the figures behind each check", async ({ page, request }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/risk");
  await expect(page.getByRole("heading", { name: "Pressure points by country" })).toBeVisible();

  if (!HAS_DB) {
    await expect(page.locator("[data-empty-state]")).toContainText("Data backend not connected");
    expect(errors).toEqual([]);
    return;
  }

  await expect(page.getByTestId("risk-note")).toContainText("not a rating or a prediction");
  await expect(page.getByTestId("risk-trend")).toContainText(/\d+ economies cross more lines and \d+ cross fewer/);
  const rows = page.getByTestId("risk-table").locator("tbody tr");
  await expect(rows).toHaveCount(13);
  await expect(rows.first()).toContainText(/\d of \d/);
  // High-income economies are not judged on reserves.
  await expect(page.locator('[data-testid=risk-table] tr[data-iso3="DEU"]')).toContainText("n/a");

  await page.getByTestId("risk-income").selectOption("High income");
  await expect(rows).toHaveCount(5);
  await page.locator('[data-testid=risk-table] tr[data-iso3="DEU"] button').click();
  await expect(page.getByTestId("risk-detail")).toContainText("Germany: the figures behind each check");
  await expect(page.getByTestId("risk-detail")).toContainText("deficit larger than 5% of GDP");

  const csv = await request.get("/api/risk?format=csv");
  expect(csv.headers()["content-type"]).toContain("text/csv");
  expect((await csv.text()).split("\n")[0]).toContain("iso3,economy,region,income_group,lines_crossed");
  expect(errors).toEqual([]);
});

test("written brief: sentences built from the figures by fixed rules", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/brief");
  await expect(page.getByRole("heading", { name: "World economy brief" })).toBeVisible();
  if (!HAS_DB) {
    await expect(page.locator("[data-empty-state]")).toContainText("Data backend not connected");
    await expect(page.getByTestId("brief-method")).toHaveCount(0);
    expect(errors).toEqual([]);
    return;
  }
  await expect(page.getByTestId("brief-method")).toContainText("No language model is involved");
  await expect(page.getByTestId("brief-method").locator('[data-info-state="derived"]')).toBeVisible();
  await expect(page.getByTestId("brief-headline")).toContainText(/The IMF projects world growth of \d+\.\d% in 20\d\d/);
  await expect(page.getByTestId("brief-policy")).toContainText(/Of 12 central banks on file/);
  await expect(page.getByTestId("brief-pressure")).toContainText("These are mechanical checks, not ratings.");
  await expect(page.getByTestId("brief-sources")).toContainText("International Monetary Fund");
  const download = page.waitForEvent("download");
  await page.getByTestId("brief-download").click();
  expect((await download).suggestedFilename()).toMatch(/^world-economy-brief-.*\.md$/);
  expect(errors).toEqual([]);
});

test("scenarios: every result is labeled hypothetical and states its assumptions", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/scenarios");
  await expect(page.getByRole("heading", { name: "What-if scenarios" })).toBeVisible();
  if (!HAS_DB) {
    await expect(page.locator("[data-empty-state]")).toContainText("Data backend not connected");
    expect(errors).toEqual([]);
    return;
  }
  for (const id of ["scenario-fuel", "scenario-market", "scenario-input"]) {
    // The market card carries a second label once its second-round table has loaded.
    await expect(page.getByTestId(id).locator('[data-info-state="hypothetical"]').first()).toBeVisible();
    await expect(page.getByTestId(id)).toContainText("What this assumes");
  }
  // Fuel: a net exporter gains from dearer fuel and loses when the sign flips.
  // The table appears once its query returns; on a cold CI runner that can take longer than the default wait.
  await expect(page.getByTestId("fuel-table")).toBeVisible({ timeout: 30_000 });
  const nigeria = page.getByTestId("fuel-table").locator("tr", { hasText: "Nigeria" });
  await expect(nigeria).toContainText("+");
  await page.getByTestId("fuel-pct").fill("-20");
  await expect(nigeria).toContainText("−");
  // A market buying less: Mexico depends most on the United States among the seeded economies.
  await expect(page.getByTestId("market-table").locator("tbody tr").first()).toContainText("Mexico");
  // One step further: a cruder what-if, labeled and with its own assumptions.
  const spill = page.getByTestId("scenario-spillover");
  await expect(spill.locator('[data-info-state="hypothetical"]')).toBeVisible();
  await expect(spill).toContainText("read it as a direction, not a number");
  await expect(spill.getByTestId("spillover-table").locator("tbody tr").first()).toBeVisible();
  // Input costs through the U.S. supply chain.
  await expect(page.getByTestId("input-table").locator("tbody tr").first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("data page: dictionary without a database; freshness and coverage with one", async ({ page }) => {
  await page.goto("/data");
  await expect(page.getByTestId("data-dictionary")).toContainText("Real GDP growth");
  await expect(page.getByTestId("data-dictionary").locator('[data-info-state="derived"]').first()).toBeVisible();
  await expect(page.getByTestId("data-api")).toContainText("/api/world");
  if (!HAS_DB) {
    await expect(page.locator("[data-empty-state]")).toContainText("Data backend not connected");
    await expect(page.getByTestId("data-coverage")).toHaveCount(0);
    return;
  }
  await expect(page.getByTestId("data-freshness")).toContainText("World Development Indicators");
  await page.getByTestId("coverage-filter").fill("germ");
  await expect(page.getByTestId("data-coverage").locator("tbody tr")).toHaveCount(1);
  await expect(page.getByTestId("data-coverage").locator("tbody tr")).toContainText("Yes");
});

test("regime pages: calls show their inputs, history marks published periods, matrix grays thin evidence", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/regimes");
  await expect(page.getByTestId("regimes-view")).toBeVisible();
  await page.goto("/research");
  // The taxonomy is static reference data, so it loads with or without a database.
  await expect(page.getByTestId("taxonomy").locator("details[data-regime]")).toHaveCount(33);
  await expect(page.getByTestId("citations")).toContainText("Cole");
  if (!HAS_DB) {
    for (const path of ["/regimes/history", "/industries/regimes", "/dragon"]) {
      await page.goto(path);
      await expect(page.locator("[data-empty-state]").first()).toBeVisible();
    }
    // The disclaimer is shown whatever the data.
    await expect(page.getByTestId("dragon-disclaimer")).toContainText("not affiliated with Artemis");
    expect(errors).toEqual([]);
    return;
  }
  await page.goto("/regimes");
  await expect(page.getByTestId("call-growth_inflation")).toBeVisible();
  await expect(page.getByTestId("transition-matrix")).toBeVisible();

  await page.goto("/regimes/history");
  await expect(page.getByTestId("era-strip")).toContainText("1964-1983");
  await page.locator('[data-period="1964-1983"]').click();
  await expect(page.getByTestId("period-detail")).toContainText("U.S. equities");
  await expect(page.getByTestId("period-detail")).toContainText("synthetic");

  await page.goto("/industries/regimes");
  const matrix = page.getByTestId("regime-matrix");
  await expect(matrix.locator("[data-industry]")).toHaveCount(93);
  // Industries without an adequate return series show no numbers, only gray cells.
  await expect(matrix.locator('[data-industry="renewable-energy"]')).not.toContainText(/\d/);
  await page.getByTestId("matrix-search").fill("Automotive");
  await expect(matrix.locator("[data-industry]")).toHaveCount(1);
  await matrix.locator('[data-industry="automotive"] button').click();
  await expect(page.getByTestId("industry-regime-detail")).toContainText("Autos");
  await expect(page.getByTestId("industry-regime-detail").locator('[data-info-state="hypothetical"]')).toBeVisible();
  const csv = await page.request.get("/api/industries/regime-matrix?format=csv&metric=classification");
  expect(csv.headers()["content-type"]).toContain("text/csv");
  expect((await csv.text()).split("\n").length).toBe(95);

  await page.goto("/dragon");
  await expect(page.getByTestId("dragon-disclaimer")).toContainText("not affiliated with Artemis");
  await expect(page.getByTestId("reference-weights")).toContainText("21%");
  await expect(page.getByTestId("benchmark-table").locator("[data-portfolio]")).toHaveCount(10);
  await expect(page.getByTestId("backtest-warnings")).toContainText("synthetic model");
  // Weights that do not add up cannot be submitted.
  await page.getByTestId("weight-equity").fill("50");
  await expect(page.getByTestId("run-backtest")).toBeDisabled();
  await page.getByTestId("weight-equity").fill("24");
  await page.getByTestId("run-backtest").click();
  await expect(page.getByTestId("benchmark-table").locator('[data-portfolio="user"]')).toBeVisible();
  await page.getByTestId("run-simulation").click();
  await expect(page.getByTestId("simulation-result")).toContainText("Regime bootstrap");
  expect(errors).toEqual([]);
});

test("research APIs validate their input", async ({ request }) => {
  expect((await request.get("/api/regimes?band=9")).status()).toBe(400);
  expect((await request.get("/api/regimes/countries?country=xx")).status()).toBe(404);
  expect((await request.get("/api/industries/regime-matrix?metric=nope")).status()).toBe(400);
  expect((await request.get("/api/industries/not-an-industry/regimes")).status()).toBe(404);
  const notJson = await request.post("/api/portfolio/backtest", { data: "x", headers: { "content-type": "application/json" } });
  expect(notJson.status()).toBe(400);
  const badSum = await request.post("/api/portfolio/backtest", { data: { weights: { equity: 50, gold: 20 } } });
  expect(badSum.status()).toBe(400);
  expect((await badSum.json()).error).toContain("sum to 100");
  const unknown = await request.post("/api/portfolio/backtest", { data: { weights: { equity: 40, bitcoin: 60 } } });
  expect(unknown.status()).toBe(400);
  const tooBig = await request.post("/api/portfolio/simulate", { data: { weights: { equity: 100 }, years: 500 } });
  expect(tooBig.status()).toBe(400);
  const defs = await request.get("/api/regimes/definitions");
  expect((await defs.json()).regimes.length).toBeGreaterThanOrEqual(30);
});
