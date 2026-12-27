import { test, expect } from "./fixture.js";
import { setTheme, pageWidth } from "./helpers.js";
import { themes } from "../src/themes.js";

test("four themes persist, recolor every surface, and mark the current choice", async ({ page }) => {
  expect(themes.map((theme) => theme.scheme)).toEqual(["light", "light", "dark", "dark"]);
  await page.goto("/");
  const seen = new Set();
  for (const theme of themes) {
    await setTheme(page, theme.label);
    for (const reload of [false, true]) {
      if (reload) await page.reload();
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme.id);
      await expect(page.locator("html")).toHaveAttribute("data-color-scheme", theme.scheme);
    }
    await page.getByRole("button", { name: /^Color theme/ }).click();
    await expect(page.locator('[data-set-theme][aria-pressed="true"]')).toHaveText(theme.label);
    await page.keyboard.press("Escape");
    await expect(page.locator('[data-pop="theme"]')).toBeHidden();
    const colors = await page.evaluate(() => {
      const rgb = (hex) => `rgb(${hex.match(/\w\w/g).map((part) => parseInt(part, 16)).join(", ")})`;
      return {
        body: getComputedStyle(document.body).backgroundColor,
        meta: rgb(document.querySelector('meta[name="theme-color"]').content.slice(1)),
      };
    });
    expect(colors.meta).toBe(colors.body);
    seen.add(colors.body);
  }
  expect(seen.size).toBe(4);
});

test("search focus and dialogs follow every theme", async ({ page }) => {
  await page.goto("/");
  const search = page.locator(".search-wrap"), input = page.getByRole("searchbox", { name: "Search items and rooms" });
  const token = (name) => page.evaluate((key) => {
    const probe = document.body.appendChild(document.createElement("i"));
    probe.style.color = `var(--${key})`;
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  }, name);
  for (const theme of themes) {
    await setTheme(page, theme.label);
    await expect(search).toHaveCSS("border-color", await token("line"));
    await input.focus();
    await expect(search).toHaveCSS("border-color", await token("accent"));
    await page.getByRole("button", { name: "Settings for Garage", exact: true }).click();
    await expect(page.locator("#editor")).toHaveCSS("background-color", await token("surface-raised"));
    await expect(page.locator("#editor h2")).toHaveCSS("color", await token("ink"));
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
  }
});

test("older saved themes move to the closest new one", async ({ page }) => {
  await page.goto("/");
  for (const [older, id] of [["light", "daylight"], ["linen", "daylight"], ["aqua", "harbor"], ["lavender", "harbor"],
    ["dark", "evergreen"], ["oled", "graphite"], ["midnight", "graphite"], ["plum", "graphite"]]) {
    await page.evaluate((value) => localStorage.setItem("haven-theme", value), older);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", id);
  }
});

test("system preference, invalid saved values, and blocked storage have a usable fallback", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "evergreen");
  await page.evaluate(() => localStorage.setItem("haven-theme", "constructor"));
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "evergreen");
  await page.addInitScript(() => {
    Storage.prototype.getItem = () => { throw new Error("Storage blocked"); };
    Storage.prototype.setItem = () => { throw new Error("Storage blocked"); };
  });
  await page.reload();
  await setTheme(page, "Harbor");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "harbor");
  await expect(page.locator("#toast")).toContainText("Theme changed for this session");
});

test("every theme keeps text readable and fits a narrow phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/");
  for (const theme of themes) {
    await setTheme(page, theme.label);
    expect(await pageWidth(page)).toBe(320);
    const failures = await page.evaluate(() => {
      const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
      const luminance = (color) => {
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
        const [r, g, b] = [...context.getImageData(0, 0, 1, 1).data].map((value) => {
          const channel = value / 255;
          return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const contrast = (a, b) => {
        const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
        return (light + 0.05) / (dark + 0.05);
      };
      const root = getComputedStyle(document.documentElement);
      const token = (name) => root.getPropertyValue(`--${name}`).trim();
      const pairs = [];
      for (const surface of ["page", "surface", "surface-soft", "surface-raised", "hover", "accent-soft"])
        for (const text of ["ink", "muted-ink", "accent"]) pairs.push([text, surface]);
      pairs.push(["on-accent", "accent"], ["on-accent", "accent-hover"], ["warning-ink", "warning-bg"], ["danger", "surface-raised"]);
      const bad = pairs.filter(([text, surface]) => contrast(token(text), token(surface)) < 4.5).map((pair) => pair.join(" on "));
      for (const color of ["sage", "sand", "blue", "rose", "mint", "lavender", "terracotta"]) {
        const probe = document.body.appendChild(Object.assign(document.createElement("i"), { className: color }));
        const style = getComputedStyle(probe), wash = style.getPropertyValue("--wash");
        for (const text of [style.getPropertyValue("--tone"), token("ink"), token("muted-ink")])
          if (contrast(text, wash) < 4.5) bad.push(`${text} on ${color}`);
        probe.remove();
      }
      return bad;
    });
    expect(failures, theme.label).toEqual([]);
  }
});
