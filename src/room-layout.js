// Works out where each room goes on the home page. Rooms the user has resized
// keep their size; the rest share what is left so that the board has no gaps.
export const MAX_ROOM_HEIGHT = 6;
const gap = 14, minCell = 260, minRow = 220, idealShape = 1.5;

export const boardColumns = (width) => Math.max(1, Math.floor((width + gap) / (minCell + gap)));
export const cellSize = (width, columns) => (width - gap * (columns - 1)) / columns;

const changed = "The rooms changed while you were moving one. Please try again.";
const validTurn = (turn) => Number.isInteger(turn) && turn > 0 && turn < 1e12;

// A size is saved with the column count it was made for, so a wider or narrower
// screen can keep the room's share of the row. It may also hold the place where
// the room was resized (x, y), which counts for that number of columns only.
export function savedSize(room, columns) {
  const { w, h, columns: from, x, y, turn } = room.size || {};
  if (![w, h, from].every((value) => Number.isInteger(value) && value > 0 && value <= 100)) return null;
  const size = { w: Math.min(columns, Math.max(1, Math.round(w * columns / from))), h: Math.min(MAX_ROOM_HEIGHT, h) };
  if (from !== columns || ![x, y].every((value) => Number.isInteger(value) && value >= 0 && value <= 2000)) return size;
  return { ...size, x: Math.min(x, columns - size.w), y, turn: validTurn(turn) ? turn : 0 };
}
// Whether the user has resized or placed the room; a damaged size does not count.
export const isSized = (room) => Boolean(savedSize(room, 1));
const clash = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
// The sizes that give one room another size. Rooms next to it make way or take up
// the space, like the panes of a window: only the side that they share moves. The
// rest stay as they are. A room that would be covered whole goes to a free place.
export function resizePlaces(places, id, target, columns) {
  const old = places.get(id), next = new Map([...places].map(([room, { x, y, w, h }]) => [room, { x, y, w, h }]));
  next.set(id, { ...target });
  for (const [room, place] of next) {
    if (room === id || !clash(place, target)) continue;
    // What is left of it on either side; the larger part stays.
    const right = target.x + target.w, below = target.y + target.h;
    const left = [{ ...place, x: right, w: place.x + place.w - right }, { ...place, y: below, h: place.y + place.h - below },
      { ...place, w: target.x - place.x }, { ...place, h: target.y - place.y }].filter(({ w, h }) => w > 0 && h > 0);
    if (left.length) next.set(room, left.reduce((a, b) => b.w * b.h > a.w * a.h ? b : a));
  }
  const free = (room, place) => [...next].every(([other, taken]) => other === room || !clash(taken, place));
  for (const [room, { x, y, w, h }] of places) {
    if (room === id) continue;
    const beside = x === old.x + old.w && y < old.y + old.h && old.y < y + h, under = y === old.y + old.h && x < old.x + old.w && old.x < x + w;
    const right = target.x + target.w, below = target.y + target.h;
    const wider = beside && right < x ? { x: right, y, w: x + w - right, h } : under && below < y ? { x, y: Math.max(below, y + h - MAX_ROOM_HEIGHT), w, h: Math.min(MAX_ROOM_HEIGHT, y + h - below) } : null;
    if (wider && free(room, wider)) next.set(room, wider);
  }
  // Those still covered go wherever there is space.
  const covered = [...next].filter(([room, place]) => room !== id && clash(place, target)).map(([room]) => room);
  if (covered.length) {
    const shown = new Map([...next].map(([room, place]) => [room, room === id ? old : place]));
    return placeRoom(shown, id, target, columns);
  }
  return new Map([...next].map(([room, { x, y, w, h }]) => [room, { w, h, columns, x, y, turn: room === id ? 2 : 1 }]));
}
// The sizes that put one room at a free place on the board, and keep all the
// others where they are. A room it covers takes the place that came free, or
// else the nearest one. `places` maps ids to where the rooms are now.
export function placeRoom(places, id, target, columns) {
  const next = new Map([[id, target]]), old = places.get(id);
  const others = [...places].filter(([other]) => other !== id), covered = others.filter(([, place]) => clash(place, target));
  for (const [other, place] of others) if (!clash(place, target)) next.set(other, place);
  const bottom = Math.max(...[...places.values(), target].map(({ y, h }) => y + h));
  for (const [other, place] of covered.sort(([, a], [, b]) => a.y - b.y || a.x - b.x)) {
    let best = null, least = Infinity;
    const consider = (x, y, cost) => {
      if (cost >= least || x + place.w > columns || [...next.values()].some((taken) => clash({ ...place, x, y }, taken))) return;
      best = { ...place, x, y };
      least = cost;
    };
    consider(old.x, old.y, -1);
    // Below everything else there is always space.
    for (let y = 0; y <= bottom + covered.length * 100 && y - place.y < least; y++)
      for (let x = 0; x + place.w <= columns; x++) consider(x, y, Math.abs(x - place.x) + Math.abs(y - place.y));
    next.set(other, best);
  }
  return new Map([...next].map(([room, { x, y, w, h }]) => [room, { w, h, columns, x, y, turn: room === id ? 2 : 1 }]));
}
// Saves those sizes. The rooms are listed as they are read on the board, which
// is the order that a phone shows them in.
export function placeRooms(state, sizes) {
  const rooms = state.locations.filter(({ parentId }) => parentId === null), place = ({ id }) => sizes.get(id);
  if (rooms.length !== sizes.size || !rooms.every(place)) throw Error(changed);
  const ids = rooms.sort((a, b) => place(a).y - place(b).y || place(a).x - place(b).x).map(({ id }) => id);
  return [...sizes].reduce((next, [id, size]) => resizeRoom(next, id, size), reorderRooms(state, ids));
}
// Places the rectangles that have a place of their own, then the others in order,
// each in the first space it fits.
function pack(sizes, columns) {
  const taken = [];
  const fits = (x, y, w, h) => {
    for (let row = y; row < y + h; row++)
      for (let column = x; column < x + w; column++) if (taken[row]?.[column]) return false;
    return true;
  };
  const take = (x, y, w, h) => {
    for (let row = 0; row < y + h; row++) {
      taken[row] ||= Array(columns).fill(false);
      if (row >= y) taken[row].fill(true, x, x + w);
    }
    return { x, y, w, h };
  };
  const placed = new Map();
  for (const size of sizes.filter(({ x }) => x !== undefined).sort((a, b) => b.turn - a.turn))
    if (fits(size.x, size.y, size.w, size.h)) placed.set(size, take(size.x, size.y, size.w, size.h));
  let firstOpen = 0;
  const places = sizes.map((size) => {
    const { w, h } = size;
    if (placed.has(size)) return placed.get(size);
    while (taken[firstOpen] && taken[firstOpen].every(Boolean)) firstOpen++;
    for (let y = firstOpen; ; y++) for (let x = 0; x + w <= columns; x++) {
      if (fits(x, y, w, h)) return take(x, y, w, h);
    }
  });
  return { places, taken };
}

// Stretches the rooms that may change size into empty cells next to them,
// smallest first. A preferred direction (0 sideways, 1 up or down) goes first
// where it can. Returns how many cells are still empty.
function fillGaps({ places, taken }, flexible, shape, prefer = null) {
  let empty = taken.reduce((sum, row) => sum + row.filter((cell) => !cell).length, 0);
  const free = (x, y, w, h) => {
    if (x < 0 || y < 0 || x + w > taken[0].length || y + h > taken.length) return false;
    for (let row = y; row < y + h; row++) for (let column = x; column < x + w; column++) if (taken[row][column]) return false;
    return true;
  };
  while (empty) {
    let best = null;
    places.forEach((place, position) => {
      if (!flexible[position]) return;
      const { x, y, w, h } = place;
      for (const [edge, next] of [
        [[x + w, y, 1, h], { x, y, w: w + 1, h }], [[x, y + h, w, 1], { x, y, w, h: h + 1 }],
        [[x - 1, y, 1, h], { x: x - 1, y, w: w + 1, h }], [[x, y - 1, w, 1], { x, y: y - 1, w, h: h + 1 }],
      ]) {
        // No room gets taller by itself than it could be made by hand.
        if (next.h > h && next.h > MAX_ROOM_HEIGHT) continue;
        const cost = w * h + shape(next.w, next.h) + (prefer === null || (next.h > h) === Boolean(prefer) ? 0 : 1e6);
        if ((!best || cost < best.cost) && free(...edge)) best = { cost, place, edge, next };
      }
    });
    if (!best) break;
    const [x, y, w, h] = best.edge;
    for (let row = y; row < y + h; row++) taken[row].fill(true, x, x + w);
    empty -= w * h;
    Object.assign(best.place, best.next);
  }
  return empty;
}

// Returns { places, rows, rowHeight }, with places in the order of the rooms.
export function arrangeRooms(rooms, { columns, width, height }) {
  if (!rooms.length) return { places: [], rows: 0, rowHeight: minRow, visibleRows: 1, lowest: 0 };
  const cell = cellSize(width, columns);
  const fixed = rooms.map((room) => savedSize(room, columns)), flexible = fixed.map((size) => !size);
  const count = flexible.filter(Boolean).length, leader = flexible.indexOf(true);
  const fixedArea = fixed.reduce((sum, size) => sum + (size ? size.w * size.h : 0), 0);
  // A very tall window has higher rows rather than more of them, so that one room can always fill it.
  const visibleRows = Math.max(1, Math.min(MAX_ROOM_HEIGHT, Math.floor((height + gap) / (minRow + gap))));
  // As many rows as fit fill the window, and further ones scroll. The height never
  // depends on the sizes, so a room twice as tall always looks twice as tall.
  const crowded = rooms.length > columns * visibleRows;
  const rowHeight = crowded ? minRow : Math.max(minRow, Math.floor((height - gap * (visibleRows - 1)) / visibleRows));
  // No room needs to be lower than one window below all rooms in a single stack.
  const lowest = visibleRows + fixed.reduce((sum, size) => sum + (size?.h || 1), 0);
  for (const size of fixed) if (size?.y > lowest) size.y = lowest;
  let best = null;
  const consider = (base, lead) => {
    const sizes = fixed.map((size, position) => size || (position === leader ? lead : base));
    let packed = pack(sizes, columns);
    const rows = packed.taken.length;
    const shape = (w, h) => Math.log((w * cell + gap * (w - 1)) / (h * rowHeight + gap * (h - 1)) / idealShape) ** 2;
    let empty = fillGaps(packed, flexible, shape);
    for (const prefer of [0, 1]) {
      if (!empty) break;
      const other = pack(sizes, columns), left = fillGaps(other, flexible, shape, prefer);
      if (left < empty) { packed = other; empty = left; }
    }
    const { places } = packed;
    const free = places.filter((_, position) => flexible[position]), areas = free.map(({ w, h }) => w * h);
    const rest = flexible[0] ? areas.slice(1) : areas;
    const score = empty * 4 + Math.abs(rows - visibleRows) * 2
      + free.reduce((sum, { w, h }) => sum + shape(w, h), 0) / Math.max(1, count)
      + (rest.length ? (Math.max(...rest) / Math.min(...rest) - 1) * 0.35 : 0)
      // A larger first room gives the board its bento look.
      + (flexible[0] && rest.length ? Math.abs(areas[0] / Math.max(...rest) - 2) * 0.12 : 0);
    if (!best || score < best.score - 1e-9) best = { score, places, taken: packed.taken };
  };
  const cells = columns * visibleRows - fixedArea, one = { w: 1, h: 1 };
  consider(one, one);
  if (columns > 1) consider(one, { w: 2, h: 2 });
  if (count && count <= cells) for (let w = 1; w <= columns; w++) for (let h = 1; h <= visibleRows; h++) {
    if (w * h * count > cells) continue;
    for (let leadW = w; leadW <= columns; leadW++) for (let leadH = h; leadH <= visibleRows; leadH++)
      // A far larger first room never wins once there are several others.
      if (leadW * leadH + w * h * (count - 1) <= cells && (count < 4 || leadW * leadH <= 8 * w * h)) consider({ w, h }, { w: leadW, h: leadH });
  }
  return { places: best.places, rows: best.taken.length, rowHeight, visibleRows, lowest };
}

export function moveRoom(ids, id, position) {
  const next = ids.filter((entry) => entry !== id);
  next.splice(position, 0, id);
  return next;
}

// Rooms trade the places they already hold among all locations.
export function reorderRooms(state, ids) {
  const byId = new Map(state.locations.map((location) => [location.id, location]));
  const rooms = state.locations.filter((location) => location.parentId === null);
  if (ids.length !== rooms.length || new Set(ids).size !== ids.length || !ids.every((id) => byId.get(id)?.parentId === null))
    throw Error(changed);
  let position = 0;
  return { ...state, locations: state.locations.map((location) => location.parentId === null ? byId.get(ids[position++]) : location) };
}

// Once a placed room is deleted, the rows it leaves empty close up if the board
// is longer than the window. Rows that the user left empty stay.
export function closeRows(state, room = {}, visibleRows) {
  const size = savedSize(room, room.size?.columns), columns = room.size?.columns;
  if (size?.y === undefined) return state;
  const placed = state.locations.filter((room) => room.parentId === null && room.size?.columns === columns && savedSize(room, columns)?.y !== undefined)
    .map(({ id, size }) => ({ id, size: savedSize({ size }, columns) }));
  let next = state, bottom = Math.max(0, ...placed.map((room) => room.size.y + room.size.h));
  for (let row = size.y + size.h - 1; row >= size.y; row--) {
    if (bottom <= visibleRows || placed.some(({ size: { y, h } }) => row >= y && row < y + h)) continue;
    next = { ...next, locations: next.locations.map((room) => placed.some(({ id }) => id === room.id) && room.size.y > row ? { ...room, size: { ...room.size, y: room.size.y - 1 } } : room) };
    bottom--;
  }
  return next;
}

// A size of null returns the room to an automatic size.
export function resizeRoom(state, id, size) {
  return { ...state, locations: state.locations.map((location) => {
    if (location.id !== id) return location;
    const { size: previous, ...room } = location;
    return size ? { ...room, size } : room;
  }) };
}
export function resetRoomSizes(state) {
  return state.locations.reduce((next, { id, size }) => size ? resizeRoom(next, id, null) : next, state);
}
