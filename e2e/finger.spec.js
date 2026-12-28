import { test, expect } from "./fixture.js";
import { initialState } from "../src/store.js";

// Real touch events, as a finger sends them: it lands a little off centre, shifts while it is down, and swipes in a curve.
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

async function finger(page) {
  const session = await page.context().newCDPSession(page);
  const send = (type, x, y) => session.send("Input.dispatchTouchEvent", {
    type, touchPoints: type === "touchEnd" ? [] : [{ x, y, radiusX: 11, radiusY: 14, force: 0.6 }],
  });
  async function press(x, y) {
    await send("touchStart", x, y);
    for (const [dx, dy] of [[1, 1], [2, 0], [2, -2]]) {
      await page.waitForTimeout(20);
      await send("touchMove", x + dx, y + dy);
    }
    await send("touchEnd");
  }
  return {
    press,
    // `off` is how far from the middle the finger lands, in pixels.
    async tap(target, { x = 6, y = 6 } = {}) {
      await target.scrollIntoViewIfNeeded();
      const box = await target.boundingBox();
      await press(box.x + box.width / 2 + x, box.y + box.height / 2 + y);
    },
    async swipe(x, y, dy, steps = 9) {
      await send("touchStart", x, y);
      for (let step = 1; step <= steps; step++) {
        await send("touchMove", x + Math.sin(step / steps * Math.PI) * 14, y + dy * step / steps);
        await page.waitForTimeout(12);
      }
      await send("touchEnd");
      await page.waitForTimeout(350);
    },
  };
}
const room = "Grandmother's sewing and hobby room";
async function open(page, hash = "") {
  const state = initialState();
  state.locations.push(
    { id: "sewing", parentId: null, name: room, image: "office", color: "sage", description: "" },
    { id: "f-chest", parentId: "sewing", name: "Tall chest", color: "sage", description: "" },
    { id: "f-drawer", parentId: "f-chest", name: "Middle drawer", color: "sage", description: "" },
  );
  for (let index = 0; index < 12; index++) state.items.push({ id: `f-${index}`, locationId: "f-drawer", name: `Spool ${index}`, notes: "" });
  await page.addInitScript((saved) => localStorage.setItem("haven-inventory", JSON.stringify(saved)), state);
  await page.goto(`/${hash}`);
  await page.locator("h1").waitFor();
  return finger(page);
}
const scrolled = (page) => page.evaluate(() => Math.round(scrollY));

test("Save stays in reach of a long form, and the page behind it stays put", async ({ page }) => {
  const hand = await open(page);
  await hand.swipe(200, 650, -400);
  await expect.poll(() => scrolled(page)).toBeGreaterThan(100);
  await page.waitForTimeout(500);
  const place = await scrolled(page);
  const gear = page.locator(".room-card").getByRole("button", { name: /^Settings for/ });
  const seen = await gear.evaluateAll((all) => all.findIndex((one) => { const { top, bottom } = one.getBoundingClientRect(); return top > 60 && bottom < innerHeight - 120; }));
  await hand.tap(gear.nth(seen));
  const editor = page.locator("#editor"), save = editor.getByRole("button", { name: "Save", exact: true });
  await expect(editor).toBeVisible();
  const length = await editor.evaluate((dialog) => dialog.scrollHeight - dialog.clientHeight);
  expect(length).toBeGreaterThan(100);
  await expect(save).toBeInViewport({ ratio: 1 });
  for (let count = 0; count < 5; count++) await hand.swipe(200, 600, -450);
  expect(await editor.evaluate((dialog) => Math.round(dialog.scrollTop))).toBeGreaterThan(100);
  expect(await scrolled(page)).toBe(place);
  // Nothing of the form is left under the bar at the end.
  const [last, bar] = await editor.evaluate((dialog) => {
    const actions = dialog.querySelector(".modal-actions");
    return [actions.previousElementSibling.getBoundingClientRect().bottom, actions.getBoundingClientRect().top];
  });
  expect(last).toBeLessThanOrEqual(bar);
  for (let count = 0; count < 6; count++) await hand.swipe(200, 250, 450);
  expect(await scrolled(page)).toBe(place);
  await expect(save).toBeInViewport({ ratio: 1 });
  await editor.getByLabel("Room", { exact: true }).fill("Den");
  await hand.tap(save);
  await expect(editor).toBeHidden();
  await expect(page.locator(".room-card").filter({ hasText: "Den" })).toHaveCount(1);
  expect(await scrolled(page)).toBe(place);
  await hand.swipe(200, 300, 300);
  await expect.poll(() => scrolled(page)).toBeLessThan(place);
});

test("The page stays put behind the Spaces menu, and a tap beside the menu closes it", async ({ page }) => {
  const hand = await open(page);
  await hand.tap(page.locator('[data-pop-toggle="spaces"]'));
  const menu = page.locator(".spaces");
  await expect(menu).toBeVisible();
  await hand.swipe(200, 600, -350);
  await hand.swipe(200, 200, -150);
  expect(await scrolled(page)).toBe(0);
  await expect(menu).toBeVisible();
  // Spaces now opens below the top bar. Tap the clear margin beside it.
  const panel = await menu.boundingBox();
  await hand.press(panel.x / 2, panel.y + 35);
  await expect(menu).toBeHidden();
  await hand.swipe(200, 600, -350);
  await expect.poll(() => scrolled(page)).toBeGreaterThan(0);
});

test("Small targets take a finger that lands well off centre", async ({ page }) => {
  const hand = await open(page, "#room/f-drawer");
  // 15 px of text, tapped below and then above its middle.
  for (const y of [15, -15]) {
    await hand.tap(page.locator(".breadcrumb button").filter({ visible: true }), { x: 5, y });
    await expect(page.locator("h1")).toHaveText("Tall chest");
    await page.goBack();
    await expect(page.locator("h1")).toHaveText("Middle drawer");
  }
  await hand.tap(page.getByRole("button", { name: "Settings for Spool 0", exact: true }));
  const editor = page.locator("#editor");
  const rose = editor.locator(".color-option").filter({ hasText: "rose" });
  await hand.tap(rose, { x: 10, y: 17 });
  await expect(rose.locator("input")).toBeChecked();
  for (const option of await editor.locator(".color-option").all()) expect((await option.boundingBox()).height).toBeGreaterThanOrEqual(40);
  await hand.tap(editor.locator("[data-cancel]").last());
  await expect(editor).toBeHidden();
  await page.goto("/");
  await hand.tap(page.locator(".account-button"));
  const stay = page.getByRole("button", { name: "Continue on this device" });
  await hand.tap(stay, { x: 20, y: 17 });
  await expect(stay).toBeHidden();
});

test("Opening a window by touch draws no focus ring", async ({ page }) => {
  const hand = await open(page);
  await hand.tap(page.locator(".account-button"));
  const ring = () => page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle);
  await expect(page.locator(".account-dialog")).toBeVisible();
  expect(await ring()).toBe("none");
  await hand.tap(page.locator(".account-dialog [data-account-close]").first());
  await hand.tap(page.locator(".room-card").getByRole("button", { name: /^Settings for/ }).first());
  await expect(page.locator("#editor")).toBeFocused();
  expect(await ring()).toBe("none");
  // The keyboard still finds the first button, with its ring.
  await page.keyboard.press("Tab");
  await expect(page.locator("#editor .modal-heading [data-cancel]")).toBeFocused();
  expect(await ring()).not.toBe("none");
});

test("A phone's help speaks of fingers, not of mouse buttons and keys", async ({ page }) => {
  const hand = await open(page, "#room/sewing");
  await hand.tap(page.locator("[data-room-scan]").filter({ visible: true }).first());
  const scan = page.locator(".scan-dialog");
  await expect(scan).toContainText("Pinch to zoom");
  await scan.locator("[data-scan-file]").setInputFiles("e2e/fixtures/room.obj");
  await expect(scan.locator(".scan-status")).toContainText("Loaded room.obj. Tap Place marker");
  await expect(scan).not.toContainText(/right-click|shift/i);
  expect(await page.evaluate(async () => (await import("/src/photo-editor.js")).photoEditorFields())).not.toMatch(/arrow keys|shift/i);
});

test("A location's arrow keeps to the line of its last word", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: /^All items/ }).click();
  await page.locator(".item-path").first().waitFor();
  const stray = await page.evaluate(() => {
    const path = document.querySelector(".item-path"), text = path.querySelector("span"), arrow = path.querySelector(".icon");
    const found = [];
    for (let width = 90; width <= 330; width++) {
      path.style.width = `${width}px`;
      const lines = [...text.getClientRects()], mark = arrow.getBoundingClientRect();
      if (mark.top > lines.at(-1).bottom - 4 || mark.right > path.getBoundingClientRect().right + 1) found.push(width);
    }
    return found;
  });
  expect(stray).toEqual([]);
});

test("A save that fails says so where it can be seen", async ({ page }) => {
  const hand = await open(page);
  await hand.tap(page.locator(".room-card").getByRole("button", { name: /^Settings for/ }).first());
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException("full", "QuotaExceededError"); }; });
  const editor = page.locator("#editor"), save = editor.getByRole("button", { name: "Save", exact: true });
  expect(await editor.evaluate((dialog) => dialog.scrollTop)).toBe(0);
  const box = await save.boundingBox();
  await hand.press(box.x + 20, box.y + 15);
  const error = editor.locator("[data-settings-error]");
  await expect(error).toContainText("Could not save");
  const place = await error.boundingBox(), bar = await editor.locator(".modal-actions").boundingBox();
  expect(place.y + place.height).toBeLessThanOrEqual(bar.y);
  expect(place.y).toBeGreaterThan(0);
});

test("While a photo is cropped, Use photo is in view and Save says what it waits for", async ({ page }) => {
  const hand = await open(page);
  await hand.tap(page.locator(".room-card").getByRole("button", { name: /^Settings for/ }).first());
  const editor = page.locator("#editor"), note = editor.locator(".actions-note");
  await expect(note).toBeHidden();
  await editor.locator("[data-image-upload]").setInputFiles("docs/screenshots/search.png");
  await expect(note).toBeVisible();
  await expect(editor.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  const use = await editor.locator("[data-photo-apply]").boundingBox(), bar = await editor.locator(".modal-actions").boundingBox();
  expect(use.y + use.height).toBeLessThanOrEqual(bar.y);
  await hand.press(use.x + use.width / 2, use.y + use.height / 2);
  await expect(note).toBeHidden();
  await expect(editor.getByRole("button", { name: "Save", exact: true })).toBeEnabled();
});

test("A swipe over the empty 3D area scrolls its window", async ({ page }) => {
  const hand = await open(page, "#room/sewing");
  await hand.tap(page.locator("[data-room-scan]").filter({ visible: true }).first());
  const scan = page.locator(".scan-dialog"), stage = scan.locator(".scan-stage");
  await expect(stage).toBeVisible();
  const box = await stage.boundingBox();
  await hand.swipe(195, box.y + 200, -250);
  expect(await scan.evaluate((dialog) => dialog.scrollTop)).toBeGreaterThan(50);
  // A loaded scan keeps the finger for turning it.
  await scan.locator("[data-scan-file]").setInputFiles("e2e/fixtures/room.obj");
  await expect(scan.locator(".scan-status")).toContainText("Loaded room.obj");
  await expect(stage).toHaveCSS("touch-action", "none");
});

test.describe("on a computer", () => {
  test.use({ viewport: { width: 1440, height: 800 }, isMobile: false, hasTouch: false });
  test("Save stays in view of a long form", async ({ page }) => {
    await open(page);
    await page.locator(".room-card").getByRole("button", { name: /^Settings for/ }).first().click();
    const editor = page.locator("#editor"), save = editor.getByRole("button", { name: "Save", exact: true });
    expect(await editor.evaluate((dialog) => dialog.scrollHeight - dialog.clientHeight)).toBeGreaterThan(100);
    await expect(save).toBeInViewport({ ratio: 1 });
    await expect(editor.getByRole("button", { name: "Delete room" })).toBeInViewport({ ratio: 1 });
    await editor.evaluate((dialog) => { dialog.scrollTop = 1e5; });
    const [last, bar] = await editor.evaluate((dialog) => {
      const actions = dialog.querySelector(".modal-actions");
      return [actions.previousElementSibling.getBoundingClientRect().bottom, actions.getBoundingClientRect().top];
    });
    expect(last).toBeLessThanOrEqual(bar);
  });
});

test.describe("on the smallest phone", () => {
  test.use({ viewport: { width: 320, height: 640 } });
  test("a long room name has two lines, and Delete leaves room for the form", async ({ page }) => {
    const hand = await open(page, "#room/sewing");
    const title = await page.locator("h1").evaluate((one) => one.getBoundingClientRect().height / parseFloat(getComputedStyle(one).lineHeight));
    expect(Math.round(title)).toBe(2);
    // Its longest word fits on a line of its own.
    expect(await page.locator("h1").evaluate((one) => {
      const range = document.createRange();
      range.setStart(one.firstChild, 0);
      range.setEnd(one.firstChild, "Grandmother's".length);
      return range.getClientRects().length;
    })).toBe(1);
    const add = page.locator(".studio-actions").getByRole("button", { name: "Add item" });
    expect(await add.evaluate((button) => button.scrollWidth - button.clientWidth)).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    for (const width of [344, 359, 360]) {
      await page.setViewportSize({ width, height: 640 });
      expect(await page.locator("h1").evaluate((one) => {
        const range = document.createRange();
        range.setStart(one.firstChild, 0);
        range.setEnd(one.firstChild, "Grandmother's".length);
        return range.getClientRects().length;
      }), `${width}px`).toBe(1);
    }
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto("/#room/f-drawer");
    await hand.tap(page.getByRole("button", { name: "Settings for Spool 0", exact: true }));
    const editor = page.locator("#editor");
    expect((await editor.locator(".modal-actions").boundingBox()).height).toBeLessThan(80);
    for (let count = 0; count < 5; count++) await hand.swipe(160, 450, -350);
    await hand.tap(editor.getByRole("button", { name: "Delete item" }));
    await expect(page.locator(".delete-dialog")).toBeVisible();
  });
});

test.describe("on its side", () => {
  test.use({ viewport: { width: 844, height: 390 } });
  test("no field is small enough to make an iPhone zoom in", async ({ page }) => {
    const hand = await open(page);
    const small = () => page.evaluate(() => [...document.querySelectorAll("input:not([type=radio], [type=checkbox], [type=file], [type=hidden]), select, textarea")]
      .filter((field) => field.offsetWidth && parseFloat(getComputedStyle(field).fontSize) < 16).map((field) => field.name || field.className));
    expect(await small()).toEqual([]);
    await hand.tap(page.locator(".room-card").getByRole("button", { name: /^Settings for/ }).first());
    await expect(page.locator("#editor").getByRole("button", { name: "Save", exact: true })).toBeInViewport({ ratio: 1 });
    expect(await small()).toEqual([]);
  });
  test("location links take a finger that lands off centre", async ({ page }) => {
    const hand = await open(page, "#room/f-drawer");
    for (const y of [15, -15]) {
      await hand.tap(page.locator(".breadcrumb button").last(), { x: 4, y });
      await expect(page.locator("h1")).toHaveText("Tall chest");
      await page.goBack();
      await expect(page.locator("h1")).toHaveText("Middle drawer");
    }
    await page.goto("/");
    await page.getByRole("button", { name: /^All items/ }).click();
    await page.getByRole("searchbox").fill("Spool 0");
    await hand.tap(page.locator(".item-path").first(), { x: 0, y: 14 });
    await expect(page.locator("h1")).toHaveText("Middle drawer");
  });
});
