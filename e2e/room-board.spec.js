import { expect, test } from "./fixture.js";

const names = ["Living room", "Kitchen", "Garage", "Bedroom", "Bathroom"];
const inventory = () => ({
  version: 1,
  locations: [
    ...names.map((name, n) => ({ id: `room-${n}`, parentId: null, image: "living", name, description: "", color: "sage" })),
    { id: "shelf", parentId: "room-0", name: "Shelf", description: "", color: "sage" },
  ],
  items: [{ id: "lamp", locationId: "shelf", name: "Lamp", notes: "" }],
  scans: [], markers: [],
});
async function open(page, state = inventory()) {
  await page.addInitScript((saved) => {
    if (!localStorage.getItem("haven-inventory")) localStorage.setItem("haven-inventory", JSON.stringify(saved));
  }, state);
  await page.goto("/");
  await expect(page.locator("[data-tile]").first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}
const tile = (page, id) => page.locator(`[data-tile="${id}"]`);
const shown = (page) => page.locator("[data-tile] .card-name").allTextContents();
const saved = (page) => page.evaluate(() => {
  const { locations } = JSON.parse(localStorage.getItem("haven-inventory"));
  return locations.filter((l) => l.parentId === null).map((l) => l.name);
});
const savedSize = (page, id) => page.evaluate((wanted) => JSON.parse(localStorage.getItem("haven-inventory")).locations.find((l) => l.id === wanted).size, id);
const middle = async (locator) => {
  const box = await locator.boundingBox();
  return [box.x + box.width / 2, box.y + box.height / 2];
};
// Holds a tile by its title and takes it over another one, without letting go.
async function hold(page, from, to) {
  const box = await tile(page, from).locator(".card-name").boundingBox();
  await page.mouse.move(box.x + 10, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + 30, box.y + 20, { steps: 3 });
  await page.mouse.move(...await middle(tile(page, to)), { steps: 12 });
}
async function tilesOverlap(page) {
  return page.locator("[data-tile]").evaluateAll((tiles) => {
    const boxes = tiles.map((entry) => ({ l: entry.offsetLeft, t: entry.offsetTop, r: entry.offsetLeft + entry.offsetWidth, b: entry.offsetTop + entry.offsetHeight }));
    return boxes.some((a, n) => boxes.some((b, m) => n < m && a.l < b.r - 1 && b.l < a.r - 1 && a.t < b.b - 1 && b.t < a.b - 1));
  });
}

test.use({ viewport: { width: 1600, height: 900 } });

test("dragging a room with the mouse moves it, saves the order and does not open the room", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await open(page);
  await hold(page, "room-3", "room-0");
  await expect(page.locator(".room-drag-copy")).toBeVisible();
  expect(await saved(page)).toEqual(names);
  await page.mouse.up();
  // The two rooms trade places.
  const moved = ["Bedroom", "Kitchen", "Garage", "Living room", "Bathroom"];
  await expect.poll(() => shown(page)).toEqual(moved);
  await expect(page.locator(".room-drag-copy")).toHaveCount(0);
  await expect(page.locator("[data-board-status]")).toHaveText("Bedroom is now 1 of 5.");
  expect(await saved(page)).toEqual(moved);
  expect(page.url()).not.toContain("room/");
  await page.reload();
  await expect.poll(() => shown(page)).toEqual(moved);
  await tile(page, "room-3").locator(".card-open").click();
  await expect(page.locator("h1")).toHaveText("Bedroom");
  expect(errors).toEqual([]);
});

// One large room at the left, and four small ones beside it with free space below.
function placed(columns) {
  const state = inventory(), size = (x, y, w = 1, h = 1) => ({ w, h, columns, x, y, turn: 1 });
  state.locations[0].size = size(0, 0, columns - 4, 3);
  for (let n = 1; n < 5; n++) state.locations[n].size = size(columns - 5 + n, 0);
  return state;
}
const grid = (page) => page.locator("[data-tile]").evaluateAll((tiles) => Object.fromEntries(tiles.map((entry) => {
  const { gridColumnStart: x, gridColumnEnd: w, gridRowStart: y, gridRowEnd: h } = entry.style;
  return [entry.dataset.tile, [Number(x) - 1, Number(y) - 1, Number(w.slice(5)), Number(h.slice(5))].join()];
})));
// Holds a room by its middle and takes it to the middle of a cell.
async function carry(page, id, column, row) {
  await expect(page.locator(".room-drag-copy")).toHaveCount(0);
  const point = await page.locator(".bento").evaluate((bento, [x, y]) => {
    const box = bento.getBoundingClientRect(), columns = Number(bento.style.gridTemplateColumns.match(/\d+/)[0]);
    const unit = (box.width + 14) / columns, line = parseFloat(bento.style.gridAutoRows.match(/[\d.]+px/)[0]) + 14;
    return [box.left + (x + 0.45) * unit, box.top + (y + 0.45) * line];
  }, [column, row]);
  const box = await tile(page, id).locator(".card-name").boundingBox();
  await page.mouse.move(box.x + 6, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + 26, box.y + 20, { steps: 3 });
  await page.mouse.move(...point, { steps: 14 });
}

test("a damaged size counts as automatic, so dragging that room still trades places", async ({ page }) => {
  const state = inventory();
  state.locations[1].size = {};
  await open(page, state);
  await expect(page.locator("[data-reset-sizes]")).toBeHidden();
  await hold(page, "room-1", "room-3");
  await page.mouse.up();
  await expect.poll(() => saved(page)).toEqual(["Living room", "Bedroom", "Garage", "Kitchen", "Bathroom"]);
  await expect(page.locator("[data-reset-sizes]")).toBeHidden();
  expect(await savedSize(page, "room-3")).toBeUndefined();
});

test("a room can be dropped on any free spot, and the others stay where they are", async ({ page }) => {
  await page.setViewportSize({ width: 2560, height: 1359 });
  await open(page, placed(9));
  const before = await grid(page);
  expect(before["room-0"]).toBe("0,0,5,3");
  await carry(page, "room-1", 7, 2);
  await expect.poll(async () => (await grid(page))["room-1"]).toBe("7,2,1,1");
  await page.mouse.up();
  await expect(page.locator(".room-drag-copy")).toHaveCount(0);
  await expect(page.locator("[data-board-status]")).toHaveText("Kitchen is now in column 8, row 3, 1 wide and 1 tall.");
  const after = { ...before, "room-1": "7,2,1,1" };
  expect(await grid(page)).toEqual(after);
  await page.reload();
  await expect.poll(() => grid(page)).toEqual(after);
  // The board reaches down to the end of the window, so its last row can be used too.
  await carry(page, "room-2", 0, 3);
  await page.mouse.up();
  await expect.poll(() => grid(page)).toEqual({ ...after, "room-2": "0,3,1,1" });
  // On top of another room of the same size, the two trade places.
  await carry(page, "room-3", 7, 2);
  await page.mouse.up();
  await expect.poll(() => grid(page)).toEqual({ ...after, "room-2": "0,3,1,1", "room-3": "7,2,1,1", "room-1": after["room-3"] });
  await page.getByRole("button", { name: "Reset layout" }).click();
  await expect.poll(() => savedSize(page, "room-1")).toBeUndefined();
});

test("blank rows stay as the user left them, with the mouse and the keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 2560, height: 1359 });
  const state = inventory();
  state.locations = state.locations.slice(0, 2);
  state.items = [];
  state.locations.forEach((room, n) => { room.size = { w: 1, h: 1, columns: 9, x: n, y: n * 3, turn: 1 }; });
  await open(page, state);
  // Just below the last room, with two blank rows above it.
  await carry(page, "room-0", 4, 4);
  await expect.poll(() => grid(page)).toEqual({ "room-0": "4,4,1,1", "room-1": "1,3,1,1" });
  await page.mouse.up();
  await expect(page.locator(".room-drag-copy")).toHaveCount(0);
  expect((await savedSize(page, "room-0")).y).toBe(4);
  expect(await grid(page)).toEqual({ "room-0": "4,4,1,1", "room-1": "1,3,1,1" });
  const grip = page.getByRole("button", { name: "Move Living room" });
  await grip.focus();
  for (const row of [3, 2, 1, 0, 1, 2, 3, 4, 4]) {
    const before = await grid(page);
    await page.keyboard.press(row < Number(before["room-0"][2]) ? "ArrowUp" : "ArrowDown");
    await expect.poll(async () => (await grid(page))["room-0"]).toBe(`4,${row},1,1`);
    await expect(grip).toBeFocused();
  }
  expect((await grid(page))["room-1"]).toBe("1,3,1,1");
});

test("deleting a room from its own page closes the rows it leaves empty", async ({ page }) => {
  await page.setViewportSize({ width: 2560, height: 1359 });
  const state = inventory();
  state.locations = state.locations.slice(0, 3);
  state.items = [];
  state.locations.forEach((room, n) => { room.size = { w: 1, h: 1, columns: 9, x: 0, y: [0, 3, 5][n], turn: 1 }; });
  await page.addInitScript((saved) => localStorage.getItem("haven-inventory") || localStorage.setItem("haven-inventory", JSON.stringify(saved)), state);
  await page.goto("/#room/room-1");
  await expect(page.locator("h1")).toHaveText("Kitchen");
  await page.locator("[data-edit-location]").click();
  await page.locator("#editor").getByRole("button", { name: /Delete/ }).click();
  await page.locator("#editor").getByRole("button", { name: /^Delete/ }).last().click();
  await expect.poll(() => grid(page)).toEqual({ "room-0": "0,0,1,1", "room-2": "0,4,1,1" });
});

test("an automatic board stays automatic when a room is dropped below it, and a lone placed room can be moved", async ({ page }) => {
  await page.setViewportSize({ width: 2560, height: 1359 });
  await open(page);
  await expect(page.locator(".bento")).not.toHaveClass(/is-alone/);
  const box = await tile(page, "room-1").locator(".card-name").boundingBox();
  await page.mouse.move(box.x + 6, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + 40, 1335, { steps: 14 });
  await page.waitForTimeout(400);
  await page.mouse.up();
  await expect(page.locator(".room-drag-copy")).toHaveCount(0);
  for (let n = 0; n < 5; n++) expect(await savedSize(page, `room-${n}`)).toBeUndefined();
  await page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem("haven-inventory"));
    state.locations = [{ ...state.locations.find(({ id }) => id === "room-0"), size: { w: 2, h: 2, columns: 9, x: 0, y: 0, turn: 1 } }];
    state.items = [];
    localStorage.setItem("haven-inventory", JSON.stringify(state));
  });
  await page.reload();
  const grip = page.getByRole("button", { name: "Move Living room" });
  await grip.focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => grid(page)).toEqual({ "room-0": "1,0,2,2" });
  await page.getByRole("button", { name: "Reset layout" }).click();
  await expect(page.locator("[data-room-grip]")).toBeHidden();
});

test("passing over rooms on the way leaves them alone, and resizing moves only the rooms in the way", async ({ page }) => {
  await page.setViewportSize({ width: 2560, height: 1359 });
  await open(page, placed(9));
  const before = await grid(page);
  await carry(page, "room-1", 8, 0);
  await expect.poll(async () => (await grid(page))["room-4"]).toBe("5,0,1,1");
  await page.mouse.move(2000, 900, { steps: 12 });
  await expect.poll(async () => { const { "room-1": moved, ...others } = await grid(page); return others; }).toEqual((({ "room-1": moved, ...others }) => others)(before));
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect.poll(() => grid(page)).toEqual(before);
  await page.getByRole("button", { name: "Resize Kitchen" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await grid(page))["room-1"]).toBe("5,0,2,1");
  const { "room-0": big, "room-2": pushed, "room-3": third, "room-4": last } = await grid(page);
  expect([big, third, last]).toEqual([before["room-0"], before["room-3"], before["room-4"]]);
  expect(pushed).toBe("6,1,1,1");
  // The arrow keys move a placed room by one cell.
  await page.getByRole("button", { name: "Move Kitchen" }).focus();
  await page.keyboard.press("ArrowDown");
  await expect.poll(async () => (await grid(page))["room-1"]).toBe("5,1,2,1");
  await expect(page.getByRole("button", { name: "Move Kitchen" })).toBeFocused();
  await expect.poll(() => tilesOverlap(page)).toBe(false);
});

test("a dropped room glides into its place without a jump, a second copy or a flash", async ({ page }) => {
  await open(page);
  const color = await tile(page, "room-0").evaluate((entry) => getComputedStyle(entry).backgroundColor);
  await hold(page, "room-0", "room-4");
  await page.waitForTimeout(400);
  await page.evaluate(() => {
    window.frames = [];
    const look = () => {
      const copy = document.querySelector(".room-drag-copy"), real = document.querySelector('[data-tile="room-0"]');
      const box = (copy || real).getBoundingClientRect(), style = getComputedStyle(real);
      window.frames.push({ copy: Boolean(copy), held: real.classList.contains("is-held"), x: box.x, y: box.y, width: box.width, height: box.height, color: style.backgroundColor });
      if (window.frames.length < 70) requestAnimationFrame(look);
    };
    addEventListener("pointerup", () => requestAnimationFrame(look), { once: true });
  });
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.frames.length)).toBe(70);
  const frames = await page.evaluate(() => window.frames), end = frames.at(-1);
  const landed = frames.findIndex((frame) => !frame.copy);
  expect(landed).toBeGreaterThan(5);
  // Either the copy shows or the room does, never both and never neither.
  expect(frames.filter((frame) => frame.copy !== frame.held)).toEqual([]);
  expect(frames.slice(landed).filter((frame) => frame.color !== color)).toEqual([]);
  const distance = (frame) => Math.hypot(frame.x - end.x, frame.y - end.y);
  frames.slice(1).forEach((frame, n) => expect(distance(frame)).toBeLessThanOrEqual(distance(frames[n]) + 0.5));
  for (const side of ["x", "y", "width", "height"]) expect(Math.abs(frames[landed - 1][side] - end[side])).toBeLessThan(1.5);
});

test("a dropped room scrolls with the page while it glides into its place", async ({ page }) => {
  await open(page);
  // Room to scroll, whatever the size of the home.
  await page.addStyleTag({ content: "main { padding-bottom: 1600px !important; }" });
  await hold(page, "room-0", "room-4");
  await page.waitForTimeout(400);
  await page.evaluate(() => {
    window.frames = [];
    const look = () => {
      const copy = document.querySelector(".room-drag-copy"), box = (copy || document.querySelector('[data-tile="room-0"]')).getBoundingClientRect();
      window.frames.push({ copy: Boolean(copy), x: box.x, y: box.y + scrollY, scroll: scrollY, page: document.documentElement.scrollHeight });
      // Down and up again, faster than the room gets home.
      scrollTo({ top: Math.abs((window.frames.length * 90) % 1200 - 600), behavior: "instant" });
      if (window.frames.length < 70) requestAnimationFrame(look);
    };
    addEventListener("pointerup", () => requestAnimationFrame(look), { once: true });
  });
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.frames.length)).toBe(70);
  const frames = await page.evaluate(() => window.frames), end = frames.at(-1);
  expect(Math.max(...frames.map(({ scroll }) => scroll))).toBeGreaterThan(400);
  // On the page it only ever gets closer, and it lands while the page still scrolls.
  const distance = (frame) => Math.hypot(frame.x - end.x, frame.y - end.y);
  frames.slice(1).forEach((frame, n) => expect(distance(frame)).toBeLessThanOrEqual(distance(frames[n]) + 1));
  expect(end.copy).toBe(false);
  expect(new Set(frames.map((frame) => frame.page)).size).toBe(1);
});

test("a held room stays put while the pointer rests, and Escape puts everything back", async ({ page }) => {
  await open(page);
  const target = await middle(tile(page, "room-4"));
  await hold(page, "room-0", "room-4");
  const places = () => page.locator("[data-tile]").evaluateAll((tiles) => tiles.map((entry) => entry.style.gridArea).join("|"));
  const first = await places();
  for (let n = 0; n < 6; n++) { await page.mouse.move(target[0] + n, target[1]); await page.waitForTimeout(40); }
  expect(await places()).toBe(first);
  await page.keyboard.press("Escape");
  await expect(page.locator(".room-drag-copy")).toHaveCount(0);
  await page.mouse.up();
  expect(await saved(page)).toEqual(names);
  expect(await shown(page)).toEqual(names);
  expect(await places()).not.toBe(first);
});

test("letting go after the window lost focus mid-drag does not open the room", async ({ page }) => {
  await open(page);
  await hold(page, "room-0", "room-2");
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await page.mouse.move(...await middle(tile(page, "room-0").locator(".card-name")));
  await page.mouse.up();
  await expect(page.locator(".room-drag-layer")).toHaveCount(0);
  expect(page.url()).not.toContain("room/");
  expect(await saved(page)).toEqual(names);
  await tile(page, "room-0").locator(".card-open").click();
  await expect(page.locator("h1")).toHaveText("Living room");
});

test("dragging the corner resizes a room, and the size survives a reload and an edit", async ({ page }) => {
  await open(page);
  const room = tile(page, "room-0"), before = await room.boundingBox();
  await room.hover();
  const [x, y] = await middle(room.locator("[data-room-resize]"));
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 150, y, { steps: 8 });
  await page.mouse.move(x - before.width * 0.55, y, { steps: 8 });
  await expect(page.locator(".resize-slot")).toHaveCount(1);
  await page.mouse.move(x - before.width * 0.55, y);
  await page.mouse.up();
  await expect(page.locator(".resize-slot, .is-resizing")).toHaveCount(0);
  await expect.poll(() => savedSize(page, "room-0")).toBeTruthy();
  const size = await savedSize(page, "room-0");
  await expect.poll(async () => (await room.boundingBox()).width).toBeLessThan(before.width - 100);
  await expect.poll(() => tilesOverlap(page)).toBe(false);
  await room.locator("[data-location-settings]").click();
  await page.locator('#editor input[name="name"]').fill("Small lounge");
  await page.locator('#editor').getByRole("button", { name: /^Save/ }).click();
  await expect(room.locator(".card-name")).toHaveText("Small lounge");
  expect(await savedSize(page, "room-0")).toEqual(size);
  await page.reload();
  await expect.poll(async () => (await room.boundingBox()).width).toBeLessThan(before.width - 100);
  await page.getByRole("button", { name: "Reset layout" }).click();
  await expect.poll(() => savedSize(page, "room-0")).toBeUndefined();
  await expect(page.getByRole("button", { name: "Reset layout" })).toBeHidden();
});

test("the corner of a resized room stays with the pointer at every size", async ({ page }) => {
  await open(page);
  const room = tile(page, "room-0"), before = await room.boundingBox(), unit = (before.width + 14) / 3;
  await room.hover();
  const [x, y] = await middle(room.locator("[data-room-resize]"));
  const change = async (offset) => {
    await page.mouse.move(x + offset * unit, y);
    await page.waitForTimeout(250);
    return ((await room.boundingBox()).width - before.width) / unit;
  };
  await page.mouse.move(x, y);
  await page.mouse.down();
  let last = 0;
  for (const offset of [-0.1, -0.2, -0.3, -0.4, -0.5, -0.6, -0.7, -0.8, -0.9, -1, -1.1, -1.2, -1.3]) {
    const now = await change(offset);
    // Pulling sideways leaves the height alone.
    expect(Math.abs((await room.boundingBox()).height - before.height)).toBeLessThan(2);
    // Always moving, never a jump, never far from the pointer.
    expect(now).toBeLessThan(last - 0.02);
    expect(now).toBeGreaterThan(last - 0.2);
    expect(Math.abs(now - offset)).toBeLessThan(0.05);
    last = now;
  }
  // Close to a size, the room shows that it has arrived.
  await change(-0.99);
  await expect(room).toHaveClass(/is-snapped/);
  await page.mouse.up();
  await expect.poll(async () => (await savedSize(page, "room-0"))?.w).toBe(2);
  await expect.poll(async () => Math.abs((await room.boundingBox()).width - before.width + unit)).toBeLessThan(2);
  await expect(page.locator(".resize-badge, .at-widest, .at-tallest")).toHaveCount(0);
});

for (const viewport of [{ width: 2560, height: 1359 }, { width: 1100, height: 760 }]) test(`every corner stays with the pointer in a ${viewport.width} px window`, async ({ page }) => {
  await page.setViewportSize(viewport);
  const state = inventory();
  state.locations[0].size = { w: 4, h: 3, columns: 9 };
  await open(page, state);
  for (let n = 0; n < names.length; n++) {
    const room = tile(page, `room-${n}`);
    await page.evaluate(() => scrollTo(0, 0));
    await room.hover();
    const start = await room.boundingBox(), [x, y] = await middle(room.locator("[data-room-resize]"));
    if (y > viewport.height - 45) continue;
    const unit = await page.locator(".bento").evaluate((bento) => {
      const style = getComputedStyle(bento);
      return [parseFloat(style.gridTemplateColumns) + 14, parseFloat(style.gridAutoRows.match(/[\d.]+px/)[0]) + 14];
    });
    await page.mouse.move(x, y);
    await page.mouse.down();
    // Up and left to the smallest size, and part of the way back.
    for (const part of [0.2, 0.4, 0.6, 0.8, 1, 0.7, 0.3]) {
      const dx = -(start.width + 14 - unit[0]) * part, dy = -(start.height + 14 - unit[1]) * part;
      await page.mouse.move(x + dx, y + dy, { steps: 4 });
      await page.waitForTimeout(180);
      const now = await room.boundingBox(), note = `room ${n} at ${part}`;
      expect(Math.abs(now.x + now.width - start.x - start.width - dx), `${note}, across`).toBeLessThan(unit[0] * 0.13);
      expect(Math.abs(now.y + now.height - start.y - start.height - dy), `${note}, down`).toBeLessThan(unit[1] * 0.13);
      expect(Math.abs(now.x - start.x) + Math.abs(now.y - start.y), `${note}, moved`).toBeLessThan(2);
    }
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await page.waitForTimeout(400);
  }
});

const corner = (room) => room.evaluate((entry) => { const box = entry.getBoundingClientRect(); return [box.right, box.bottom]; });
test("pushing at the bottom of the window reaches the last size, and pulling back or letting go never jumps", async ({ page }) => {
  await page.setViewportSize({ width: 2560, height: 1359 });
  await open(page);
  const badge = page.locator(".resize-badge");
  const low = tile(page, "room-0");
  await low.hover();
  const [x, y] = await middle(low.locator("[data-room-resize]"));
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, 1356, { steps: 10 });
  await expect(badge).toContainText("6 tall (max)");
  await expect(low).toHaveClass(/at-tallest/);
  for (const to of [1100, 800, 600]) {
    await page.mouse.move(x, to, { steps: 15 });
    await page.waitForTimeout(250);
    expect(Math.abs((await corner(low))[1] - to), `bottom at ${to}`).toBeLessThan(55);
  }
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => [document.body.style.minHeight, scrollY])).toEqual(["", 0]);

  // Letting go of a room that has outgrown the window leaves the page where it is.
  await low.hover();
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, 1356, { steps: 10 });
  await expect(low).toHaveClass(/at-tallest/);
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    window.tops = [];
    (function sample() { tops.push(document.querySelector('[data-tile="room-0"]').getBoundingClientRect().top); if (tops.length < 60) requestAnimationFrame(sample); })();
  });
  await page.mouse.up();
  await expect.poll(async () => (await savedSize(page, "room-0"))?.h).toBe(6);
  await expect.poll(() => page.evaluate(() => tops.length)).toBe(60);
  expect(await page.evaluate(() => Math.max(...tops) - Math.min(...tops))).toBeLessThan(3);
  expect(await page.evaluate(() => [document.body.style.minHeight, scrollY > 200])).toEqual(["", true]);
});

test("pushing at the side of the window reaches the last size, and pulling back keeps the corner at the pointer", async ({ page }) => {
  await page.setViewportSize({ width: 2560, height: 1359 });
  await open(page);
  const badge = page.locator(".resize-badge");
  const last = page.locator(`[data-tile="${await page.locator("[data-tile]").evaluateAll((tiles) => tiles.sort((a, b) => b.offsetLeft + b.offsetWidth - a.offsetLeft - a.offsetWidth || a.offsetTop - b.offsetTop)[0].dataset.tile)}"]`);
  await last.hover();
  const [x, y] = await middle(last.locator("[data-room-resize]"));
  const wide = (await last.boundingBox()).width;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(2558, y, { steps: 5 });
  await expect.poll(async () => (await last.boundingBox()).width).toBeGreaterThan(wide + 250);
  for (const to of [2400, 2300, 2150]) {
    await page.mouse.move(to, y, { steps: 10 });
    await page.waitForTimeout(250);
    expect(Math.abs((await corner(last))[0] - to), `right side at ${to}`).toBeLessThan(55);
  }
  await page.mouse.move(2558, y, { steps: 10 });
  await expect(badge).toContainText("9 wide (max)", { timeout: 9000 });
  await expect(last).toHaveClass(/at-widest/);
  await page.mouse.up();
  await expect.poll(() => tilesOverlap(page)).toBe(false);
});

test("the window's edges stop having an effect at the smallest size and after a short push", async ({ page }) => {
  const state = inventory();
  for (let n = 5; n < 30; n++) state.locations.push({ id: `room-${n}`, parentId: null, name: `Room ${n}`, description: "", color: "sage" });
  await open(page, state);
  // Held at the top with nothing left to shrink, the page stays.
  await page.evaluate(() => scrollTo(0, 500));
  const id = await page.locator("[data-tile]").evaluateAll((tiles) => tiles.find((entry) => { const box = entry.getBoundingClientRect(); return box.top > 250 && box.bottom < 800 && box.height < 260; }).dataset.tile);
  await tile(page, id).hover();
  let [x, y] = await middle(tile(page, id).locator("[data-room-resize]"));
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, 10, { steps: 10 });
  const top = await page.evaluate(() => scrollY);
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => scrollY)).toBe(top);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await page.waitForTimeout(400);
  // A push too short for the next size leaves nothing behind.
  const last = await page.locator("[data-tile]").evaluateAll((tiles) => tiles.find((entry) => { const box = entry.getBoundingClientRect(); return box.right > innerWidth - 60 && box.top > 150 && box.bottom < 800; }).dataset.tile);
  const wide = (await tile(page, last).boundingBox()).width;
  await tile(page, last).hover();
  [x, y] = await middle(tile(page, last).locator("[data-room-resize]"));
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(1597, y);
  await page.waitForTimeout(90);
  await page.mouse.move(x, y);
  await page.waitForTimeout(400);
  expect(Math.abs((await tile(page, last).boundingBox()).width - wide)).toBeLessThan(9);
  await page.keyboard.press("Escape");
  await page.mouse.up();
});

test("the last size says so and stops the room", async ({ page }) => {
  await open(page);
  const room = tile(page, "room-0"), badge = page.locator(".resize-badge"), before = await room.boundingBox();
  const columns = await page.locator(".bento").evaluate((entry) => Number(entry.style.gridTemplateColumns.match(/\d+/)[0]));
  await room.hover();
  const [x, y] = await middle(room.locator("[data-room-resize]"));
  const width = async (left) => {
    await page.mouse.move(left, y, { steps: 6 });
    await page.waitForTimeout(400);
    return (await room.boundingBox()).width;
  };
  await page.mouse.move(x, y);
  await page.mouse.down();
  await width(x - 20);
  await expect(badge).toHaveText(/^3 wide · 2 tall/);
  await expect(room).not.toHaveClass(/at-widest/);
  const full = (before.width + 14) / 3 * columns - 14;
  expect(Math.abs(await width(1597) - full)).toBeLessThan(9);
  await expect(badge).toContainText(`${columns} wide (max)`);
  await expect(room).toHaveClass(/at-widest/);
  const least = (before.width + 14) / 3 - 14;
  expect(Math.abs(await width(20) - least)).toBeLessThan(9);
  await expect(badge).toContainText("1 wide (min)");
  await expect(badge).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(page.locator(".resize-badge, .at-widest, .at-tallest")).toHaveCount(0);
});

test("a room in the last column can be widened, by pushing at the edge of the window", async ({ page }) => {
  await open(page);
  // The room whose corner is furthest right.
  const id = await page.locator("[data-tile]").evaluateAll((tiles) => tiles.sort((a, b) => b.offsetLeft + b.offsetWidth - a.offsetLeft - a.offsetWidth || a.offsetTop - b.offsetTop)[0].dataset.tile);
  const room = tile(page, id), badge = page.locator(".resize-badge");
  await room.hover();
  const [x, y] = await middle(room.locator("[data-room-resize]"));
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 10, y, { steps: 3 });
  await expect(badge).toContainText("1 wide (min)");
  // Resting next to the edge does nothing. Pushing at it does.
  await page.waitForTimeout(700);
  await expect(badge).toContainText("1 wide (min)");
  await page.mouse.move(1598, y);
  await expect(badge).toContainText(/[2-9] wide/);
  await page.mouse.move(1580, y);
  await page.waitForTimeout(500);
  const held = await page.locator(".resize-slot").boundingBox(), w = Number((await badge.textContent())[0]);
  await page.mouse.up();
  await expect.poll(async () => (await savedSize(page, id))?.w).toBe(w);
  await expect.poll(async () => Math.abs((await room.boundingBox()).x - held.x)).toBeLessThan(2);
  const final = await room.boundingBox();
  expect(Math.abs(final.width - held.width)).toBeLessThan(15);
  expect(Math.abs(final.x - held.x)).toBeLessThan(2);
  await expect.poll(() => tilesOverlap(page)).toBe(false);
});

for (const id of ["room-0", "room-2", "room-4"]) test(`${id} lands in the place that was marked for it`, async ({ page }) => {
  await open(page);
  const room = tile(page, id);
  // Places only count once no room is on its way any more.
  const settled = () => expect.poll(() => page.evaluate(() => document.getAnimations().filter(({ id, playState }) => id === "tile-move" && playState !== "finished").length)).toBe(0);
  const [right, bottom] = await room.evaluate((entry) => [entry.offsetLeft + entry.offsetWidth, entry.offsetTop + entry.offsetHeight]);
  for (const [dx, dy] of [[0, 1], [-1, 0], [0, -1], [1, 1]]) {
    await room.hover();
    const [x, y] = await middle(room.locator("[data-room-resize]"));
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(Math.min(1590, x + dx * 400), Math.min(890, y + dy * 400), { steps: 10 });
    await page.waitForTimeout(900);
    await settled();
    // The marked slot is the final place of the room itself.
    const box = (selector) => page.locator(selector).evaluateAll((tiles) => tiles.flatMap((entry) => [entry.offsetLeft, entry.offsetTop, entry.offsetWidth, entry.offsetHeight]));
    const held = await box(".resize-slot");
    await page.mouse.up();
    await expect(page.locator(".resize-slot, .is-resizing")).toHaveCount(0);
    await page.waitForTimeout(400);
    await settled();
    const final = await box(`[data-tile="${id}"]`);
    held.forEach((value, n) => expect(Math.abs(value - final[n]), `${dx},${dy}: ${held} then ${final}`).toBeLessThan(2));
    if (await page.getByRole("button", { name: "Reset layout" }).isVisible()) await page.getByRole("button", { name: "Reset layout" }).click();
    await page.evaluate(() => scrollTo(0, 0));
    await expect.poll(() => room.evaluate((entry) => [entry.offsetLeft + entry.offsetWidth, entry.offsetTop + entry.offsetHeight])).toEqual([right, bottom]);
  }
});

test("rooms next to a resized one move along with the hand, and the rest stay put", async ({ page }) => {
  await open(page);
  const rooms = () => page.locator("[data-tile]").evaluateAll((tiles) => Object.fromEntries(tiles.map((entry) => {
    const { left, top, right, bottom } = entry.getBoundingClientRect();
    return [entry.dataset.tile, { left, top, right, bottom }];
  })));
  const start = await rooms(), room = tile(page, "room-0"), unit = (start["room-0"].right - start["room-0"].left + 14) / 3;
  const beside = Object.keys(start).filter((id) => Math.abs(start[id].left - start["room-0"].right - 14) < 2);
  const others = Object.keys(start).filter((id) => id !== "room-0" && !beside.includes(id));
  expect(beside.length).toBeGreaterThan(0);
  expect(others.length).toBeGreaterThan(0);
  await room.hover();
  const [x, y] = await middle(room.locator("[data-room-resize]"));
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (const part of [-0.2, -0.5, -0.8, -1.3, -0.6, -0.1]) {
    await page.mouse.move(x + part * unit, y, { steps: 4 });
    await page.waitForTimeout(250);
    const now = await rooms();
    // Their shared side follows, with the same gap at every moment.
    for (const id of beside) {
      expect(Math.abs(now[id].left - now["room-0"].right - 14), `${id} at ${part}`).toBeLessThan(2);
      expect(Math.abs(now[id].right - start[id].right), `${id} at ${part}`).toBeLessThan(2);
    }
    for (const id of others) for (const side in start[id]) expect(Math.abs(now[id][side] - start[id][side]), `${id} at ${part}`).toBeLessThan(2);
  }
  // Letting go, they go straight back from where they are.
  await page.mouse.move(x - 0.8 * unit, y);
  await page.waitForTimeout(250);
  await page.evaluate(() => {
    const places = () => [...document.querySelectorAll("[data-tile]")].map((entry) => { const { left, top } = entry.getBoundingClientRect(); return [left, top]; });
    window.least = window.first = places();
    (function sample() { window.least = places().map(([x, y], n) => [Math.min(x, least[n][0]), Math.min(y, least[n][1])]); requestAnimationFrame(sample); })();
  });
  await page.keyboard.press("Escape");
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => Math.max(...least.flatMap((place, n) => place.map((value, side) => first[n][side] - value))))).toBeLessThan(2);
  await page.mouse.up();
  await expect.poll(async () => { const now = await rooms(); return Math.max(...Object.keys(start).flatMap((id) => Object.keys(start[id]).map((side) => Math.abs(now[id][side] - start[id][side])))); }).toBeLessThan(2);
  await expect(page.locator(".is-flowing, .board-model, .resize-slot")).toHaveCount(0);
});

test("pictures and words hold still while a room is pulled, and settle once it is let go", async ({ page }) => {
  await open(page);
  // The scale of each drawing, and where the name is in its tile. A drawing starts to
  // follow its room, slowly, once that is about half or twice as large.
  const looks = () => page.locator("[data-tile]").evaluateAll((tiles) => tiles.map((entry) => {
    const box = entry.getBoundingClientRect(), name = entry.querySelector(".card-name").getBoundingClientRect();
    return [entry.querySelector(".card-image svg").getScreenCTM().a, name.left - box.left, name.width];
  }));
  const room = tile(page, "room-0"), start = await looks(), unit = ((await room.boundingBox()).width + 14) / 3;
  await room.hover();
  const [x, y] = await middle(room.locator("[data-room-resize]"));
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (const part of [-0.3, -0.6, -1, -1.4, -0.5]) {
    await page.mouse.move(x + part * unit, y, { steps: 4 });
    await page.waitForTimeout(150);
    for (const [n, [scale, left, width]] of (await looks()).entries()) {
      expect(Math.abs(scale / start[n][0] - 1), `scale of ${n} at ${part}`).toBeLessThan(part < -1 ? 0.05 : 0.02);
      expect(Math.abs(left - start[n][1]) + Math.abs(width - start[n][2]), `name of ${n} at ${part}`).toBeLessThan(1.5);
    }
  }
  await page.mouse.move(x - unit, y, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await savedSize(page, "room-0"))?.w).toBe(2);
  await expect(page.locator(".is-gliding, .is-flowing, .board-model")).toHaveCount(0);
});

test("a small room pulled very large stays filled by its drawing, and rooms that only move keep their size", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1200 });
  await open(page);
  const room = tile(page, "room-0");
  await room.hover();
  const [x, y] = await middle(room.locator("[data-room-resize]")), unit = ((await room.boundingBox()).width + 14) / 3;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 2 * unit, y, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await savedSize(page, "room-0"))?.w).toBe(1);
  await expect(page.locator(".is-gliding, .is-flowing, .board-model")).toHaveCount(0);

  await room.hover();
  const [a, b] = await middle(room.locator("[data-room-resize]"));
  const sizes = () => page.locator("[data-tile]").evaluateAll((tiles) => tiles.map((entry) => [entry.getBoundingClientRect().width, entry.getBoundingClientRect().height]));
  const start = await sizes();
  await page.mouse.move(a, b);
  await page.mouse.down();
  let last = 0;
  for (let n = 1; n <= 12; n++) {
    await page.mouse.move(a + n * 100, b + n * 45);
    await page.waitForTimeout(60);
    const { scale, spare, width, picture } = await room.evaluate((entry) => {
      const svg = entry.querySelector(".card-image svg"), box = svg.getBoundingClientRect(), scale = svg.getScreenCTM().a;
      const [edge, side] = svg.style.clipPath.match(/-?[\d.]+px/g).map(parseFloat);
      return { scale, spare: Math.min(edge, side), width: entry.getBoundingClientRect().width, picture: box.width - 2 * side * scale };
    });
    // The clip is inside the drawing, and shows all of the picture's place.
    expect(spare).toBeGreaterThanOrEqual(0);
    expect(picture).toBeGreaterThan(width - 24);
    // It grows with the room, and never back.
    expect(scale).toBeGreaterThan(last * 0.999);
    last = scale;
    // A room is changing size, or has the size that it had, give or take its rounding.
    for (const [i, [w, h]] of (await sizes()).entries()) if (i && Math.abs(w - start[i][0]) < 1 && Math.abs(h - start[i][1]) < 1) {
      expect(Math.abs(w - start[i][0]) + Math.abs(h - start[i][1]), `room ${i}`).toBeLessThan(0.6);
    }
  }
  expect(last).toBeGreaterThan(1.5);
  await page.mouse.up();
  await expect(page.locator(".is-gliding, .is-flowing, .board-model")).toHaveCount(0);
});

test("a room that has to leave is squeezed until it goes, and never lies across another one", async ({ page }) => {
  const state = inventory();
  state.locations = [...Array(9)].map((_, n) => ({ ...state.locations[n % 5], id: `room-${n}`, name: `Room ${n}` }));
  state.items = [];
  await open(page, state);
  const boxes = () => page.locator("[data-tile]").evaluateAll((tiles) => tiles.map((entry) => { const { left, top, right, bottom } = entry.getBoundingClientRect(); return { left, top, right, bottom }; }));
  const covered = (all) => Math.max(...all.flatMap((a, n) => all.slice(n + 1).map((b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 ? Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) : 0)));
  const room = tile(page, "room-0"), { width } = await room.boundingBox();
  // Their pictures are cut off on the way, but do not zoom out.
  const scales = () => page.locator("[data-tile] .card-image svg").evaluateAll((all) => all.map((svg) => svg.getScreenCTM().a)), first = await scales();
  await room.hover();
  const [x, y] = await middle(room.locator("[data-room-resize]"));
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (const [across, down] of [[0.15, 0], [0.4, 0], [0.7, 0], [1, 0], [0.45, 60], [0.2, 100], [0, 0]]) {
    await page.mouse.move(x + across * width, y + down, { steps: 5 });
    await page.waitForTimeout(500);
    expect(covered(await boxes()), `at ${across}, ${down}`).toBeLessThan(3);
    (await scales()).forEach((scale, n) => n && expect(scale / first[n], `scale of ${n} at ${across}, ${down}`).toBeGreaterThan(0.98));
  }
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(page.locator(".is-gliding, .is-flowing, .board-model")).toHaveCount(0);
});

for (const reducedMotion of ["no-preference", "reduce"])
  test(`rooms that make way never cover each other, with ${reducedMotion === "reduce" ? "reduced" : "full"} motion`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await page.setViewportSize({ width: 1280, height: 720 });
    const state = inventory();
    state.locations = [...Array(9)].map((_, n) => ({ ...state.locations[n % 5], id: `room-${n}`, name: `Room ${n}` }));
    state.items = [];
    await open(page, state);
    const overlap = () => page.locator("[data-tile]").evaluateAll((tiles) => {
      const all = tiles.map((entry) => entry.getBoundingClientRect());
      return Math.max(...all.flatMap((a, n) => all.slice(n + 1).map((b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 ? Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) : 0)));
    });
    const room = tile(page, "room-0");
    await room.hover();
    const [x, y] = await middle(room.locator("[data-room-resize]"));
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (const [across, down] of [[60, 0], [130, 0], [-150, -234], [-60, -120]]) {
      await page.mouse.move(x + across, y + down, { steps: 6 });
      await page.waitForTimeout(900);
      expect(await overlap(), `at ${across}, ${down}`).toBeLessThan(3);
    }
    await page.keyboard.press("Escape");
    await page.mouse.up();
  });

test("rooms go where they are dropped, and corners follow the hand, when a long name makes a row taller", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const state = inventory();
  state.locations = [...Array(9)].map((_, n) => ({ ...state.locations[n % 5], id: `room-${n}`, name: `Room ${n}` }));
  state.locations[0].name = "A room with a name that is so long that it needs a good many lines to fit into a tile of this size, whatever happens to be beside it";
  state.locations[0].description = "";
  state.items = [];
  const size = (x, y) => ({ w: 1, h: 1, columns: 4, x, y, turn: 1 });
  state.locations.forEach((room, n) => { room.size = size(n % 4, Math.floor(n / 4)); });
  await open(page, state);
  const boxes = await Promise.all([1, 5].map((n) => tile(page, `room-${n}`).boundingBox()));
  const taller = boxes[1].y - boxes[0].y - 14;
  expect(taller).toBeGreaterThan(boxes[1].height + 30);
  // The lower end of a room in the tall row still counts as that room.
  const from = await tile(page, "room-3").locator(".card-name").boundingBox();
  await page.mouse.move(from.x + 10, from.y + 10);
  await page.mouse.down();
  await page.mouse.move(from.x - 20, from.y + 10, { steps: 3 });
  await page.mouse.move(boxes[0].x + boxes[0].width / 2, boxes[0].y + taller - 12, { steps: 12 });
  await page.waitForTimeout(150);
  await page.mouse.up();
  await expect.poll(async () => { const { x, y } = await savedSize(page, "room-3"); return [x, y]; }).toEqual([1, 0]);
  await expect(page.locator(".room-drag-copy")).toHaveCount(0);
  await page.waitForTimeout(400);
  // Pulled up from below, and down from the tall row.
  const room = tile(page, "room-3"), before = await room.boundingBox();
  await room.hover();
  const [x, y] = await middle(room.locator("[data-room-resize]"));
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (const down of [60, 120, 180, 234]) {
    await page.mouse.move(x, y + down, { steps: 4 });
    await page.waitForTimeout(150);
    const now = await room.boundingBox();
    expect(Math.abs(now.y + now.height - before.y - before.height - down), `at ${down}`).toBeLessThan(12);
  }
  await page.keyboard.press("Escape");
  await page.mouse.up();
});

test("the corner of a room can be taken hold of again while others still pass it", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const state = inventory();
  state.locations = [...Array(9)].map((_, n) => ({ ...state.locations[n % 5], id: `room-${n}`, name: `Room ${n}` }));
  state.items = [];
  await open(page, state);
  const room = tile(page, "room-0");
  await room.hover();
  const [x, y] = await middle(room.locator("[data-room-resize]"));
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 302, y, { steps: 4 });
  await page.waitForTimeout(35);
  await page.mouse.up();
  for (let n = 0; n < 5; n++) {
    await page.waitForTimeout(25);
    expect(await page.evaluate(([left, top]) => document.elementFromPoint(left, top).closest("[data-tile]")?.dataset.tile, [x + 290, y - 12])).toBe("room-0");
  }
  await expect(page.locator(".is-front, .is-gliding, .is-flowing")).toHaveCount(0);
});

// Records where every room is, each frame.
const record = (page) => page.evaluate(() => {
  window.frames = [];
  (function sample() {
    window.frames.push(Object.fromEntries([...document.querySelectorAll(".bento > [data-tile]")].map((entry) => {
      const { left, top, right, bottom } = entry.getBoundingClientRect();
      return [entry.dataset.tile, [left, top, right, bottom]];
    })));
    requestAnimationFrame(sample);
  })();
});
const nineRooms = () => {
  const state = inventory();
  state.locations = [...Array(9)].map((_, n) => ({ ...state.locations[n % 5], id: `room-${n}`, name: `Room ${n}` }));
  state.items = [];
  return state;
};

test("a neighbour keeps up with the hand in every frame of a pull", async ({ page }) => {
  await page.setViewportSize({ width: 1692, height: 900 });
  await open(page, nineRooms());
  const room = tile(page, "room-0");
  await room.hover();
  const [x, y] = await middle(room.locator("[data-room-resize]"));
  await page.mouse.move(x, y);
  await page.mouse.down();
  await record(page);
  for (let n = 1; n <= 18; n++) { await page.mouse.move(x + 150 * n / 18, y); await page.waitForTimeout(12); }
  await page.waitForTimeout(200);
  const frames = await page.evaluate(() => window.frames);
  expect(frames.at(-1)["room-0"][2]).toBeGreaterThan(frames[0]["room-0"][2] + 140);
  for (const { "room-0": held, ...others } of frames) for (const [id, [left, top, right, bottom]] of Object.entries(others)) {
    const across = Math.min(held[2], right) - Math.max(held[0], left), down = Math.min(held[3], bottom) - Math.max(held[1], top);
    expect(Math.min(across, down), id).toBeLessThan(2);
  }
  await page.keyboard.press("Escape");
  await page.mouse.up();
});

test("a room that is still on its way does not jump when the next resize begins", async ({ page }) => {
  await page.setViewportSize({ width: 1692, height: 900 });
  await open(page, nineRooms());
  const room = tile(page, "room-0");
  await room.hover();
  const [x, y] = await middle(room.locator("[data-room-resize]"));
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 302, y, { steps: 4 });
  await page.waitForTimeout(35);
  await page.mouse.up();
  await page.waitForTimeout(80);
  await record(page);
  await page.mouse.down();
  await page.mouse.move(x + 292, y);
  await page.waitForTimeout(400);
  const heights = (await page.evaluate(() => window.frames)).map(({ "room-1": [, top, , bottom] }) => bottom - top);
  // It is made smaller bit by bit.
  heights.slice(1).forEach((height, n) => expect(Math.abs(height - heights[n]), `frame ${n + 1}`).toBeLessThan(110));
  await page.keyboard.press("Escape");
  await page.mouse.up();
});

test("letting go of a quick diagonal pull never makes the room smaller on its way", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await open(page, nineRooms());
  const room = tile(page, "room-0"), { height } = await room.boundingBox();
  await room.hover();
  const [x, y] = await middle(room.locator("[data-room-resize]"));
  await page.mouse.move(x, y);
  await page.mouse.down();
  await record(page);
  await page.mouse.move(x + 90, y - 160, { steps: 5 });
  await page.mouse.move(x + 100, y - 261);
  await page.mouse.up();
  await page.waitForTimeout(700);
  // The smallest size gives by up to 8 px.
  const least = Math.min(...(await page.evaluate(() => window.frames)).map(({ "room-0": [, top, , bottom] }) => bottom - top));
  expect(least).toBeGreaterThan(Math.min(height, (await room.boundingBox()).height) - 10);
});

test("a quick pull and release goes straight to the new size, and never the other way", async ({ page }) => {
  const state = inventory();
  state.locations = state.locations.filter(({ id }) => !["room-3", "room-4"].includes(id));
  await open(page, state);
  const room = tile(page, "room-0"), { width } = await room.boundingBox();
  await room.hover();
  const [x, y] = await middle(room.locator("[data-room-resize]"));
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.evaluate(() => {
    window.widths = [];
    (function sample() { window.widths.push(document.querySelector('[data-tile="room-0"]').getBoundingClientRect().width); requestAnimationFrame(sample); })();
  });
  for (const part of [0.2, 0.45, 0.66]) await page.mouse.move(x - part * width, y);
  await page.mouse.up();
  await expect.poll(async () => (await savedSize(page, "room-0"))?.w).toBeGreaterThan(0);
  await expect(page.locator(".is-gliding, .is-flowing, .board-model")).toHaveCount(0);
  const widths = await page.evaluate(() => window.widths);
  expect(widths.at(-1)).toBeLessThan(width * 0.8);
  widths.slice(1).forEach((value, n) => expect(value, `frame ${n + 1}`).toBeLessThanOrEqual(widths[n] + 1.5));
});

test("an empty room beside its words keeps its picture while it is made narrow", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const state = inventory(), size = (x, y, w) => ({ w, h: 1, columns: 4, x, y, turn: 1 });
  [[0, 0, 1], [1, 0, 2], [3, 0, 1], [0, 1, 2], [2, 1, 2]].forEach((place, n) => { state.locations[n].size = size(...place); });
  await open(page, state);
  const room = tile(page, "room-1");
  await expect(room).toHaveClass(/is-wide/);
  const { width } = await room.boundingBox();
  await room.hover();
  const [x, y] = await middle(room.locator("[data-room-resize]"));
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (const part of [0.2, 0.4, 0.5]) {
    await page.mouse.move(x - part * width, y, { steps: 5 });
    await page.waitForTimeout(200);
    const picture = await room.locator(".card-image svg").evaluate((svg) => svg.getBoundingClientRect().width - 2 * parseFloat(svg.style.clipPath.match(/-?[\d.]+px/g)[1]) * svg.getScreenCTM().a);
    expect(picture, `at ${part}`).toBeGreaterThan(200);
  }
  await page.mouse.up();
  await expect.poll(async () => (await savedSize(page, "room-1")).w).toBe(1);
});

test("a room pulled taller never shrinks on the way", async ({ page }) => {
  await open(page);
  const room = tile(page, "room-0");
  await room.hover();
  const [x, y] = await middle(room.locator("[data-room-resize]"));
  await page.mouse.move(x, y);
  await page.mouse.down();
  let last = (await room.boundingBox()).height;
  const first = last;
  for (let n = 1; n <= 16; n++) {
    await page.mouse.move(x, y + Math.min(110, n * 10));
    await page.waitForTimeout(60);
    const { height } = await room.boundingBox();
    expect(height).toBeGreaterThan(last - 2);
    last = height;
  }
  // Near the bottom of the window the page scrolls and keeps pulling.
  await expect.poll(async () => (await room.boundingBox()).height).toBeGreaterThan(first + 200);
  await page.mouse.up();
  await expect.poll(async () => (await savedSize(page, "room-0"))?.h).toBeGreaterThan(2);
  await expect.poll(() => tilesOverlap(page)).toBe(false);
});

test("double-clicking the corner gives one room its automatic size again", async ({ page }) => {
  const state = inventory();
  state.locations[1].size = { w: 1, h: 1, columns: 5 };
  await open(page, state);
  await tile(page, "room-1").hover();
  await tile(page, "room-1").locator("[data-room-resize]").dblclick();
  await expect.poll(() => savedSize(page, "room-1")).toBeUndefined();
});

test("the arrow keys move and resize a room and keep the focus", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Move Kitchen" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => shown(page)).toEqual(["Living room", "Garage", "Kitchen", "Bedroom", "Bathroom"]);
  await expect(page.getByRole("button", { name: "Move Kitchen" })).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect.poll(() => saved(page)).toEqual(names);
  const corner = page.getByRole("button", { name: "Resize Kitchen" });
  await corner.focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => savedSize(page, "room-1")).toBeTruthy();
  await expect(corner).toBeFocused();
  await expect(page.locator("[data-board-status]")).toContainText("Kitchen is now");
});

test("a move that cannot be saved goes back and says why", async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === "haven-inventory") throw new DOMException("full", "QuotaExceededError");
      return original.call(this, key, value);
    };
  });
  await hold(page, "room-3", "room-0");
  await page.mouse.up();
  await expect(page.locator("#toast.visible.error")).toContainText("Browser storage may be full");
  await expect(page.locator(".is-held, .room-drag-copy")).toHaveCount(0);
  expect(await shown(page)).toEqual(names);
  const first = await tile(page, "room-0").evaluate((entry) => entry.style.gridColumnStart);
  expect(first).toBe("1");
});

test("Reset layout waits for a move that is still being saved, and then applies", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await open(page, placed(5));
  await expect(page.locator("[data-reset-sizes]")).toBeVisible();
  // Every save waits for as long as this holds its lock.
  await page.evaluate(() => new Promise((ready) => {
    const request = navigator.locks.request.bind(navigator.locks);
    window.saves = 0;
    const open = new Promise((resolve) => { window.letSavesGo = resolve; });
    navigator.locks.request = (...args) => { window.saves++; return open.then(() => request(...args)); };
    ready();
  }));
  const before = await savedSize(page, "room-1");
  await carry(page, "room-1", 3, 2);
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.saves)).toBeGreaterThan(0);
  await page.locator("[data-reset-sizes]").click();
  expect(await savedSize(page, "room-1")).toEqual(before);
  await page.evaluate(() => window.letSavesGo());
  await expect.poll(async () => Promise.all(names.map((_, n) => savedSize(page, `room-${n}`)))).toEqual(names.map(() => undefined));
  await expect(page.locator("[data-reset-sizes]")).toBeHidden();
  await expect(page.locator(".is-held, .room-drag-copy, .is-gliding, .is-flowing")).toHaveCount(0);
  await expect.poll(() => tilesOverlap(page)).toBe(false);
  expect(errors).toEqual([]);
});

test("long names and notes stay inside their rooms during and after a resize", async ({ page }) => {
  const state = inventory();
  for (const room of state.locations) if (!room.parentId) Object.assign(room, { name: `${room.name} with a remarkably long name that needs several lines`, description: "Everything that has no better place, sorted by season. ".repeat(4) });
  await open(page, state);
  // How far each picture, name and note reaches past the room that it is in.
  const past = () => page.locator("[data-tile]").evaluateAll((tiles) => Math.max(...tiles.flatMap((entry) => {
    const room = entry.getBoundingClientRect();
    return [...entry.querySelectorAll(".card-name, .card-note")].filter((words) => Number(getComputedStyle(words.closest(".card-title") || words).opacity) > 0.05)
      .map((words) => words.getBoundingClientRect()).filter(({ width }) => width).map((box) => Math.max(room.left - box.left, room.top - box.top, box.bottom - room.bottom));
  })));
  const room = tile(page, "room-0"), width = (await room.boundingBox()).width;
  expect(await past()).toBeLessThan(1);
  await room.hover();
  const [x, y] = await middle(room.locator("[data-room-resize]"));
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (const part of [0.2, 0.45, 0.65]) {
    await page.mouse.move(x - part * width, y, { steps: 5 });
    await page.waitForTimeout(120);
    expect(await past(), `at ${part}`).toBeLessThan(1);
  }
  await page.mouse.up();
  await expect(page.locator(".is-gliding, .is-flowing, .board-model")).toHaveCount(0);
  await expect.poll(async () => (await savedSize(page, "room-0"))?.w).toBe(1);
  expect(await past()).toBeLessThan(1);
  await expect.poll(() => tilesOverlap(page)).toBe(false);
});

test("a large room looks the same in the hand as in its place", async ({ page }) => {
  const state = placed(5);
  Object.assign(state.locations[0].size, { w: 3, h: 2 });
  for (let n = 1; n < 5; n++) Object.assign(state.locations[n].size, { x: 3 + (n - 1) % 2, y: Math.floor((n - 1) / 2) });
  await open(page, state);
  const look = (selector) => page.locator(selector).evaluate((entry) => {
    const box = entry.getBoundingClientRect(), scale = box.width / entry.offsetWidth;
    const at = (part) => { const own = entry.querySelector(part).getBoundingClientRect(); return [(own.left - box.left) / scale, (own.top - box.top) / scale, own.width / scale, own.height / scale].map(Math.round); };
    return { shape: ["is-wide", "is-large", "is-small"].filter((name) => entry.classList.contains(name)), picture: at(".card-image"), name: at(".card-name") };
  });
  const resting = await look('[data-tile="room-0"]');
  await carry(page, "room-0", 0, 1);
  await page.waitForTimeout(500);
  const held = await look(".room-drag-copy");
  expect(held.shape).toEqual(resting.shape);
  for (const part of ["picture", "name"]) held[part].forEach((value, n) => expect(Math.abs(value - resting[part][n]), `${part} ${n}`).toBeLessThanOrEqual(2));
  await page.mouse.up();
  await expect(page.locator(".room-drag-copy")).toHaveCount(0);
});

test("a container still drags onto another room", async ({ page }) => {
  await open(page);
  await page.locator('[data-drag-id="shelf"]').dragTo(tile(page, "room-2"));
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("haven-inventory")).locations.find((l) => l.id === "shelf").parentId)).toBe("room-2");
  expect(await saved(page)).toEqual(names);
});

test("rooms stay where they are while a search is on", async ({ page }) => {
  await open(page);
  await page.locator("#search").fill("lamp");
  await expect(tile(page, "room-0")).toHaveClass(/is-matched/);
  await tile(page, "room-0").hover();
  await expect(page.locator("[data-room-grip]").first()).toBeHidden();
  await hold(page, "room-0", "room-2");
  await expect(page.locator(".room-drag-copy")).toHaveCount(0);
  await page.mouse.up();
  expect(await saved(page)).toEqual(names);
});

for (const [width, height] of [[1920, 1080], [2560, 1440], [1280, 720]])
  test(`the rooms fill a ${width} by ${height} screen`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const state = inventory();
    state.locations = state.locations.filter((l) => !["room-3", "room-4"].includes(l.id));
    await open(page, state);
    const box = await page.locator(".bento-canvas").boundingBox();
    expect(box.width).toBeGreaterThan(width - 70);
    expect(box.y + box.height).toBeGreaterThan(height - 110);
    expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(0);
    await expect.poll(() => tilesOverlap(page)).toBe(false);
  });

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  // Sends real touch input, so the browser decides whether it scrolls the page.
  async function swipe(page, from, to, { hold: pause = 0 } = {}) {
    const session = await page.context().newCDPSession(page);
    const send = (type, points) => session.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y]) => ({ x, y })) });
    await send("touchStart", [from]);
    for (let n = 1; n <= 12; n++) {
      await send("touchMove", [[from[0] + (to[0] - from[0]) * n / 12, from[1] + (to[1] - from[1]) * n / 12]]);
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(pause);
    await send("touchEnd", []);
  }

  test("the grip moves a room", async ({ page }) => {
    await open(page);
    await expect(page.locator("[data-room-resize]").first()).toBeHidden();
    await swipe(page, await middle(tile(page, "room-0").locator("[data-room-grip]")), await middle(tile(page, "room-1")));
    await expect.poll(() => saved(page)).toEqual(["Kitchen", "Living room", "Garage", "Bedroom", "Bathroom"]);
    expect(await shown(page)).toEqual(["Kitchen", "Living room", "Garage", "Bedroom", "Bathroom"]);
  });

  test("a new order on the phone keeps the places on the computer", async ({ page }) => {
    await open(page, placed(9));
    const places = () => page.evaluate(() => Object.fromEntries(JSON.parse(localStorage.getItem("haven-inventory")).locations.map(({ id, size }) => [id, size])));
    const before = await places();
    await swipe(page, await middle(tile(page, "room-0").locator("[data-room-grip]")), await middle(tile(page, "room-1")));
    await expect.poll(async () => (await saved(page))[0]).toBe("Kitchen");
    expect(await places()).toEqual(before);
  });

  test("holding a room near the bottom scrolls the page", async ({ page }) => {
    await open(page);
    const from = await middle(tile(page, "room-0").locator("[data-room-grip]"));
    await swipe(page, from, [from[0], 835], { hold: 900 });
    expect(await page.evaluate(() => scrollY)).toBeGreaterThan(150);
    await expect.poll(async () => (await saved(page)).indexOf("Living room")).toBeGreaterThan(1);
  });

  for (const scrolls of [false, true])
    test(`a dropped room lands where it stays${scrolls ? " after scrolling" : ""}`, async ({ page }) => {
      await open(page);
      const from = await middle(tile(page, "room-0").locator("[data-room-grip]"));
      const to = scrolls ? [from[0], 835] : await middle(tile(page, "room-1"));
      await page.evaluate(() => {
        window.last = null;
        const look = () => {
          const copy = document.querySelector(".room-drag-copy");
          if (copy) {
            const { y, height } = copy.getBoundingClientRect();
            window.last = { y, height, corner: getComputedStyle(copy.querySelector(".card-resize")).display };
          } else if (window.last) {
            const { y, height } = document.querySelector('[data-tile="room-0"]').getBoundingClientRect();
            window.landed = { y, height };
            return;
          }
          requestAnimationFrame(look);
        };
        look();
      });
      await swipe(page, from, to, { hold: scrolls ? 700 : 0 });
      await expect.poll(() => page.evaluate(() => Boolean(window.landed))).toBe(true);
      const { last, landed } = await page.evaluate(() => ({ last: window.last, landed: window.landed }));
      expect(Math.abs(last.y - landed.y)).toBeLessThan(2.5);
      expect(Math.abs(last.height - landed.height)).toBeLessThan(2.5);
      expect(last.corner).toBe("none");
    });

  test("a tap works right after a cancelled drag", async ({ page }) => {
    await open(page);
    const session = await page.context().newCDPSession(page), [x, y] = await middle(tile(page, "room-0").locator("[data-room-grip]"));
    const send = (type, points) => session.send("Input.dispatchTouchEvent", { type, touchPoints: points });
    await send("touchStart", [{ x, y }]);
    for (let n = 1; n <= 6; n++) await send("touchMove", [{ x, y: y + n * 20 }]);
    await expect(page.locator(".room-drag-copy")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await send("touchCancel", []);
    await expect(page.locator(".room-drag-layer")).toHaveCount(0);
    await tile(page, "room-0").locator(".card-name").tap();
    await expect(page.locator("h1")).toHaveText("Living room");
  });

  test("a swipe over a tile scrolls and moves nothing", async ({ page }) => {
    await open(page);
    await swipe(page, [180, 600], [180, 250]);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(100);
    expect(await saved(page)).toEqual(names);
  });
});

test("a layout that is still being saved leaves a form that was opened meanwhile alone", async ({ page }) => {
  await open(page, placed(5));
  await page.evaluate(() => {
    const request = navigator.locks.request.bind(navigator.locks), gate = new Promise((resolve) => { window.letSavesGo = resolve; });
    window.saves = 0;
    navigator.locks.request = (...args) => { window.saves++; return gate.then(() => request(...args)); };
  });
  await carry(page, "room-1", 3, 2);
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.saves)).toBeGreaterThan(0);
  const before = await savedSize(page, "room-1");
  await page.locator(".dock").getByRole("button", { name: "Add" }).click();
  if (!await page.locator("#editor").isVisible()) await page.getByRole("button", { name: /room/i }).last().click();
  const name = page.locator('#editor [name="name"]');
  await name.fill("Attic");
  await page.evaluate(() => window.letSavesGo());
  await expect.poll(() => savedSize(page, "room-1")).not.toEqual(before);
  await page.waitForTimeout(300);
  await expect(name).toHaveValue("Attic");
  await page.locator('#editor [type="submit"]').click();
  await expect.poll(() => saved(page)).toContain("Attic");
  expect(await savedSize(page, "room-1")).not.toEqual(before);
});

test("the resize handle is easy to see once the mouse is over the room", async ({ page }) => {
  await open(page);
  await page.mouse.move(1, 1);
  const handle = tile(page, "room-0").locator("[data-room-resize]");
  await expect(handle).toHaveCSS("opacity", "0");
  await tile(page, "room-0").hover();
  await expect(handle).toHaveCSS("opacity", "1");
  // A gradient, not an svg: graphics cards draw the curve of an svg with visible steps.
  expect(await handle.evaluate((button) => getComputedStyle(button, "::after").backgroundImage)).toContain("radial-gradient");
});

test("the resize handle shows in high contrast and leaves the list below it to the mouse", async ({ page }) => {
  await open(page);
  const handle = tile(page, "room-0").locator("[data-room-resize]");
  await tile(page, "room-0").hover();
  const hits = await handle.evaluate((button) => {
    const { left, top } = button.getBoundingClientRect(), at = (x, y) => document.elementFromPoint(left + x, top + y) === button;
    return [at(13, 13), at(16, 16), at(26, 16), at(29, 4), at(4, 29)];
  });
  expect(hits).toEqual([false, true, true, true, true]);
  await page.emulateMedia({ forcedColors: "active" });
  expect(await handle.evaluate((button) => getComputedStyle(button, "::after").borderRightWidth)).toBe("3px");
});

test("a handle used with the keyboard stays in the window", async ({ page }) => {
  await open(page);
  const handle = tile(page, "room-0").locator("[data-room-resize]");
  await handle.focus();
  for (let n = 0; n < 4; n++) {
    const before = await savedSize(page, "room-0");
    await page.keyboard.press("ArrowDown");
    await expect.poll(() => savedSize(page, "room-0")).not.toEqual(before);
    await expect(handle).toBeFocused();
  }
  await expect.poll(async () => { const box = await handle.boundingBox(); return box.y > 0 && box.y + box.height < 900; }).toBe(true);
});

test("the height a keyboard resize needs does not stay on the page", async ({ page }) => {
  const state = inventory();
  state.locations = ["Living room", "Garage"].map((name, n) => ({ id: `room-${n}`, parentId: null, image: "living", name, description: "", color: "sage" }));
  state.items = [];
  const kept = () => page.evaluate(() => document.body.style.minHeight);
  await open(page, state);
  await tile(page, "room-0").locator("[data-room-resize]").focus();
  for (let n = 0; n < 3; n++) {
    const before = await savedSize(page, "room-0");
    await page.keyboard.press("ArrowDown");
    await expect.poll(() => savedSize(page, "room-0")).not.toEqual(before);
  }
  // Also when the room is opened while the board is still growing.
  await tile(page, "room-0").locator(".card-open").evaluate((button) => button.click());
  await expect(page.locator("main.studio")).toBeVisible();
  expect(await kept()).toBe("");
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThan(1400);
  await page.goBack();
  await tile(page, "room-0").locator("[data-room-resize]").focus();
  await page.keyboard.press("ArrowUp");
  await expect.poll(kept).toBe("");
});

test("rooms that are grabbed again on their way keep moving", async ({ page }) => {
  const state = inventory();
  state.locations = Array.from({ length: 9 }, (_, n) => ({ id: `room-${n}`, parentId: null, image: "living", name: `Room ${n}`, description: "", color: "sage" }));
  state.items = [];
  await open(page, state);
  await page.evaluate(() => {
    window.frames9 = [];
    (function watch() {
      const { left, top } = document.querySelector('[data-tile="room-1"]').getBoundingClientRect();
      window.frames9.push([left, top + scrollY, Boolean(document.querySelector(".is-resizing"))]);
      requestAnimationFrame(watch);
    })();
  });
  const handle = tile(page, "room-0").locator("[data-room-resize]");
  let [x, y] = await middle(handle);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 330, y + 240, { steps: 14 });
  await page.mouse.up();
  [x, y] = await handle.evaluate((node) => { const box = node.getBoundingClientRect(); return [box.x + box.width / 2, box.y + box.height / 2]; });
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 8, y + 8, { steps: 6 });
  await page.waitForTimeout(700);
  const steps = await page.evaluate(() => {
    const start = window.frames9.findLastIndex(([, , held], n, all) => held && !all[n - 1]?.[2]);
    return window.frames9.slice(start).map(([left, top], n, all) => n ? Math.hypot(left - all[n - 1][0], top - all[n - 1][1]) : 0);
  });
  await page.mouse.up();
  // Standing still for several frames and then going on is what looked like a hitch.
  let still = 0, hitch = 0;
  steps.forEach((step, n) => { still = step < 0.5 ? still + 1 : 0; if (still > 4 && Math.max(0, ...steps.slice(n + 1)) > 4) hitch++; });
  expect(hitch).toBe(0);
});

test("a pull in a large home leaves the rooms below a long name where they are", async ({ page }) => {
  const state = inventory();
  state.locations = Array.from({ length: 80 }, (_, n) => ({ id: `room-${n}`, parentId: null, image: "living", color: "sage", description: "",
    name: n === 40 ? "Downstairs storage for winter clothes, holiday decorations, extra bedding and old school supplies" : `Room ${n}` }));
  state.items = [];
  await open(page, state);
  const room = tile(page, "room-45"), handle = room.locator("[data-room-resize]"), top = async () => (await room.boundingBox()).y;
  await room.scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  const before = await top(), [x, y] = await middle(handle);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 30, y, { steps: 6 });
  await page.waitForTimeout(300);
  expect(Math.abs(await top() - before)).toBeLessThan(2);
  await page.keyboard.press("Escape");
  await page.mouse.up();
});
