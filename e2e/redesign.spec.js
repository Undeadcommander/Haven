import { test, expect } from "./fixture.js";
import { initialState } from "../src/store.js";
import { addHouse } from "../src/houses.js";
import { backupAction } from "./helpers.js";

async function seed(page, path = "/") {
  const state = initialState();
  for (const [id, parentId, name] of [
    ["cabinet", "living-room", "Cabinet"],
    ["drawer", "cabinet", "Drawer"],
    ["tin", "drawer", "Cookie tin"],
    ["shelf", "garage", "Tool shelf"],
  ]) state.locations.push({ id, parentId, name, description: "", color: "sage" });
  state.items.push(
    { id: "hdmi", locationId: "drawer", name: "HDMI cable", notes: "2 metres" },
    { id: "usb", locationId: "shelf", name: "USB cable", notes: "" },
    { id: "hammer", locationId: "shelf", name: "Hammer", notes: "" },
    { id: "lamp", locationId: "living-room", name: "Lamp", notes: "" },
  );
  state.scans = [{ id: "scan", assetId: "asset", locationId: "living-room", name: "room.obj", format: "obj" }];
  state.markers = [{ id: "pin", scanId: "scan", kind: "item", targetId: "lamp", position: [0, 0, 0] }];
  await page.addInitScript((data) => {
    if (!localStorage.getItem("haven-inventory")) localStorage.setItem("haven-inventory", JSON.stringify(data));
  }, state);
  await page.goto(path);
}
const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("haven-inventory")));
const tile = (page, id) => page.locator(`[data-tile="${id}"]`);
const search = (page) => page.getByRole("searchbox", { name: "Search items and rooms" });

test("typing filters the room tiles in place and matches open their item", async ({ page }) => {
  await seed(page);
  await search(page).pressSequentially("cable");
  await expect(search(page)).toBeFocused();
  await expect(tile(page, "living-room")).toHaveClass(/is-matched/);
  await expect(tile(page, "garage")).toHaveClass(/is-matched/);
  await expect(tile(page, "bathroom")).toHaveClass(/is-dimmed/);
  await expect(page.locator("[data-match-status]")).toHaveText("2 matches in 2 rooms");
  await expect(tile(page, "living-room").locator(".search-result")).toContainText("HDMI cable");
  await search(page).fill("zebra");
  await expect(page.locator(".no-results")).toContainText("No matches");
  await search(page).fill("");
  await expect(page.locator(".is-dimmed, .is-matched")).toHaveCount(0);
  await expect(tile(page, "living-room").getByRole("button", { name: /Cabinet/ })).toBeVisible();
  await search(page).fill("hdmi");
  await page.locator(".search-result").click();
  await expect(page.locator("h1")).toHaveText("Drawer");
  await expect(page.locator("#item-hdmi")).toHaveClass(/highlight/);
});

test("in larger homes the matching rooms move to the top", async ({ page }) => {
  const state = initialState();
  for (let n = 0; n < 20; n++) state.locations.push({ id: `room-${n}`, parentId: null, name: `Room ${n}`, description: "", color: "blue" });
  state.items.push({ id: "passport", locationId: "room-19", name: "Passport", notes: "" });
  await page.addInitScript((data) => localStorage.setItem("haven-inventory", JSON.stringify(data)), state);
  await page.setViewportSize({ width: 1280, height: 756 });
  await page.goto("/");
  await expect(tile(page, "room-19")).not.toBeInViewport();
  await search(page).fill("passport");
  await expect(tile(page, "room-19").locator(".search-result")).toBeInViewport({ ratio: 1 });
});

test("quick filters narrow the tiles and give way to typing", async ({ page }) => {
  await seed(page);
  const mapped = page.getByRole("button", { name: "3D mapped (1)", exact: true });
  await mapped.click();
  await expect(mapped).toHaveAttribute("aria-pressed", "true");
  await expect(tile(page, "living-room")).toHaveClass(/is-matched/);
  await expect(tile(page, "garage")).toHaveClass(/is-dimmed/);
  await page.getByRole("button", { name: "Tools & gear", exact: true }).click();
  await expect(tile(page, "garage")).toContainText("Hammer");
  await expect(tile(page, "bathroom")).toHaveClass(/is-dimmed/);
  await search(page).fill("lamp");
  await expect(page.locator('[data-room-filter][aria-pressed="true"]')).toHaveCount(0);
  await expect(tile(page, "living-room")).toHaveClass(/is-matched/);
});

for (const width of [1440, 390]) test(`Spaces expands nested containers without closing at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 });
  await seed(page);
  const toggle = page.getByRole("button", { name: "Spaces", exact: true });
  const spaces = page.locator('[data-pop="spaces"]');
  await toggle.click();
  await expect(spaces.getByRole("button", { name: /^Cabinet/ })).toBeVisible();
  await expect(spaces.getByRole("button", { name: /^Cookie tin/ })).toHaveCount(0);
  await spaces.getByRole("button", { name: "Show what’s inside Cabinet" }).click();
  await expect(spaces).toBeVisible();
  await expect(spaces.getByRole("button", { name: "Show what’s inside Cabinet" })).toBeFocused();
  await spaces.getByRole("button", { name: "Show what’s inside Drawer" }).click();
  const box = await spaces.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width);
  expect(box.y).toBeGreaterThanOrEqual(0);
  await page.keyboard.press("Escape");
  await expect(spaces).toBeHidden();
  await expect(toggle).toBeFocused();
  await toggle.click();
  await spaces.getByRole("button", { name: /^Cookie tin/ }).click();
  await expect(page.locator("h1")).toHaveText("Cookie tin");
});

test("Board and Grid remember the choice, and dropping on a column moves things", async ({ page }) => {
  await seed(page, "/#room/living-room");
  await expect(page.getByRole("button", { name: "Board", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.locator("#item-lamp h3").dragTo(page.locator('.nested[data-drop-location="drawer"] .nested-head'));
  await expect(page.locator('.nested[data-drop-location="drawer"] #item-lamp')).toBeVisible();
  const after = await saved(page);
  expect(after.items.find((item) => item.id === "lamp").locationId).toBe("drawer");
  expect(after.markers).toEqual([]);
  await page.getByRole("button", { name: "Grid", exact: true }).click();
  await expect(page.locator(".item-grid .item-row")).toHaveCount(2);
  await expect(page.locator("#item-hdmi .item-path")).toContainText("Living room / Cabinet / Drawer");
  await page.reload();
  await expect(page.getByRole("button", { name: "Grid", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.locator(".room-switcher").getByRole("button", { name: "Garage", exact: true }).click();
  await expect(page.locator("h1")).toHaveText("Garage");
  await expect(page.locator(".item-grid .item-row")).toHaveCount(2);
});

test("a room's 3D badge opens the scan viewer from the home page", async ({ page }) => {
  await seed(page);
  await expect(page.locator("button.scan-badge")).toHaveCount(1);
  await page.getByRole("button", { name: "Open 3D scan of Living room, 1 pin", exact: true }).click();
  await expect(page.locator(".scan-dialog")).toBeVisible();
  await page.getByRole("button", { name: "Close scan" }).click();
  await expect(tile(page, "living-room")).toBeVisible();
});

test("more matches of every kind open in the tile, and Back returns to them", async ({ page }) => {
  const state = initialState();
  for (let n = 0; n < 45; n++) state.locations.push({ id: `w${n}`, parentId: "garage", name: `Wrench box ${n}`, description: "", color: "sage" });
  for (let n = 0; n < 6; n++) state.items.push({ id: `i${n}`, locationId: "garage", name: `Wrench ${n}`, notes: "" });
  state.items.push({ id: "cat", locationId: "garage", name: "Cat", notes: "" });
  await page.addInitScript((data) => localStorage.setItem("haven-inventory", JSON.stringify(data)), state);
  await page.goto("/");
  const results = tile(page, "garage").locator(".search-result");
  await page.getByRole("button", { name: "Tools & gear", exact: true }).click();
  await tile(page, "garage").getByRole("button", { name: "Show more (2 left)", exact: true }).click();
  await expect(results).toHaveCount(6);
  await expect(results.filter({ hasText: "Cat" })).toHaveCount(0);
  await search(page).fill("wrench");
  await tile(page, "garage").getByRole("button", { name: "Show more (47 left)", exact: true }).click();
  await expect(results).toHaveCount(51);
  await expect(results.nth(4)).toBeFocused();
  await results.filter({ hasText: "Wrench box 44" }).click();
  await expect(page.locator("h1")).toHaveText("Wrench box 44");
  await page.goBack();
  await expect(search(page)).toHaveValue("wrench");
  await expect(tile(page, "garage")).toHaveClass(/is-matched/);
  await expect(results).toHaveCount(51);
  await page.reload();
  await expect(search(page)).toHaveValue("");
});

test("lists can hand their words to the search across everything", async ({ page }) => {
  await seed(page, "/#items");
  await search(page).fill("cabinet zzz");
  await search(page).fill("tool shelf");
  await page.getByRole("button", { name: "Search everything for “tool shelf”" }).click();
  await expect(page.locator("h1")).toHaveText("My home");
  await expect(tile(page, "garage").locator(".search-result").first()).toContainText("Tool shelf");
});

test("phones can leave Grid view and reach every container", async ({ page }) => {
  const state = initialState();
  for (let n = 0; n < 45; n++) state.locations.push({ id: `c${n}`, parentId: "garage", name: `Bin ${n}`, description: "", color: "sage" });
  state.scans = [{ id: "scan", assetId: "asset", locationId: "garage", name: "garage.obj", format: "obj" }];
  await page.addInitScript((data) => {
    localStorage.setItem("haven-inventory", JSON.stringify(data));
    if (!localStorage.getItem("haven-room-view")) localStorage.setItem("haven-room-view", "grid");
  }, state);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/#room/garage");
  await expect(page.getByRole("button", { name: "Open 3D viewer", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "+5 more", exact: true }).click();
  await expect(page.locator('[data-container-room="garage"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Open Bin 44", exact: true })).toBeVisible();
  await page.goBack();
  await page.getByRole("button", { name: "More options", exact: true }).click();
  await page.getByRole("button", { name: "Board view", exact: true }).click();
  await expect(page.locator(".board > .column")).toHaveCount(45);
  await expect(page.getByRole("button", { name: "More options", exact: true })).toBeFocused();
  for (const width of [360, 650]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.locator(".board").evaluate((board) => getComputedStyle(board).gridTemplateColumns.split(" ").length)).toBe(1);
  }
});

test("moving a pinned item says its pin will be cleared", async ({ page }) => {
  await seed(page, "/#room/living-room");
  await page.getByRole("button", { name: "Settings for Lamp", exact: true }).click();
  const note = page.locator("[data-pin-note]");
  await expect(note).toBeHidden();
  await page.getByRole("combobox", { name: "Location", exact: true }).selectOption("garage");
  await expect(note).toContainText("clears its pin");
  await page.getByRole("combobox", { name: "Location", exact: true }).selectOption("living-room");
  await expect(note).toBeHidden();
});

test("Back and Forward both keep the latest search and page", async ({ page }) => {
  const state = initialState();
  for (let n = 0; n < 122; n++) state.items.push({ id: `i${n}`, locationId: "garage", name: `Wrench ${n}`, notes: "" });
  await page.addInitScript((data) => localStorage.setItem("haven-inventory", JSON.stringify(data)), state);
  await page.goto("/");
  await search(page).fill("garage");
  await page.getByRole("button", { name: /^All items/ }).click();
  await search(page).fill("wrench");
  await page.getByRole("button", { name: "Next items", exact: true }).first().click();
  const names = await page.locator(".item-row h3").allTextContents();
  await page.goBack();
  await expect(search(page)).toHaveValue("garage");
  await search(page).fill("bath");
  await page.goForward();
  await expect(search(page)).toHaveValue("wrench");
  await expect(page.locator(".item-row h3")).toHaveText(names);
  await page.goBack();
  await expect(search(page)).toHaveValue("bath");
});

test("restoring a backup forgets the old searches and tree", async ({ page }) => {
  await seed(page);
  const spaces = page.locator('[data-pop="spaces"]'), toggle = page.getByRole("button", { name: "Spaces", exact: true });
  await toggle.click();
  const branch = spaces.locator('[data-tree-toggle="garage"]');
  const before = await branch.getAttribute("aria-expanded");
  await branch.click();
  await expect(branch).not.toHaveAttribute("aria-expanded", before);
  await page.keyboard.press("Escape");
  await search(page).fill("hammer");
  const data = await saved(page);
  data.items = [];
  data.scans = [];
  data.markers = [];
  const chooser = page.waitForEvent("filechooser");
  await backupAction(page, "Restore a backup");
  await (await chooser).setFiles({ name: "backup.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(data)) });
  await page.getByRole("button", { name: "Restore", exact: true }).click();
  await expect(page.locator("#toast")).toContainText("restored");
  await toggle.click();
  await expect(branch).toHaveAttribute("aria-expanded", before);
  await page.keyboard.press("Escape");
  await page.goBack();
  await expect(search(page)).toHaveValue("");
});

test("Spaces reopens at the top, where the focus goes", async ({ page }) => {
  const state = initialState();
  for (let n = 0; n < 50; n++) state.locations.push({ id: `r${n}`, parentId: null, name: `Room ${n}`, description: "", color: "sage" });
  await page.addInitScript((data) => localStorage.setItem("haven-inventory", JSON.stringify(data)), state);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/");
  const toggle = page.getByRole("button", { name: "Spaces", exact: true }), panel = page.locator('[data-pop="spaces"]');
  await toggle.click();
  await panel.evaluate((element) => { element.scrollTop = element.scrollHeight; });
  await page.keyboard.press("Escape");
  await toggle.click();
  await expect(panel.locator(".tree-open").first()).toBeFocused();
  await expect(panel.locator(".tree-open").first()).toBeInViewport({ ratio: 1 });
});

test("the slash shortcut and Tab close Spaces instead of leaving focus behind it", async ({ page }) => {
  await seed(page);
  const spaces = page.locator('[data-pop="spaces"]');
  await page.getByRole("button", { name: "Spaces", exact: true }).click();
  await expect(spaces.locator(".tree-open").first()).toBeFocused();
  await page.keyboard.press("/");
  await expect(spaces).toBeHidden();
  await expect(search(page)).toBeFocused();
  await expect(page.locator("[data-pop-toggle=spaces]")).toHaveAttribute("aria-expanded", "false");
  await page.getByRole("button", { name: "Spaces", exact: true }).click();
  await page.locator("[data-pop-toggle=spaces]").focus();
  await expect(spaces).toBeVisible();
  await page.keyboard.press("Shift+Tab");
  await expect(spaces).toBeHidden();
});

test("overview tiles and boards keep descriptions, artwork, and item names", async ({ page }) => {
  const state = initialState();
  state.locations.push({ id: "box", parentId: "garage", name: "Box", description: "Camping things", color: "blue", image: "shelf" });
  for (let n = 0; n < 40; n++) state.items.push({ id: `i${n}`, locationId: "box", name: `Thing ${n}`, notes: "" });
  state.scans = [{ id: "scan", assetId: "asset", locationId: "garage", name: "garage.obj", format: "obj" }];
  await page.addInitScript((data) => localStorage.setItem("haven-inventory", JSON.stringify(data)), state);
  await page.goto("/");
  await expect(tile(page, "garage")).toContainText("A little room for big projects");
  await expect(tile(page, "garage")).toContainText("Thing 2");
  await expect(tile(page, "garage").getByRole("button", { name: /^\+\d+ items$/ })).toBeVisible();
  await page.goto("/#containers");
  await expect(page.locator(".container-card")).toContainText("Camping things");
  await expect(page.locator(".container-card")).toContainText("Thing 0, Thing 1, Thing 2 +37 more");
  await page.goto("/#room/garage");
  await expect(page.locator(".column .column-art svg")).toBeVisible();
  await expect(page.locator(".column")).toContainText("Camping things");
  await page.getByRole("button", { name: "Open 3D viewer, 0 pins", exact: true }).click();
  await expect(page.locator(".scan-dialog")).toBeVisible();
});

test("the app opens and keeps history on plain HTTP, which has no crypto.randomUUID", async ({ page }) => {
  await page.addInitScript(() => { Object.defineProperty(Crypto.prototype, "randomUUID", { value: undefined }); });
  await seed(page);
  await search(page).fill("hdmi");
  await page.locator(".search-result").click();
  await expect(page.locator("h1")).toHaveText("Drawer");
  await page.goBack();
  await expect(search(page)).toHaveValue("hdmi");
});

test("Back after deleting a house does not bring its search to the next one", async ({ page }) => {
  const state = addHouse(initialState(), "Second", "second");
  state.locations.push({ id: "den", houseId: "second", parentId: null, name: "Den", description: "", color: "sage" });
  await page.addInitScript((data) => localStorage.setItem("haven-inventory", JSON.stringify(data)), state);
  await page.goto("/");
  await page.locator("[data-house-toggle]").click();
  await page.locator("[data-house-list]").getByRole("button", { name: "Second", exact: true }).click();
  await search(page).fill("den");
  await page.getByRole("button", { name: "Open Den", exact: true }).click();
  await expect(page.locator("h1")).toHaveText("Den");
  await page.goBack();
  await expect(search(page)).toHaveValue("den");
  await page.locator("[data-house-toggle]").click();
  await page.getByRole("button", { name: "Delete house", exact: true }).click();
  await page.getByRole("radio", { name: /Delete everything/ }).check();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.locator("#editor").getByRole("button", { name: "Delete everything", exact: true }).click();
  await expect(page.locator("[data-house-name]")).toHaveText("My home");
  await page.goBack();
  await expect(page.locator("[data-house-name]")).toHaveText("My home");
  await expect(search(page)).toHaveValue("");
});

const longName = "LongName".repeat(9);
async function seedLong(page, path) {
  const state = addHouse(initialState(), "Second", "second");
  state.locations.push({ id: "den", houseId: "second", parentId: null, name: "Den", description: "", color: "sage" });
  state.locations.find((location) => location.id === "living-room").name = longName;
  let parentId = "living-room";
  for (let n = 0; n < 6; n++) {
    state.locations.push({ id: `deep${n}`, parentId, name: `${longName}${n}`, description: "", color: "sage" });
    parentId = `deep${n}`;
  }
  for (let n = 0; n < 12; n++) state.items.push({ id: `i${n}`, locationId: "garage", name: `Thing ${n}`, notes: "" });
  await page.addInitScript((data) => localStorage.setItem("haven-inventory", JSON.stringify(data)), state);
  await page.goto(path);
}

test("menus stay usable in short windows", async ({ page }) => {
  await page.setViewportSize({ width: 650, height: 320 });
  await seedLong(page, "/#room/deep0");
  await page.getByRole("button", { name: "More options", exact: true }).click();
  const menu = page.locator('[data-pop="room-tools"]');
  expect(await menu.evaluate((element) => element.getBoundingClientRect().bottom <= innerHeight)).toBe(true);
  await menu.getByRole("button", { name: "Delete location", exact: true }).scrollIntoViewIfNeeded();
  await expect(menu.getByRole("button", { name: "Delete location", exact: true })).toBeInViewport({ ratio: 1 });
  await page.goto("/#");
  await page.locator("[data-house-toggle]").click();
  const second = page.locator("[data-house-list]").getByRole("button", { name: "Second", exact: true });
  await expect(second).toBeInViewport({ ratio: 1 });
  expect((await page.locator("[data-house-list]").boundingBox()).height).toBeGreaterThan(80);
});

test("very long names never hide the board, the controls, or the other rooms", async ({ page }) => {
  await seedLong(page, "/#room/deep5");
  for (const [width, height] of [[1440, 900], [1241, 700], [1041, 500], [1024, 650], [768, 700], [360, 630]]) {
    await page.setViewportSize({ width, height });
    await page.reload();
    await expect(page.locator("h1")).toBeVisible();
    const sizes = await page.evaluate(() => {
      const box = (selector) => document.querySelector(selector).getBoundingClientRect();
      const chip = box('.room-switcher [aria-current="true"]'), row = box(".room-switcher"), title = box(".studio-title"), actions = box(".studio-actions");
      return { banner: box(".studio-banner").height, chipFits: chip.left >= row.left - 1 && chip.right <= row.right + 1,
        overlap: title.right > actions.left + 1 && title.bottom > actions.top + 1 && title.top < actions.bottom - 1,
        overflow: document.documentElement.scrollWidth - box("html").width };
    });
    expect(sizes.banner, `${width}`).toBeLessThan(220);
    expect(sizes, `${width}`).toMatchObject({ chipFits: true, overlap: false, overflow: 0 });
  }
});

test("keyboard focus never lands under the dock", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await seedLong(page, "/#items");
  await search(page).focus();
  for (let n = 0; n < 20; n++) {
    await page.keyboard.press("Tab");
    const covered = await page.evaluate(() => {
      const target = document.activeElement;
      return Boolean(target.closest("main")) && target.getBoundingClientRect().bottom > document.querySelector(".dock").getBoundingClientRect().top;
    });
    expect(covered).toBe(false);
  }
});

test("phone controls are large enough to tap", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await seed(page);
  const height = async (selector) => (await page.locator(selector).first().boundingBox()).height;
  for (const selector of [".brand", "button.scan-badge"]) expect(await height(selector)).toBeGreaterThanOrEqual(36);
  await page.getByRole("button", { name: "Spaces", exact: true }).click();
  // A fractional translation during the opening animation can round a 40px box down.
  await expect(page.locator('[data-pop="spaces"]')).toHaveCSS("translate", "none");
  for (const selector of ['[data-pop="spaces"] [data-tree-toggle]', '[data-pop="spaces"] .tree-open']) expect(await height(selector)).toBeGreaterThanOrEqual(40);
  await page.goto("/#room/living-room");
  expect(await height(".column-open")).toBeGreaterThanOrEqual(36);
  await page.goto("/#items");
  // The tap area reaches past the text without moving the focus ring.
  const path = page.locator(".item-path").first(), { x, y, height: tall } = await path.boundingBox();
  expect(tall).toBeLessThan(20);
  await page.mouse.click(x + 10, y + tall + 8);
  await expect(page.locator("h1")).toHaveText("Drawer");
});

test("the room switcher shows the open room even when it is the last one", async ({ page }) => {
  const state = initialState();
  for (let n = 0; n < 9; n++) state.locations.push({ id: `room-${n}`, parentId: null, name: `Another long room ${n}`, description: "", color: "sage" });
  await page.addInitScript((data) => localStorage.setItem("haven-inventory", JSON.stringify(data)), state);
  for (const width of [1440, 1024, 360]) {
    await page.setViewportSize({ width, height: 800 });
    for (const [id, name] of [["room-8", "Another long room 8"], ["room-3", "Another long room 3"], ["living-room", "Living room"]]) {
      await page.goto(`/#room/${id}`);
      await page.reload();
      const chip = page.locator(".room-switcher").getByRole("button", { name, exact: true });
      await expect(chip).toHaveAttribute("aria-current", "true");
      await expect(chip).toBeInViewport({ ratio: 1 });
    }
  }
});

test("the room switcher still shows the open room after the phone turns", async ({ page }) => {
  const state = initialState();
  for (let n = 0; n < 10; n++) state.locations.push({ id: `room-${n}`, parentId: null, name: `Another long room ${n}`, description: "", color: "sage" });
  await page.addInitScript((data) => localStorage.setItem("haven-inventory", JSON.stringify(data)), state);
  await page.setViewportSize({ width: 740, height: 360 });
  await page.goto("/#room/room-9");
  const chip = page.locator(".room-switcher").getByRole("button", { name: "Another long room 9", exact: true });
  for (const [width, height] of [[360, 740], [740, 360], [1300, 800]]) {
    await page.setViewportSize({ width, height });
    await expect(chip).toBeInViewport({ ratio: 1 });
  }
});

test("keyboard focus stays clear of the room banner at every width", async ({ page }) => {
  await seed(page, "/#room/living-room");
  for (const width of [768, 1024, 1440, 360]) {
    await page.setViewportSize({ width, height: 500 });
    await page.evaluate(() => scrollTo(0, 0));
    await page.locator(".studio-banner button:visible").last().focus();
    for (const key of [...Array(16).fill("Tab"), ...Array(12).fill("Shift+Tab")]) {
      await page.keyboard.press(key);
      const covered = await page.evaluate(() => {
        const target = document.activeElement;
        return Boolean(target.closest(".studio-body")) && target.getBoundingClientRect().top < document.querySelector(".studio-banner").getBoundingClientRect().bottom;
      });
      expect(covered, `${width} ${key}`).toBe(false);
    }
  }
});

test("an open menu still fits after the phone turns", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await seed(page, "/#room/cabinet");
  await page.getByRole("button", { name: "More options", exact: true }).click();
  await page.setViewportSize({ width: 650, height: 320 });
  await expect.poll(() => page.locator('[data-pop="room-tools"]').evaluate((element) => element.getBoundingClientRect().bottom <= innerHeight)).toBe(true);
});

for (const width of [900, 1440, 2560]) test(`the header stays in place between home, a room and the lists at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await page.goto("/");
  const places = () => page.evaluate(() => [".brand", ".house-switcher__trigger", ".tool-button", ".theme-toggle", ".account-button", "main"].map((part) => {
    const { x, y } = document.querySelector(part).getBoundingClientRect();
    return `${part} ${x} ${y}`;
  }));
  const home = await places();
  await page.getByRole("button", { name: "Open Living room", exact: true }).click();
  await expect(page.locator(".studio")).toBeVisible();
  expect(await places()).toEqual(home);
  for (const list of ["containers", "items"]) {
    await page.goto(`/#${list}`);
    await expect(page.locator(".studio")).toHaveCount(0);
    expect(await places()).toEqual(home);
  }
});

test("rooms without a match stay readable, and unchanged results are left alone while typing", async ({ page }) => {
  await seed(page);
  await search(page).fill("cabl");
  const result = page.locator("[data-tile-matches] .search-result").first();
  await expect(result).toBeVisible();
  await expect(tile(page, "bathroom")).toHaveClass(/is-dimmed/);
  await expect(tile(page, "bathroom")).toHaveCSS("opacity", "1");
  const kept = await result.elementHandle();
  await search(page).fill("cable");
  await expect(page.locator("[data-match-status]")).toContainText("2 matches");
  expect(await kept.evaluate((node) => node.isConnected)).toBe(true);
});

test("the results in a room close once the keyboard moves on", async ({ page }) => {
  await seed(page, "/#room/living-room");
  await search(page).fill("hdmi");
  await expect(page.locator("#search-results")).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.locator(".search-result").first()).toBeFocused();
  await expect(page.locator("#search-results")).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.locator("#search-results")).toBeHidden();
});

test("after turning the page, Tab goes to the first item", async ({ page }) => {
  const state = initialState();
  for (let n = 0; n < 130; n++) state.items.push({ id: `i${n}`, locationId: "garage", name: `Wrench ${n}`, notes: "" });
  await page.addInitScript((data) => localStorage.setItem("haven-inventory", JSON.stringify(data)), state);
  await page.goto("/#items");
  await page.getByRole("button", { name: "Next items", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".item-row")).toHaveCount(30);
  await page.keyboard.press("Tab");
  await expect(page.locator(".item-row").first().locator(":focus")).toHaveCount(1);
  await expect(page.locator(".item-row").first()).toBeInViewport();
});

test("restoring a backup over unreadable data also clears the error", async ({ page }) => {
  await page.addInitScript(() => { if (!localStorage.getItem("haven-inventory")) localStorage.setItem("haven-inventory", "{broken"); });
  await page.goto("/");
  const warning = page.locator(".storage-warning"), status = page.locator("[data-account-status]");
  await expect(warning).toBeVisible();
  const chooser = page.waitForEvent("filechooser");
  await warning.getByRole("button", { name: "Restore backup" }).click();
  await (await chooser).setFiles({ name: "backup.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(initialState())) });
  await page.locator('#editor [type="submit"]').click();
  await expect(page.locator("#toast")).toContainText("have been restored");
  await expect(warning).toHaveCount(0);
  await expect(status).toBeHidden();
});

test("a 3D viewer that was slow to load does not replace a form opened meanwhile", async ({ page }) => {
  let load;
  const gate = new Promise((resolve) => { load = resolve; });
  await page.route(/scan-viewer/, async (route) => { await gate; await route.continue(); });
  await seed(page, "/#room/garage");
  const asked = page.waitForRequest(/scan-viewer/);
  await page.locator("[data-room-scan]").filter({ visible: true }).first().click();
  await asked;
  await page.locator("[data-add-item]").filter({ visible: true }).first().click();
  const name = page.locator('#editor [name="inventoryLabel"]');
  await name.fill("Half typed");
  const done = page.waitForResponse(/scan-viewer/);
  load();
  await done;
  await page.waitForTimeout(400);
  await expect(page.locator(".scan-dialog")).toHaveCount(0);
  await expect(name).toHaveValue("Half typed");
});

for (const [kind, id, field] of [["item", "lamp", "locationId"], ["container", "cabinet", "parentId"]])
  test(`renaming while a move of the same ${kind} is saved keeps the move`, async ({ page }) => {
    await seed(page, "/#room/living-room");
    await page.locator(`[data-drag-id="${id}"]`).first().waitFor();
    await page.evaluate(() => {
      const request = navigator.locks.request.bind(navigator.locks), gate = new Promise((resolve) => { window.letSavesGo = resolve; });
      window.saves = 0;
      navigator.locks.request = (...args) => { window.saves++; return gate.then(() => request(...args)); };
    });
    await page.evaluate(([kind, id]) => {
      const from = document.querySelector(`[data-drag-kind="${kind}"][data-drag-id="${id}"]`), dataTransfer = new DataTransfer();
      from.dispatchEvent(new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer }));
      const to = [...document.querySelectorAll('[data-drop-location="garage"]')].at(-1);
      for (const type of ["dragenter", "dragover", "drop"]) to.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }));
    }, [kind, id]);
    await expect.poll(() => page.evaluate(() => window.saves)).toBeGreaterThan(0);
    await page.locator(kind === "item" ? `[data-edit-item="${id}"]` : `[data-location-settings="${id}"]`).first().click();
    await page.locator('#editor [name="inventoryLabel"]').fill("Renamed");
    await page.evaluate(() => window.letSavesGo());
    const place = async () => { const state = await saved(page), entry = [...state.items || [], ...state.locations || []].find((entry) => entry.id === id); return [entry.name, entry[field]]; };
    await expect.poll(async () => (await place())[1]).toBe("garage");
    await page.locator('#editor [type="submit"]').click();
    await expect.poll(place).toEqual(["Renamed", "garage"]);
  });

for (const [width, height] of [[1280, 720], [360, 740]])
  test(`after turning the page in a room, its first item is below the banner at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const state = initialState();
    for (let n = 0; n < 250; n++) state.items.push({ id: `i${n}`, locationId: "garage", name: `Wrench ${n}`, notes: "" });
    await page.addInitScript((data) => localStorage.setItem("haven-inventory", JSON.stringify(data)), state);
    await page.goto("/#room/garage");
    await page.getByRole("button", { name: "Next items", exact: true }).click();
    await expect(page.locator(".item-row").first()).toContainText("Wrench 100");
    const gap = () => page.evaluate(() => document.querySelector(".item-row").getBoundingClientRect().top - document.querySelector(".studio-banner").getBoundingClientRect().bottom);
    await expect.poll(gap).toBeGreaterThanOrEqual(0);
    expect(await gap()).toBeLessThan(120);
  });

test("a backup that was slow to read does not replace a form opened meanwhile", async ({ page }) => {
  await seed(page);
  await page.evaluate(() => {
    const read = File.prototype.text, gate = new Promise((resolve) => { window.letItRead = resolve; });
    File.prototype.text = async function () { window.reading = true; await gate; return read.call(this); };
  });
  const chooser = page.waitForEvent("filechooser");
  await backupAction(page, "Restore a backup");
  await (await chooser).setFiles({ name: "backup.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(initialState())) });
  await expect.poll(() => page.evaluate(() => window.reading)).toBe(true);
  await page.locator(".page-add").click();
  const name = page.locator('#editor [name="inventoryLabel"]');
  await name.fill("Half typed");
  await page.evaluate(() => window.letItRead());
  await expect(page.locator("#editor [data-settings-error]")).toContainText("choose the backup again");
  await expect(name).toHaveValue("Half typed");
});

test("Cancel keeps the search after a layout was saved behind the form", async ({ page }) => {
  await seed(page);
  await page.getByRole("button", { name: "Resize Garage" }).focus();
  await page.evaluate(() => {
    const request = navigator.locks.request.bind(navigator.locks), gate = new Promise((resolve) => { window.letSavesGo = resolve; });
    window.saves = 0;
    navigator.locks.request = (...args) => { window.saves++; return gate.then(() => request(...args)); };
  });
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => page.evaluate(() => window.saves)).toBeGreaterThan(0);
  await search(page).fill("cable");
  await page.locator(".page-add").click();
  await page.evaluate(() => window.letSavesGo());
  await expect.poll(async () => Boolean((await saved(page)).locations.find(({ id }) => id === "garage").size)).toBe(true);
  await page.waitForTimeout(200);
  await page.locator("#editor").getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(search(page)).toHaveValue("cable");
  await expect(tile(page, "bathroom")).toHaveClass(/is-dimmed/);
});

const holdSaves = (page) => page.evaluate(() => {
  const request = navigator.locks.request.bind(navigator.locks), gate = new Promise((resolve) => { window.letSavesGo = resolve; });
  window.saves = 0;
  navigator.locks.request = (...args) => { window.saves++; return gate.then(() => request(...args)); };
});
const heldSaves = (page) => page.evaluate(() => window.saves);
async function resizeGarage(page) {
  await page.getByRole("button", { name: "Resize Garage" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => heldSaves(page)).toBeGreaterThan(0);
}

test("a form sent while a layout is being saved is saved after it", async ({ page }) => {
  await seed(page);
  await holdSaves(page);
  await resizeGarage(page);
  await page.locator(".page-add").click();
  await page.locator('#editor [name="inventoryLabel"]').fill("Attic");
  await page.locator('#editor [type="submit"]').click();
  await page.evaluate(() => window.letSavesGo());
  await expect(page.locator("#editor")).toBeHidden();
  const { locations } = await saved(page);
  expect(locations.some(({ name }) => name === "Attic")).toBe(true);
  expect(locations.find(({ id }) => id === "garage").size).toBeTruthy();
});

test("something dropped while a layout is being saved is moved after it", async ({ page }) => {
  await seed(page);
  await holdSaves(page);
  await resizeGarage(page);
  await page.evaluate(() => {
    const dataTransfer = new DataTransfer(), options = { bubbles: true, cancelable: true, dataTransfer };
    document.querySelector('[data-drag-kind="container"][data-drag-id="cabinet"]').dispatchEvent(new DragEvent("dragstart", options));
    for (const type of ["dragenter", "dragover", "drop"]) document.querySelector('[data-drop-location="bathroom"]').dispatchEvent(new DragEvent(type, options));
  });
  await page.evaluate(() => window.letSavesGo());
  await expect.poll(async () => { const { locations } = await saved(page), find = (id) => locations.find((entry) => entry.id === id); return [find("cabinet").parentId, Boolean(find("garage").size)]; }).toEqual(["bathroom", true]);
});

test("Reset layout does not reach an inventory that arrived while it waited", async ({ page, context }) => {
  await seed(page);
  await holdSaves(page);
  await resizeGarage(page);
  await page.evaluate(() => { document.querySelector("[data-reset-sizes]").hidden = false; });
  await page.locator("[data-reset-sizes]").click();
  const other = await context.newPage();
  await other.goto("/");
  await other.evaluate(() => {
    const next = JSON.parse(localStorage.getItem("haven-inventory"));
    for (const room of next.locations) if (room.parentId === null) room.size = { w: 1, h: 2, columns: 4 };
    localStorage.setItem("haven-inventory", JSON.stringify(next));
  });
  await page.waitForTimeout(300);
  await page.evaluate(() => window.letSavesGo());
  await page.waitForTimeout(600);
  expect((await saved(page)).locations.filter(({ parentId }) => parentId === null).every(({ size }) => size?.h === 2)).toBe(true);
});

test("the app opens where the browser blocks storage altogether", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, "localStorage", { get() { throw new DOMException("denied", "SecurityError"); } }));
  await page.goto("/");
  await expect(page.locator("[data-tile]").first()).toBeVisible();
  await expect(page.locator(".storage-warning")).toBeVisible();
  await page.locator(".page-add").click();
  await page.locator('#editor [name="inventoryLabel"]').fill("Attic");
  await page.locator('#editor [type="submit"]').click();
  await expect(page.locator("#editor [data-settings-error]")).toBeVisible();
});

test("rooms can be added on plain HTTP, which has no crypto.randomUUID", async ({ page }) => {
  await page.addInitScript(() => { Object.defineProperty(Crypto.prototype, "randomUUID", { value: undefined }); });
  await seed(page);
  await page.locator(".page-add").click();
  await page.locator('#editor [name="inventoryLabel"]').fill("Attic");
  await page.locator('#editor [type="submit"]').click();
  await expect.poll(async () => (await saved(page)).locations.find(({ name }) => name === "Attic")?.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test("Reset layout still happens when a form is sent while it waits", async ({ page }) => {
  await seed(page);
  await holdSaves(page);
  await resizeGarage(page);
  await page.evaluate(() => { document.querySelector("[data-reset-sizes]").hidden = false; });
  await page.locator("[data-reset-sizes]").click();
  await page.locator(".page-add").click();
  await page.locator('#editor [name="inventoryLabel"]').fill("Attic");
  await page.locator('#editor [type="submit"]').click();
  await page.evaluate(() => window.letSavesGo());
  await expect(page.locator("#editor")).toBeHidden();
  await expect.poll(async () => { const { locations } = await saved(page); return [locations.some(({ name }) => name === "Attic"), locations.some(({ size }) => size)]; }).toEqual([true, false]);
});

test("a save that never ends does not hold up an inventory that arrives later", async ({ page, context }) => {
  await seed(page);
  await page.evaluate(() => {
    const request = navigator.locks.request.bind(navigator.locks);
    window.saves = 0;
    navigator.locks.request = (...args) => window.saves++ ? request(...args) : new Promise(() => {});
  });
  await resizeGarage(page);
  const other = await context.newPage();
  await other.goto("/");
  await other.evaluate(() => {
    const next = JSON.parse(localStorage.getItem("haven-inventory"));
    next.locations.find(({ id }) => id === "garage").name = "Workshop";
    localStorage.setItem("haven-inventory", JSON.stringify(next));
  });
  await expect(tile(page, "garage")).toContainText("Workshop");
  await page.locator(".page-add").click();
  await page.locator('#editor [name="inventoryLabel"]').fill("Attic");
  await page.locator('#editor [type="submit"]').click();
  await expect.poll(async () => (await saved(page)).locations.map(({ name }) => name)).toEqual(expect.arrayContaining(["Workshop", "Attic"]));
  // The board can be changed again, too.
  await page.getByRole("button", { name: "Resize Workshop" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => Boolean((await saved(page)).locations.find(({ id }) => id === "garage").size)).toBe(true);
});

for (const what of ["resize", "move"])
  test(`a ${what} that finishes late says nothing in an inventory that arrived since`, async ({ page, context }) => {
    await seed(page);
    // The change is stored at once, but the save only ends when it is let go.
    await page.evaluate(() => {
      const request = navigator.locks.request.bind(navigator.locks), gate = new Promise((resolve) => { window.letSavesEnd = resolve; });
      navigator.locks.request = async (...args) => { const result = await request(...args); await gate; return result; };
    });
    if (what === "resize") {
      await page.getByRole("button", { name: "Resize Garage" }).focus();
      await page.keyboard.press("ArrowRight");
      await expect.poll(async () => Boolean((await saved(page)).locations.find(({ id }) => id === "garage").size)).toBe(true);
    } else {
      await page.evaluate(() => {
        const dataTransfer = new DataTransfer(), options = { bubbles: true, cancelable: true, dataTransfer };
        document.querySelector('[data-drag-id="cabinet"]').dispatchEvent(new DragEvent("dragstart", options));
        for (const type of ["dragenter", "dragover", "drop"]) document.querySelector('[data-drop-location="bathroom"]').dispatchEvent(new DragEvent(type, options));
      });
      await expect.poll(async () => (await saved(page)).locations.find(({ id }) => id === "cabinet").parentId).toBe("bathroom");
    }
    const other = await context.newPage();
    await other.goto("/");
    await other.evaluate((next) => localStorage.setItem("haven-inventory", JSON.stringify(next)), { version: 1, items: [], locations: [{ id: "attic", parentId: null, name: "Attic", description: "", color: "sage" }] });
    await expect(tile(page, "attic")).toBeVisible();
    await page.getByRole("button", { name: "Backup and storage", exact: true }).click();
    const said = () => page.evaluate(() => document.querySelector("[data-board-status]").textContent + document.querySelector("#toast").textContent);
    await page.evaluate(() => window.letSavesEnd());
    await page.waitForTimeout(500);
    expect(await said()).toBe("");
    await expect(page.getByRole("button", { name: "Export a backup" })).toBeVisible();
  });

// Two houses. The page starts in My home, with Second one step ahead in its history.
async function twoHouses(page) {
  const state = addHouse(initialState(), "Second", "second");
  state.locations.push({ id: "den", houseId: "second", parentId: null, name: "Den", description: "", color: "sage" },
    { id: "loft", houseId: "second", parentId: null, name: "Loft", description: "", color: "sage" });
  state.locations.push({ id: "cabinet", parentId: "living-room", name: "Cabinet", description: "", color: "sage" });
  await page.addInitScript((data) => {
    if (!localStorage.getItem("haven-inventory")) localStorage.setItem("haven-inventory", JSON.stringify(data));
  }, state);
  await page.goto("/");
  await page.locator("[data-house-toggle]").click();
  await page.locator("[data-house-list]").getByRole("button", { name: "Second", exact: true }).click();
  await expect(tile(page, "den")).toBeVisible();
  await page.goBack();
  await expect(tile(page, "garage")).toBeVisible();
}
// Holds back the end of the next save, or makes it fail once it is let go.
const holdSave = (page, fails) => page.evaluate((fails) => {
  const request = navigator.locks.request.bind(navigator.locks), gate = new Promise((resolve) => { window.letSaveEnd = resolve; });
  navigator.locks.request = async (...args) => {
    navigator.locks.request = request;
    const result = fails ? null : await request(...args);
    await gate;
    if (fails) throw Error("Browser storage is busy.");
    return result;
  };
}, fails);
const size = async (page, id) => (await saved(page)).locations.find((location) => location.id === id).size;

test("a message about one house does not follow to the next one", async ({ page }) => {
  await twoHouses(page);
  await page.evaluate(() => {
    const dataTransfer = new DataTransfer(), options = { bubbles: true, cancelable: true, dataTransfer };
    document.querySelector('[data-drag-id="cabinet"]').dispatchEvent(new DragEvent("dragstart", options));
    for (const type of ["dragenter", "dragover", "drop"]) document.querySelector('[data-drop-location="bathroom"]').dispatchEvent(new DragEvent(type, options));
  });
  await expect(page.locator("#toast.visible")).toContainText("Moved Cabinet");
  await page.goForward();
  await expect(tile(page, "den")).toBeVisible();
  await expect(page.locator("#toast.visible")).toHaveCount(0);
});

test("a save that ends late does not hold up another house, or disturb its own later", async ({ page }) => {
  await twoHouses(page);
  await holdSave(page, false);
  await page.getByRole("button", { name: "Resize Garage" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => Boolean(await size(page, "garage"))).toBe(true);
  await page.goForward();
  await page.getByRole("button", { name: "Resize Den" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => Boolean(await size(page, "den"))).toBe(true);
  await page.locator(".page-add").click();
  await page.locator('#editor [name="inventoryLabel"]').fill("Attic");
  await page.locator('#editor [type="submit"]').click();
  await expect(page.locator("#editor")).toBeHidden();
  expect((await saved(page)).locations.some(({ name }) => name === "Attic")).toBe(true);
  expect(await size(page, "garage")).toBeTruthy();
  await page.goBack();
  await page.getByRole("button", { name: "Backup and storage", exact: true }).click();
  await page.evaluate(() => window.letSaveEnd());
  await page.waitForTimeout(400);
  await expect(page.getByRole("button", { name: "Export a backup" })).toBeVisible();
});

test("a save that fails late says nothing in another house", async ({ page }) => {
  await twoHouses(page);
  await holdSave(page, true);
  await page.getByRole("button", { name: "Resize Garage" }).focus();
  await page.keyboard.press("ArrowRight");
  await page.goForward();
  await expect(tile(page, "den")).toBeVisible();
  await page.locator(".page-add").click();
  await page.evaluate(() => window.letSaveEnd());
  await page.waitForTimeout(400);
  await expect(page.locator("#editor")).toBeVisible();
  await expect(page.locator("#editor")).not.toContainText("busy");
  await expect(page.locator("#toast")).not.toContainText("busy");
});

test("a save that fails late still says so in its own house", async ({ page }) => {
  await twoHouses(page);
  await holdSave(page, true);
  await page.getByRole("button", { name: "Resize Garage" }).focus();
  await page.keyboard.press("ArrowRight");
  await page.evaluate(() => window.letSaveEnd());
  await expect(page.locator("#toast.visible")).toContainText("busy");
});
