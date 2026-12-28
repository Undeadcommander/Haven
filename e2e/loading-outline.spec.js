import { test, expect } from "./fixture.js";

const saved = { version: 1, scans: [], markers: [], locations: ["Kitchen", "Garage", "Office"].map((name, i) => ({ id: `r${i}`, parentId: null, name, description: "", color: "sage", image: "kitchen" })),
  items: [{ id: "i", locationId: "r0", name: "Hammer", notes: "" }] };
const box = (page, selector) => page.locator(selector).first().boundingBox();

// The app's script is held back, as on a very slow connection.
async function open(page, hash = "", theme = "daylight", inventory = saved) {
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await page.route("**/src/main.js*", async (route) => { await held; await route.continue(); });
  await page.addInitScript(([data, theme]) => { localStorage.setItem("haven-inventory", data); localStorage.setItem("haven-theme", theme); }, [JSON.stringify(inventory), theme]);
  await page.goto(`/${hash}`, { waitUntil: "commit" });
  await expect(page.locator(".start-page")).toBeVisible();
  return release;
}

for (const [width, height] of [[360, 740], [800, 800], [900, 800], [1150, 800], [1440, 900]]) {
  test(`the loading outline matches the home page at ${width}px and makes way for it`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const release = await open(page);
    await expect(page.getByRole("status")).toHaveText("Loading Haven…");
    const outline = {};
    for (const part of ["search", "tiles", "tiles i", "dock"]) outline[part] = await box(page, `.start-${part}`);
    release();
    await expect(page.getByRole("button", { name: "Open Kitchen", exact: true })).toBeVisible();
    await expect(page.locator(".start")).toHaveCount(0);
    // The header's widths are only final once its web font has loaded.
    await page.evaluate(() => document.fonts.ready);
    expect(await box(page, ".search-wrap")).toEqual(outline.search);
    for (const [part, selector] of [["tiles", ".bento-canvas"], ["tiles i", ".room-card"], ["dock", ".dock"]]) {
      const real = await box(page, selector);
      for (const side of ["x", "y"]) expect(Math.abs(outline[part][side] - real[side]), `${part} ${side}`).toBeLessThanOrEqual(3);
    }
  });
}

test("the header keeps its columns across breakpoints with a long house label", async ({ page }) => {
  const house = { id: "lake", name: "Summer house at the far end of the lake" };
  const release = await open(page, "", "daylight", {
    ...saved, houses: [house], locations: saved.locations.map(room => ({ ...room, houseId: house.id })),
  });
  const widths = [761, 845, 846, 900, 901, 960, 961, 1100, 1101, 1185, 1186, 1366, 1920];
  const outline = new Map();
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    outline.set(width, await box(page, ".start-search"));
  }
  release();
  await expect(page.locator("[data-house-name]")).toHaveText(house.name);
  await page.evaluate(() => document.fonts.ready);
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    const search = await box(page, ".ribbon .search-wrap");
    expect(search, `search at ${width}px`).toEqual(outline.get(width));
    expect(search.width).toBeGreaterThan(120);
  }

  const switcher = await box(page, "[data-house-switcher]");
  await page.getByRole("button", { name: /^All containers/ }).click();
  await expect(page.locator(".ribbon .search-wrap")).toHaveCount(0);
  expect(await box(page, "[data-house-switcher]")).toEqual(switcher);
});

test("the loading outline uses the saved theme's page colour, also in a room", async ({ page }) => {
  for (const [theme, colour] of [["daylight", "rgb(247, 248, 245)"], ["graphite", "rgb(20, 21, 23)"]]) {
    const fresh = await page.context().newPage();
    const release = await open(fresh, "#room/r1", theme);
    await expect(fresh.locator(".start")).toHaveCSS("background-color", colour);
    await expect(fresh.locator(".start-dock")).toBeVisible();
    release();
    await expect(fresh.getByRole("heading", { level: 1, name: "Garage" })).toBeVisible();
    await fresh.close();
  }
});
