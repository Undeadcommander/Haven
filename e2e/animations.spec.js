import { test, expect } from "./fixture.js";

const inventory = {
  version: 1,
  locations: [
    { id: "shed", parentId: null, name: "Shed", description: "", color: "sage" },
    { id: "attic", parentId: null, name: "Attic", description: "", color: "blue" },
    { id: "box", parentId: "shed", name: "Box", description: "", color: "sage" },
  ],
  items: Array.from({ length: 90 }, (_, i) => ({ id: `i${i}`, locationId: "shed", name: `Thing ${i}`, notes: "" })),
};
// Records a value on every frame, leaving out repeats.
const record = (page, read, ms) => page.evaluate(({ read, ms }) => new Promise((resolve) => {
  const value = new Function(`return ${read}`), seen = [], start = performance.now();
  const frame = () => {
    const next = value();
    if (next !== undefined && next !== seen.at(-1)) seen.push(next);
    if (performance.now() - start < ms) requestAnimationFrame(frame);
    else resolve(seen);
  };
  frame();
}), { read, ms });
const between = (values, low, high) => values.filter((value) => value > low && value < high).length;

for (const [name, size] of [["desktop", { width: 1440, height: 900 }], ["phone", { width: 390, height: 844 }]]) {
  test.describe(name, () => {
    test.use({ viewport: size, isMobile: name === "phone", hasTouch: name === "phone" });
    test.beforeEach(async ({ page }) => {
      await page.addInitScript((data) => {
        if (!localStorage.getItem("haven-inventory")) localStorage.setItem("haven-inventory", JSON.stringify(data));
      }, inventory);
      await page.goto("/");
    });

    test("a message fades in after a save, and an error stays red while it fades out", async ({ page }) => {
      await page.locator(".dock [data-add-root]").click();
      await page.getByRole("textbox", { name: "Name", exact: true }).fill("Cellar");
      const shown = record(page, `document.querySelector("#toast.visible") ? +getComputedStyle(document.querySelector("#toast")).opacity : undefined`, 900);
      await page.locator("#editor").getByRole("button", { name: "Save", exact: true }).click();
      expect(between(await shown, 0, 1)).toBeGreaterThan(1);

      await page.evaluate(() => {
        const set = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
          if (key === "haven-theme") throw Error("Blocked");
          return set.call(this, key, value);
        };
      });
      await page.getByRole("button", { name: /^Color theme/ }).click();
      await page.getByRole("button", { name: "Daylight", exact: true }).click();
      await expect(page.locator("#toast")).toHaveClass(/error/);
      const color = `getComputedStyle(document.querySelector("#toast")).backgroundColor`;
      const [red] = await record(page, color, 50);
      await expect(page.locator("#toast")).not.toHaveClass(/visible/, { timeout: 8000 });
      expect(await record(page, color, 100)).toEqual([red]);
    });

    test("the arrow in Spaces turns both ways", async ({ page }) => {
      await page.locator('[data-pop-toggle="spaces"]').first().click();
      const toggle = page.locator(".tree-toggle").first();
      for (let turn = 0; turn < 2; turn++) {
        const before = await toggle.getAttribute("aria-expanded");
        const angles = record(page, `(() => { const icon = document.querySelector(".tree-toggle .icon"), t = icon && getComputedStyle(icon).transform; return t && t !== "none" ? Math.abs(+t.slice(7).split(",")[1]) : 0; })()`, 500);
        await toggle.click();
        expect(between(await angles, 0.02, 0.98)).toBeGreaterThan(1);
        await expect(toggle).not.toHaveAttribute("aria-expanded", before);
        await expect(toggle).toBeFocused();
      }
    });

    for (const reducedMotion of ["no-preference", "reduce"]) {
      test(`finding an item scrolls to it (${reducedMotion})`, async ({ page }) => {
        await page.emulateMedia({ reducedMotion });
        await page.locator("#search").fill("Thing 45");
        const positions = record(page, "Math.round(scrollY)", 2000);
        await page.locator(".search-result").first().click();
        const seen = await positions;
        await expect(page.locator("#item-i45")).toBeInViewport({ ratio: 1 });
        expect(seen.at(-1)).toBeGreaterThan(200);
        if (reducedMotion === "reduce") expect(seen.length).toBeLessThanOrEqual(2);
        else {
          expect(seen.length).toBeGreaterThan(5);
          expect(seen).toEqual([...seen].sort((a, b) => a - b));
        }
      });
    }
  });
}
