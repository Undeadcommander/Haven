import test from "node:test";
import assert from "node:assert/strict";
import { arrangeRooms, boardColumns, closeRows, moveRoom, placeRoom, placeRooms, reorderRooms, resetRoomSizes, resizePlaces, resizeRoom, isSized, savedSize, MAX_ROOM_HEIGHT } from "../src/room-layout.js";
import { validState } from "../src/store.js";

const screens = [[1065, 470], [1160, 460], [1337, 640], [1817, 700], [2457, 1040], [717, 840], [3300, 1700]]
  .map(([width, height]) => ({ width, height, columns: boardColumns(width) }));
const rooms = (count, sizes = {}) => Array.from({ length: count }, (_, i) => ({ id: `r${i}`, ...(sizes[i] && { size: sizes[i] }) }));
function emptyCells({ places, rows }, columns) {
  const cells = new Set();
  for (const { x, y, w, h } of places) for (let row = y; row < y + h; row++) for (let column = x; column < x + w; column++) {
    assert.ok(column >= 0 && column < columns && row >= 0 && row < rows, "a room leaves the board");
    assert.ok(!cells.has(`${row}:${column}`), "rooms overlap");
    cells.add(`${row}:${column}`);
  }
  return rows * columns - cells.size;
}

test("automatic layouts never overlap or leave a gap on any screen", () => {
  for (const screen of screens) for (let count = 1; count <= 40; count++)
    assert.equal(emptyCells(arrangeRooms(rooms(count), screen), screen.columns), 0, `${count} rooms at ${screen.width}`);
});
test("rooms that fit on the screen fill its height without scrolling", () => {
  for (const screen of screens) for (let count = 1; count <= screen.columns; count++) {
    const { rows, rowHeight } = arrangeRooms(rooms(count), screen), used = rows * rowHeight + (rows - 1) * 14;
    assert.ok(used <= screen.height && used > screen.height - 20, `${count} rooms at ${screen.width}: ${used} of ${screen.height}`);
  }
});
test("a resized room keeps its size while the others close up around it", () => {
  for (const screen of screens.filter(({ columns }) => columns > 2)) for (let count = 2; count <= 12; count++)
    for (const resized of new Set([0, 1, count - 1])) for (const [w, h] of [[1, 1], [2, 1], [1, 2], [2, 2], [screen.columns, 1]]) {
      const layout = arrangeRooms(rooms(count, { [resized]: { w, h, columns: screen.columns } }), screen);
      assert.deepEqual([layout.places[resized].w, layout.places[resized].h], [w, h]);
      // Two rectangles cannot always fill the board.
      if (count > 2) assert.equal(emptyCells(layout, screen.columns), 0, `${count} rooms, ${resized} at ${w}x${h}, ${screen.columns} columns`);
    }
});
test("a room resized in place never moves, and every row keeps its height", () => {
  for (const screen of screens) for (const count of [1, 2, 5, 6, 9, 30]) for (const resized of new Set([0, 1, count - 1].filter((n) => n < count))) {
    const before = arrangeRooms(rooms(count), screen), from = before.places[resized];
    for (let w = 1; w <= screen.columns; w++) for (const h of [1, 2, 3, 6]) {
      const size = { w, h, columns: screen.columns, x: Math.min(from.x, screen.columns - w), y: from.y, turn: 1 }, layout = arrangeRooms(rooms(count, { [resized]: size }), screen);
      emptyCells(layout, screen.columns);
      assert.deepEqual(layout.places[resized], { x: Math.min(from.x, screen.columns - w), y: from.y, w, h });
      assert.equal(layout.rowHeight, before.rowHeight);
    }
  }
});
test("the room resized last keeps its place, and damaged places do no harm", () => {
  const screen = screens[4], list = rooms(3, { 0: { w: 2, h: 2, columns: screen.columns, x: 1, y: 0, turn: 1 } });
  list[2].size = { w: 2, h: 1, columns: screen.columns, x: 2, y: 1, turn: 2 };
  const { places } = arrangeRooms(list, screen);
  assert.deepEqual(places[2], { x: 2, y: 1, w: 2, h: 1 });
  assert.notDeepEqual([places[0].x, places[0].y], [1, 0]);
  const alone = [{ id: "low", size: { w: 1, h: 1, columns: screen.columns, x: 3, y: 9, turn: 1e300 } }];
  assert.ok(arrangeRooms(alone, screen).places[0].y <= 5);
  const deleted = rooms(3, { 1: { w: 1, h: 1, columns: screen.columns, x: 0, y: 200, turn: 1 } });
  assert.ok(arrangeRooms(deleted, screen).rows <= 8);
  assert.deepEqual(savedSize({ size: { w: 1, h: 1, columns: 4, x: -1, y: 1e9, turn: "a" } }, 4), { w: 1, h: 1 });
});
test("a room can go to any free place, and only the rooms it covers move", () => {
  for (const { columns } of screens) for (let round = 0; round < 60; round++) {
    // A made-up but valid board.
    let places = new Map();
    for (let n = 0; n < 2 + round % 9; n++) {
      const w = 1 + (round * 7 + n * 3) % Math.min(3, columns), h = 1 + (round + n) % 3;
      places = new Map([...placeRoom(new Map([...places, [`r${n}`, { x: 0, y: 90 + n * 4, w, h }]]), `r${n}`, { x: (round + n * 2) % (columns - w + 1), y: (round * n) % 4, w, h }, columns)]);
    }
    const moved = places.get("r1"), target = { ...moved, x: (round * 5) % (columns - moved.w + 1), y: round % 6 };
    const next = placeRoom(places, "r1", target, columns);
    assert.equal(next.size, places.size);
    assert.deepEqual([next.get("r1").x, next.get("r1").y], [target.x, target.y]);
    const list = [...next.values()], clash = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    list.forEach((a, n) => { assert.ok(a.x >= 0 && a.x + a.w <= columns && a.y >= 0); list.slice(n + 1).forEach((b) => assert.ok(!clash(a, b))); });
    for (const [id, place] of places) if (id !== "r1" && !clash(place, target)) assert.deepEqual([next.get(id).x, next.get(id).y], [place.x, place.y]);
  }
});
test("placed rooms are drawn exactly there, and listed as they are read", () => {
  const screen = screens[4], { columns } = screen, one = (x, y) => ({ x, y, w: 1, h: 1 });
  const places = new Map([["a", one(0, 0)], ["b", one(1, 0)], ["c", one(2, 0)]]);
  const state = { locations: ["a", "b", "c"].map((id) => ({ id, parentId: null })) };
  const next = placeRooms(state, placeRoom(places, "a", one(7, 2), columns));
  assert.deepEqual(next.locations.map(({ id }) => id), ["b", "c", "a"]);
  assert.deepEqual(arrangeRooms(next.locations, screen).places, [one(1, 0), one(2, 0), one(7, 2)]);
  // Rooms of the same size trade places.
  assert.deepEqual(placeRoom(places, "a", one(2, 0), columns).get("c"), { ...one(0, 0), columns, turn: 1 });
  assert.throws(() => placeRooms(state, new Map([["a", one(0, 0)]])));
});
test("rows emptied by deleting a room close up on a long board, and rows left empty on purpose stay", () => {
  const room = (id, y, h = 1) => ({ id, parentId: null, size: { w: 1, h, columns: 9, x: 0, y, turn: 1 } });
  const gone = room("gone", 2, 3), state = { locations: [room("top", 0), room("low", 5), room("far", 8)] };
  const rows = (next) => next.locations.map(({ size }) => size.y);
  assert.deepEqual(rows(closeRows(state, gone, 4)), [0, 2, 5]);
  assert.deepEqual(rows(closeRows(state, gone, 9)), [0, 5, 8]);
  assert.deepEqual(rows(closeRows({ locations: [...state.locations, room("beside", 3)] }, gone, 4)), [0, 3, 6, 2]);
  assert.equal(closeRows(state, { size: { w: 1, h: 1, columns: 9 } }, 4), state);
  assert.equal(closeRows(state, {}, 4), state);
  assert.deepEqual(arrangeRooms(state.locations, screens[4]).places.map(({ y }) => y), [0, 5, 7]);
});
test("sizes adapt to other screens, and damaged ones are ignored", () => {
  assert.deepEqual(savedSize({ size: { w: 3, h: 2, columns: 6 } }, 4), { w: 2, h: 2 });
  assert.deepEqual(savedSize({ size: { w: 1, h: 90, columns: 8 } }, 3), { w: 1, h: 6 });
  for (const size of [undefined, null, 4, {}, { w: 0, h: 1, columns: 4 }, { w: "2", h: 1, columns: 4 }, { w: 1e9, h: 1, columns: 1 }]) {
    assert.equal(savedSize({ size }, 4), null);
    assert.equal(isSized({ size }), false);
  }
  assert.ok(isSized({ size: { w: 1, h: 1, columns: 4 } }));
  assert.equal(savedSize({ size: { w: 1, h: 1, columns: 4, x: 0, y: 450, turn: 1 } }, 4).y, 450);
});
test("large homes are arranged quickly", () => {
  const start = performance.now();
  for (const screen of screens) emptyCells(arrangeRooms(rooms(300), screen), screen.columns);
  assert.ok(performance.now() - start < 1500);
});
test("reordering and resizing change only the rooms", () => {
  const location = (id, parentId = null) => ({ id, parentId, name: id, description: "", color: "sage" });
  const state = { version: 1, items: [], locations: [location("a"), location("box", "a"), location("b"), location("c")] };
  const ids = (next) => next.locations.map(({ id }) => id);
  assert.deepEqual(moveRoom(["a", "b", "c"], "a", 2), ["b", "c", "a"]);
  assert.deepEqual(ids(reorderRooms(state, ["c", "a", "b"])), ["c", "box", "a", "b"]);
  for (const wrong of [["a", "b"], ["a", "b", "box"], ["a", "a", "b"]]) assert.throws(() => reorderRooms(state, wrong));
  const sized = resizeRoom(state, "b", { w: 2, h: 1, columns: 4 });
  assert.ok(validState(sized));
  assert.deepEqual(sized.locations[2].size, { w: 2, h: 1, columns: 4 });
  assert.deepEqual(resetRoomSizes(sized), state);
  assert.equal(resetRoomSizes(state), state);
});

test("resizing a room only moves the side that it shares with its neighbours", () => {
  const places = new Map([["a", { x: 0, y: 0, w: 2, h: 2 }], ["b", { x: 2, y: 0, w: 2, h: 1 }], ["c", { x: 2, y: 1, w: 2, h: 1 }]]);
  const at = (target, from = places, id = "a") => Object.fromEntries([...resizePlaces(from, id, target, 4)].map(([room, { x, y, w, h }]) => [room, [x, y, w, h].join()]));
  // Neighbours give space, and take it back.
  assert.deepEqual(at({ x: 0, y: 0, w: 3, h: 2 }), { a: "0,0,3,2", b: "3,0,1,1", c: "3,1,1,1" });
  assert.deepEqual(at({ x: 0, y: 0, w: 1, h: 2 }), { a: "0,0,1,2", b: "1,0,3,1", c: "1,1,3,1" });
  // Nothing else moves when a room leaves space that no neighbour can fill.
  assert.deepEqual(at({ x: 2, y: 0, w: 1, h: 1 }, places, "b"), { a: "0,0,2,2", b: "2,0,1,1", c: "2,1,2,1" });
  // A room that is covered whole gets a place of its own.
  const covered = resizePlaces(places, "a", { x: 0, y: 0, w: 4, h: 2 }, 4);
  assert.equal(covered.size, 3);
  assert.deepEqual([covered.get("b").w, covered.get("c").w], [2, 2]);
});

test("a room that takes up free space never gets taller than a room can be", () => {
  const next = resizePlaces(new Map([["a", { x: 0, y: 0, w: 1, h: 3 }], ["b", { x: 0, y: 3, w: 1, h: 5 }]]), "a", { x: 0, y: 0, w: 1, h: 1 }, 3).get("b");
  // Its lower side stays where it was.
  assert.deepEqual([next.y, next.h], [2, 6]);
});
test("resizing never makes rooms overlap, leave the board or get lost", () => {
  let seed = 7;
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let round = 0; round < 3000; round++) {
    const columns = 2 + random(6), count = 1 + random(8), { places } = arrangeRooms(Array.from({ length: count }, (_, n) => ({ id: `r${n}` })), { columns, width: columns * 300, height: 800 });
    const from = new Map(places.map((place, n) => [`r${n}`, place])), id = `r${random(count)}`, old = from.get(id), w = 1 + random(columns), h = 1 + random(6);
    const next = [...resizePlaces(from, id, { x: Math.min(old.x, columns - w), y: old.y, w, h }, columns)];
    assert.equal(next.length, count);
    assert.deepEqual([next.find(([room]) => room === id)[1].w, next.find(([room]) => room === id)[1].h], [w, h]);
    for (const [room, a] of next) {
      assert.ok(a.x >= 0 && a.y >= 0 && a.w > 0 && a.h > 0 && a.x + a.w <= columns, `${round} ${room}`);
      for (const [other, b] of next) assert.ok(room === other || a.x >= b.x + b.w || b.x >= a.x + a.w || a.y >= b.y + b.h || b.y >= a.y + a.h, `${round} ${room} ${other}`);
    }
  }
});

test("automatic rooms never get taller than a room can be", () => {
  const size = (y) => ({ w: 1, h: 4, columns: 2, x: 0, y, turn: 1 });
  const { places } = arrangeRooms([{ id: "a", size: size(0) }, { id: "b", size: size(4) }, { id: "c" }], { columns: 2, width: 600, height: 700 });
  assert.ok(places[2].h <= MAX_ROOM_HEIGHT);
});

test("one automatic room fills a very tall window at a height it can be made by hand", () => {
  const height = 1950, { places, rows, rowHeight } = arrangeRooms([{ id: "a" }], { columns: 4, width: 1160, height });
  assert.ok(places[0].h <= MAX_ROOM_HEIGHT);
  assert.ok(height - (rows * (rowHeight + 14) - 14) < 14);
});
