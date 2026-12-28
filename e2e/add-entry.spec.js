import { test, expect } from "./fixture.js";
import { startAddHouse } from "./helpers.js";
import { initialState } from "../src/store.js";

test.beforeEach(async ({ page }) => {
  const state = initialState();
  state.locations.push({ id: "drawer", parentId: "garage", name: "Drawer / A", color: "blue", description: "" });
  await page.addInitScript((data) => {
    if (!localStorage.getItem("haven-inventory")) localStorage.setItem("haven-inventory", JSON.stringify(data));
  }, state);
});

test("inventory fields avoid personal name autofill hints", async ({ page }) => {
  await page.goto("/");
  const editor = page.locator("#editor");
  await startAddHouse(page);
  for (const [label, target] of [["House", null], ["Room", "home"], ["Container", "all-containers"], ["Item", "all"]]) {
    if (target) {
      await page.locator(`.dock [data-${target}]`).click();
      await page.locator(".page-add").click();
    }
    // Some managers match the visible label even when the form key is unambiguous.
    const field = editor.getByRole("textbox", { name: label, exact: true });
    await expect(field).toHaveAttribute("name", "inventoryLabel");
    await expect(field).toHaveAttribute("autocomplete", "off");
    if (target) await expect(editor.locator("textarea")).toHaveAttribute("autocomplete", "off");
    await page.keyboard.press("Escape");
    await expect(editor).toBeHidden();
  }
});

test("desktop and phone share the draft, including the actual destination and artwork", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#items");
  await page.locator(".page-add").click();
  const editor = page.locator("#editor");
  await editor.getByLabel("Item", { exact: true }).fill("Car keys");
  await page.keyboard.press("Tab");
  await expect(editor.getByLabel("Find a location")).toBeFocused();
  await expect(editor.getByRole("searchbox")).toHaveAttribute("autocomplete", "off");
  await editor.getByLabel("Find a location").fill("drawer");
  await editor.getByRole("button", { name: "Garage / Drawer / A" }).click();
  await editor.getByRole("radio", { name: "Keys", exact: true }).check();
  await expect(editor.locator(".sample-copy")).toContainText("Drawer / A");
  await page.setViewportSize({ width: 360, height: 680 });
  await expect(editor.locator(".place-choice")).toContainText("Drawer / A");
  await editor.locator(".phone-note").click();
  await editor.locator("textarea").fill("Blue pouch");
  await page.keyboard.press("Escape");
  await expect(editor).toBeVisible();
  await editor.locator(".phone-art").click();
  await expect(editor.getByRole("radio", { name: "Keys", exact: true })).toBeChecked();
  await editor.getByRole("radio", { name: "blue", exact: true }).check();
  await editor.locator(".phone-done").click();
  await editor.getByLabel("Add another").check();
  await editor.getByRole("button", { name: "Save item" }).click();
  await expect(editor.getByLabel("Item", { exact: true })).toHaveValue("");
  await expect(editor.locator(".place-choice")).toContainText("Drawer / A");
  await editor.locator(".place-choice").click();
  await editor.getByLabel("Find a location").fill("bathroom");
  await editor.getByLabel("Find a location").press("Enter");
  await editor.getByLabel("Item", { exact: true }).fill("Towel");
  await editor.getByLabel("Add another").uncheck();
  await editor.getByRole("button", { name: "Save item" }).click();
  await expect(editor).toBeHidden();
  await page.reload();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("haven-inventory")).items);
  expect(saved).toMatchObject([
    { name: "Car keys", locationId: "drawer", notes: "Blue pouch", image: "keys", color: "blue" },
    { name: "Towel", locationId: "bathroom", notes: "" },
  ]);
});

for (const width of [360, 1440]) {
  test(`cancelling the photo picker keeps the draft and destination at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 780 });
    await page.goto("/#items");
    await page.locator(".page-add").click();
    const editor = page.locator("#editor");
    await editor.getByLabel("Item", { exact: true }).fill("Keys");
    if (width === 360) await editor.locator(".place-choice").click();
    await editor.getByRole("button", { name: "Garage / Drawer / A" }).click();
    if (width === 360) await editor.locator(".phone-art").click();
    await editor.locator("[data-image-upload]").dispatchEvent("cancel", { bubbles: true });
    await expect(editor.locator("select")).toHaveValue("drawer");
    if (width === 360) {
      await expect(editor).toHaveAttribute("data-pane", "art");
      await editor.locator(".phone-done").click();
    }
    await editor.getByRole("button", { name: "Save item" }).click();
    await expect(editor).toBeHidden();
    await page.reload();
    await expect(page.locator(".item-row")).toContainText("Keys");
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("haven-inventory")).items);
    expect(saved).toMatchObject([{ name: "Keys", locationId: "drawer" }]);
  });
}

for (const kind of ["item", "container"]) {
  test(`a missing destination blocks saving a new ${kind}`, async ({ page }) => {
    await page.goto("/#" + kind + "s");
    await page.locator(".page-add").click();
    const editor = page.locator("#editor");
    const original = await page.evaluate(() => localStorage.getItem("haven-inventory"));
    await editor.locator("[name=inventoryLabel]").fill("Draft");
    await editor.locator("select").evaluate((el) => el.replaceChildren());
    await editor.getByRole("button", { name: "Save " + kind }).click();
    await expect(editor.getByRole("alert")).toContainText("Choose a valid location");
    expect(await page.evaluate(() => localStorage.getItem("haven-inventory"))).toBe(original);
  });
}

for (const [width, height] of [[360, 680], [820, 1180], [1440, 900], [1920, 1080]]) {
  test(`Add forms keep Save visible at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    for (const target of ["home", "all-containers", "all"]) {
      await page.locator(`.dock [data-${target}]`).click();
      await page.locator(".page-add").click();
      await expect(page.locator("#editor [type=submit]")).toBeInViewport({ ratio: 1 });
      const overflow = await page.locator(".entry-body").evaluate((el) =>
        [el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight]);
      expect(overflow).toEqual([0, 0]);
      await page.keyboard.press("Escape");
      await expect(page.locator("#editor")).toBeHidden();
    }
  });
}
