import { test, expect } from "./fixture.js";
import { pageWidth } from "./helpers.js";

const images = {
  containers: ["Box", "Drawers", "Shelves", "Wardrobe", "Basket", "Cabinet", "Fridge", "Suitcase"],
  items: ["Keys", "Book", "Phone", "Laptop", "Headphones", "Camera", "Tools", "Clothing", "Shoes", "Documents", "Mug", "Cables", "Medicine", "Toys", "Food", "Stationery", "Bedding"],
};
const save = async (page) => {
  await page.getByRole("button", { name: /^Save(?: room| item| container)?$/ }).click();
  await expect(page.locator("#editor")).toBeHidden();
};

test("every container and item picture can be chosen, and a new one survives a reload", async ({ page }) => {
  await page.goto("/#room/living-room");
  await page.getByRole("button", { name: "Add a container" }).click();
  await page.getByRole("textbox", { name: "Container", exact: true }).fill("Trips");
  for (const name of images.containers) {
    await page.getByRole("radio", { name, exact: true }).check();
    await expect(page.locator("[data-image-preview] .room-art")).toBeVisible();
  }
  await save(page);
  await page.getByRole("button", { name: "Add item", exact: true }).first().click();
  await page.getByRole("textbox", { name: "Item", exact: true }).fill("Pillow");
  const drawings = new Set();
  for (const name of images.items) {
    await page.getByRole("radio", { name, exact: true }).check();
    drawings.add(await page.locator("[data-image-preview] .item-art").innerHTML());
  }
  expect(drawings.size).toBe(images.items.length);
  await save(page);
  await page.reload();
  await expect(page.locator(".item-symbol .item-art")).toBeVisible();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("haven-inventory")));
  expect(saved.locations.find((place) => place.name === "Trips").art).toBe("suitcase");
  expect(saved.items[0].art).toBe("bedding");
});

test("the page's scrollbar is Haven's own, and short pages keep its space", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 400 });
  const layout = () => page.evaluate(() => ({ width: document.body.getBoundingClientRect().width, scrolls: document.documentElement.scrollHeight > innerHeight }));
  await page.goto("/");
  await expect(page.locator("[data-tile]").first()).toBeVisible();
  expect(await layout()).toEqual({ width: 986, scrolls: true });
  await page.setViewportSize({ width: 1000, height: 1600 });
  await page.goto("/#items");
  await expect(page.locator("h1")).toBeVisible();
  expect(await layout()).toEqual({ width: 986, scrolls: false });
  expect(await pageWidth(page)).toBe(1000);
});

test("picture choices stay inside their cards on narrow phones, clear of the radio button", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => localStorage.setItem("haven-inventory", JSON.stringify({ version: 1, scans: [], markers: [],
    locations: [{ id: "room", parentId: null, name: "Living room", description: "", color: "sage", image: "living" }, { id: "box", parentId: "room", name: "Crate", description: "", color: "sand", image: "box" }],
    items: [{ id: "item", locationId: "room", name: "Lamp", notes: "" }] })));
  for (const [hash, name, count] of [["", "Living room", 6], ["#room/room", "Crate", 8], ["#room/room", "Lamp", 17]]) for (const width of [320, 360, 430]) {
    await page.setViewportSize({ width, height: 740 });
    await page.goto("/" + hash);
    await page.reload();
    await page.getByRole("button", { name: `Settings for ${name}`, exact: true }).click();
    const pictures = page.locator(".image-option:has(.flat-art)");
    expect(await pictures.count(), name).toBeGreaterThanOrEqual(count);
    const problems = await pictures.evaluateAll((options) => options.filter((option) => {
      const card = option.getBoundingClientRect(), art = option.querySelector("svg").getBoundingClientRect(), radio = option.querySelector("input").getBoundingClientRect();
      return art.left < card.left || art.right > card.right || (radio.bottom > art.top && radio.right > art.left);
    }).length);
    expect(problems, `${name} at ${width}`).toBe(0);
  }
});

test("a long name on an empty, wide tile stays clear of its buttons", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 760 });
  await page.goto("/");
  await page.evaluate(() => localStorage.setItem("haven-inventory", JSON.stringify({ version: 1, items: [], scans: [], markers: [], locations: [
    { id: "wide", parentId: null, name: "Utility and Laundry Room Downstairs", description: "Detergent, pegs, the iron and everything else that has no better place to live in this house.", color: "sage", image: "bathroom", size: { w: 4, h: 1, columns: 4, x: 0, y: 0, turn: 1 } },
    { id: "other", parentId: null, name: "Other", description: "", color: "blue", image: "office" },
  ] })));
  await page.reload();
  const tile = page.locator('[data-tile="wide"]');
  await expect(tile).toHaveClass(/is-wide/);
  await expect(tile).toHaveClass(/is-empty/);
  const overlaps = await tile.evaluate((element) => {
    const boxes = (selector) => [...element.querySelectorAll(selector)].map((match) => match.getBoundingClientRect());
    return boxes(".card-name, .count-pill, .card-note").some((text) => boxes(".card-settings, .card-grip").some((button) =>
      text.right > button.left && text.left < button.right && text.bottom > button.top && text.top < button.bottom));
  });
  expect(overlaps).toBe(false);
});
