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

test("the first tab switch after resizing slides only the fill, even on reversal", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(page.locator(width === 390 ? ".shell > .dock-wrap" : ".ribbon .dock-wrap")).toBeVisible();
    const sample = await page.evaluate(() => {
      const geometry = () => [...document.querySelectorAll(".dock button, .dock button > *")].map((el) => {
        const { x, y, width, height } = el.getBoundingClientRect();
        return [x, y, width, height];
      });
      const positions = () => document.querySelector(".dock-pill").getBoundingClientRect().x;
      const before = geometry();
      document.querySelector(".dock [data-all]").click();
      const start = positions();
      const animation = document.querySelector(".dock-pill").getAnimations()[0];
      animation.pause();
      animation.currentTime = animation.effect.getTiming().duration / 2;
      const halfway = positions(), during = geometry();
      document.querySelector(".dock [data-home]").click();
      return { start, halfway, reversed: positions(), before, during, after: geometry() };
    });
    expect(sample.halfway).toBeGreaterThan(sample.start);
    expect(sample.reversed).toBeCloseTo(sample.halfway, 1);
    expect(sample.during).toEqual(sample.before);
    expect(sample.after).toEqual(sample.before);
    await expect(page.locator(".dock-pill")).toHaveCount(0);
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.locator(".dock [data-all]").click();
  await expect(page.locator(".dock [data-all]")).toHaveAttribute("aria-current", "page");
  expect(await page.locator(".dock-pill").count()).toBe(0);
});

for (const [name, size] of [["desktop", { width: 1440, height: 900 }], ["phone", { width: 390, height: 844 }]]) {
  test.describe(name, () => {
    test.use({ viewport: size, isMobile: name === "phone", hasTouch: name === "phone" });
    test.beforeEach(async ({ page }) => {
      await page.addInitScript((data) => {
        if (!localStorage.getItem("haven-inventory")) localStorage.setItem("haven-inventory", JSON.stringify(data));
      }, inventory);
      await page.goto("/");
    });

    // Reads where each sliding part starts, right after a tap, and whether the
    // old view leaves as a picture.
    const slideAfter = (page, tap) => page.evaluate((tap) => {
      document.querySelector(tap).click();
      const starts = document.getAnimations().filter((a) => a.id === "haven-nav" && a.playState === "running")
        .map((a) => ({ part: a.effect.target, x: parseFloat(a.effect.getKeyframes()[0].translate) }))
        .filter(({ x }) => x);
      return {
        picture: Boolean(document.querySelector(".slide-out")),
        title: starts.find(({ part }) => part.matches(".studio-title"))?.x,
        nested: starts.some(({ part }) => starts.some((other) => other.part !== part && other.part.contains(part))),
        moved: starts.filter(({ part }) => !part.closest(".slide-out")).map(({ x }) => Math.sign(x)),
      };
    }, tap);

    test("a container slides back to Home and sideways to another room in room order", async ({ page }) => {
      await page.goto("/#room/box");
      await expect(page.locator(".studio-title")).toContainText("Box");
      await page.waitForTimeout(700);
      const home = await slideAfter(page, ".dock [data-home]");
      expect(home.picture).toBe(true);
      expect(home.moved.length).toBeGreaterThan(0);
      expect(new Set(home.moved)).toEqual(new Set([-1]));

      await page.goto("/#room/box");
      await expect(page.locator(".studio-title")).toContainText("Box");
      await page.waitForTimeout(700);
      // Attic comes after Shed, the room Box is in, so it arrives from the right.
      const sideways = await slideAfter(page, '.room-switcher [data-open="attic"]');
      expect(sideways.picture).toBe(true);
      expect(sideways.title).toBeGreaterThan(0);
      expect(new Set(sideways.moved)).toEqual(new Set([1]));
    });

    test("a room chip tapped during a tab slide does not stack a second slide", async ({ page }) => {
      // Room chips show once containers are in more than one room.
      await page.evaluate((data) => {
        data.locations.push({ id: "trunk", parentId: "attic", name: "Trunk", description: "", color: "blue" });
        localStorage.setItem("haven-inventory", JSON.stringify(data));
      }, inventory);
      await page.reload();
      await page.locator(".dock [data-all-containers]").click();
      await page.waitForTimeout(50);
      const chip = await slideAfter(page, '[data-container-room="shed"]');
      expect(chip.nested).toBe(false);
      await expect(page.locator(".slide-out, .transition-copy")).toHaveCount(0);
    });

    test("Rooms returns home even during a container reveal", async ({ page }) => {
      await page.locator('.card-open[data-open="shed"]').click();
      await expect(page.locator(".depth-history")).toHaveCount(0);
      const revealing = await page.evaluate(() => {
        document.querySelector('.column-open[data-open="box"]').click();
        const revealing = Boolean(document.querySelector(".reveal-edge"));
        document.querySelector(".dock [data-home]").click();
        return revealing;
      });
      expect(revealing).toBe(true);
      await expect(page.locator(".hero")).toBeVisible();
      await expect(page.locator(".reveal-edge")).toHaveCount(0);
    });

    test("a message fades in after a save, and an error stays red while it fades out", async ({ page }) => {
      await page.locator(".page-add[data-add-root]").click();
      await page.getByRole("textbox", { name: "Room", exact: true }).fill("Cellar");
      const shown = record(page, `document.querySelector("#toast.visible") ? +getComputedStyle(document.querySelector("#toast")).opacity : undefined`, 900);
      await page.locator("#editor").getByRole("button", { name: "Save room", exact: true }).click();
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
