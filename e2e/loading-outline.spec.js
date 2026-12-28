import { test, expect } from "./fixture.js";

const saved = { version: 1, scans: [], markers: [], locations: ["Kitchen", "Garage", "Office"].map((name, i) => ({ id: `r${i}`, parentId: null, name, description: "", color: "sage", image: "kitchen" })),
  items: [{ id: "i", locationId: "r0", name: "Hammer", notes: "" }] };
const box = (page, selector) => page.locator(selector).first().boundingBox();

// The app's script is held back, as on a very slow connection.
async function open(page, hash = "", theme = "daylight") {
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await page.route("**/src/main.js*", async (route) => { await held; await route.continue(); });
  await page.addInitScript(([data, theme]) => { localStorage.setItem("haven-inventory", data); localStorage.setItem("haven-theme", theme); }, [JSON.stringify(saved), theme]);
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
    for (const [part, selector] of [["search", ".search-wrap"], ["tiles", ".bento-canvas"], ["tiles i", ".room-card"], ["dock", ".dock"]]) {
      const real = await box(page, selector);
      for (const side of ["x", "y"]) expect(Math.abs(outline[part][side] - real[side]), `${part} ${side}`).toBeLessThanOrEqual(3);
    }
  });
}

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
