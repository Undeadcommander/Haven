// The home board: places the room tiles, and lets the user drag them into a new
// order or a new size. Nothing is saved until the tile is let go.
import { arrangeRooms, boardColumns, cellSize, isSized, moveRoom, placeRoom, resizePlaces, MAX_ROOM_HEIGHT } from "./room-layout.js";
import { roomPictures } from "./room-pictures.js";

const gap = 14, dockSpace = 106, startDistance = 6;
// Resizing: how far to the next size the pointer must go for the room to end up
// there, and how far the last size gives.
const switchAt = 0.55, limitGive = 8;
const stacked = matchMedia("(max-width: 760px)"), stillness = matchMedia("(prefers-reduced-motion: reduce)");
const ease = "cubic-bezier(0.22, 1, 0.36, 1)";
// The speed of the hand, in pixels per ms, above which the page does not start to scroll.
const quickPull = 0.55;
// Rooms that make way move on springs, so that being sent elsewhere halfway never
// stops them dead. Offsets are in pixels, speeds in pixels per second.
// The further they go, the softer the spring.
const springFor = (distance) => 23 - 8 * Math.max(0, Math.min(1, (distance - 300) / 700)), springTime = (spring) => 8.3 / spring;
const springAt = (off, speed, time, spring) => {
  const push = speed + spring * off, slow = Math.exp(-spring * time);
  return [(off + push * time) * slow, (speed - spring * push * time) * slow];
};
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
// The most speed that a spring can take up without going past its end.
const calm = (speed, off, spring) => off > 0 ? Math.max(speed, -spring * off) : Math.min(speed, -spring * off);
// Whether a room only gives or takes space between two layouts. If not, it is sent elsewhere.
const holds = (a, b) => a.x <= b.x && a.y <= b.y && a.x + a.w >= b.x + b.w && a.y + a.h >= b.y + b.h;
const stays = (a, b) => holds(a, b) || holds(b, a);
// What is left of a room beside or below another one that has the space.
function cut(box, [left, top, width, height]) {
  const [x, y, w, h] = box, right = left + width + gap, below = top + height + gap;
  // Places are measured in whole pixels, so rooms can touch by a little.
  if (Math.min(x + w - left + gap, right - x) < 1.5 || Math.min(y + h - top + gap, below - y) < 1.5) return box;
  const rest = [[right, y, x + w - right, h], [x, below, w, y + h - below], [x, y, left - gap - x, h], [x, y, w, top - gap - y]].filter(([, , w, h]) => w >= 1 && h >= 1);
  return rest.length ? rest.reduce((a, b) => b[2] * b[3] > a[2] * a[3] ? b : a) : box;
}
const squeeze = (box, others) => others.reduce(cut, box);

export function setupRoomBoard(root, { getRooms, fitTile, onOrder, onPlace, onSize }) {
  let gesture = null, saving = false, saveEnds = null, swallowClick = false, shown = null, boxes = new Map(), carried = null;
  // The room in the air: `held` while a pointer has it, then until it has landed.
  let lifted = null;
  // A pointer that is still down after its drag was called off.
  let calledOff = null;
  // The room that was just resized. It stays above rooms that pass it on their way,
  // so that its corner can be taken hold of again at once.
  let front = null;
  function bringForward(id) {
    clearTimeout(front?.timer);
    front = { id, timer: setTimeout(() => { front = null; root.querySelector(".is-front")?.classList.remove("is-front"); }, 700) };
  }
  const board = () => root.querySelector(".bento");
  // Tiles on their way to a place, with where they came from and how fast.
  const flows = new Map();
  let frame = null, outlineWas = null;
  // Whether rooms are being moved rather than resized: that has its own, shorter glide.
  let moving = false;
  const speedOf = (id, now) => {
    const flow = flows.get(id), time = flow ? Math.max(0, now - flow.start) / 1000 : 0;
    if (!flow || time > (flow.spring ? springTime(flow.spring) : 0.1)) return [0, 0, 0, 0];
    return flow.off ? flow.off.map((off, i) => springAt(off, flow.speed[i], time, flow.spring)[1]) : flow.speed;
  };
  // The outline of the board grows and shrinks along with its rooms.
  const outlineAt = (now) => frame ? springAt(frame.off, frame.speed, Math.max(0, now - frame.start) / 1000, frame.spring) : [0, 0];
  function outline(from, waits) {
    const canvas = board()?.parentElement;
    if (!canvas || from === null) return;
    // The page keeps its height while this is measured, or it would lose its scroll position.
    const body = document.body.style, kept = body.minHeight;
    body.minHeight = `${document.documentElement.scrollHeight}px`;
    canvas.style.height = "";
    const now = performance.now(), to = canvas.offsetHeight;
    canvas.style.height = `${from}px`;
    body.minHeight = kept;
    const speed = outlineAt(now)[1];
    cancelAnimationFrame(frame?.timer);
    if (Math.abs(from - to) < 1 && Math.abs(speed) < 1) { canvas.style.height = ""; frame = null; return; }
    const mine = frame = { to, off: from - to, speed, start: waits ? Infinity : now, spring: springFor(Math.abs(from - to)) };
    const draw = (time) => {
      if (frame !== mine) return;
      const area = board()?.parentElement, done = time - mine.start > springTime(mine.spring) * 1000;
      if (!area) { frame = null; return; }
      area.style.height = `${mine.to + (done ? 0 : outlineAt(time)[0])}px`;
      if (!done) mine.timer = requestAnimationFrame(draw);
      else { area.style.height = ""; frame = null; if (!gesture && !saving) document.body.style.minHeight = ""; }
    };
    draw(now);
  }
  const tileOf = (id) => board()?.querySelector(`:scope > [data-tile="${CSS.escape(id)}"]`);
  // Scrolls only as far as needed to where the handle will be, as its tile may still be on its way.
  function focusHandle(id, name) {
    const tile = tileOf(id), handle = tile?.querySelector(`[${name}]`);
    if (!handle) return;
    handle.focus({ preventScroll: true });
    if (document.activeElement !== handle) return;
    const box = boxes.get(id), edge = board().getBoundingClientRect().top + box.top, sizing = name === "data-room-resize";
    const top = sizing ? edge + box.height - 60 : edge, bottom = sizing ? edge + box.height : edge + 60;
    const by = top < 12 ? top - 12 : Math.max(0, bottom - (innerHeight - dockSpace));
    if (!by) return;
    // While the board is still growing, the page already gets the height it will end with.
    if (by > 0 && frame) {
      const canvas = board().parentElement.style, now = canvas.height;
      canvas.height = `${frame.to}px`;
      const height = document.documentElement.scrollHeight;
      canvas.height = now;
      document.body.style.minHeight = `${height}px`;
    }
    scrollBy({ top: by, behavior: stillness.matches ? "instant" : "smooth" });
  }

  const measured = (tile) => ({ left: tile.offsetLeft, top: tile.offsetTop, width: tile.offsetWidth, height: tile.offsetHeight });
  // Where each tile belongs, measured while none of them is in motion.
  function measure(tiles) {
    for (const tile of tiles) tile.getAnimations().forEach((animation) => animation.id === "tile-move" && animation.cancel());
    boxes = new Map(tiles.map((tile) => [tile.dataset.tile, measured(tile)]));
  }
  const visible = () => new Map([...board().querySelectorAll(":scope > [data-tile]")].map((tile) => [tile.dataset.tile, tile.getBoundingClientRect()]));
  function shape(tile, room, width, height) {
    tile.classList.toggle("is-wide", width > 520 && height < 300);
    tile.classList.toggle("is-large", width > 520 && height > 340);
    tile.classList.toggle("is-small", width <= 520 && height < 300);
    fitTile(tile, room, { width, height });
  }

  // The size of its cells, which a tile gets its shape from. A long name can make it taller.
  const shapeOf = ({ w, h }, { cell, rowHeight }) => ({ shapeWidth: w * (cell + gap) - gap, shapeHeight: h * (rowHeight + gap) - gap });
  // The size that a tile has once it is in its place.
  const restOf = (id) => {
    const place = shown?.places.get(id), box = boxes.get(id);
    return place && box && shown.cell && { width: box.width, height: box.height, ...shapeOf(place, shown) };
  };
  const pictures = roomPictures({ isStill: () => stillness.matches, shape,
    getRest: (key) => restOf(typeof key === "string" ? key : lifted?.id) });

  // Puts each tile in its cells and gives it the shape that fits there.
  // The inline header takes 16px more than the original top strip. Preserve the board row thresholds.
  const spaceOf = (bento) => ({ width: bento.clientWidth, height: innerHeight - (bento.getBoundingClientRect().top + scrollY) - (innerWidth > 760 ? dockSpace - 16 : dockSpace) });
  // `known` holds what the tiles of a copy were given before, as only changes cost time.
  function placeTiles(bento, tiles, rooms, { width, height } = spaceOf(bento), known = null) {
    const columns = boardColumns(width);
    const { places, rowHeight, visibleRows, lowest } = arrangeRooms(rooms, { columns, width, height }), cell = cellSize(width, columns);
    bento.style.gridTemplateColumns = `repeat(${columns}, minmax(0, 1fr))`;
    bento.style.gridAutoRows = `minmax(${rowHeight}px, auto)`;
    // The board fills the window, so that rooms can be dropped anywhere on it.
    bento.style.minHeight = `${visibleRows * (rowHeight + gap) - gap}px`;
    rooms.forEach((room, position) => {
      const { x, y, w, h } = places[position], tile = tiles.get(room.id);
      const tileWidth = w * (cell + gap) - gap, tileHeight = h * (rowHeight + gap) - gap, given = [x, y, w, h].join();
      if (known?.get(room.id) === given) return;
      known?.set(room.id, given);
      tile.style.order = "";
      tile.style.gridColumn = `${x + 1} / span ${w}`;
      tile.style.gridRow = `${y + 1} / span ${h}`;
      shape(tile, room, tileWidth, tileHeight);
      // The lifted copy is always laid out for the place it would land in.
      if (lifted?.id === room.id) shape(lifted.copy, room, tileWidth, tileHeight);
    });
    return { columns, cell, rowHeight, visibleRows, lowest, places: new Map(rooms.map((room, position) => [room.id, places[position]])) };
  }

  // Draws the board. While a tile is held, `ids` and `sizes` describe the preview.
  function layout({ ids = null, sizes = null, animate = false, keepSpeed = false } = {}) {
    const bento = board();
    // A window that changes size ends a resize, as every size is another one then.
    if (gesture?.slot) { cancel(); return; }
    if (!bento) { document.body.style.minHeight = ""; return; }
    const tiles = new Map([...bento.querySelectorAll(":scope > [data-tile]")].map((tile) => [tile.dataset.tile, tile]));
    const canvas = bento.parentElement, rests = new Map([...tiles.keys()].map((id) => [id, restOf(id)]));
    const before = stillness.matches ? null : carried || (animate ? visible() : null);
    const outlined = !before ? null : frame ? frame.to + outlineAt(performance.now())[0] : outlineWas ?? canvas.offsetHeight;
    outlineWas = null;
    carried = null;
    // With a filter on a larger home, the rooms that match come first.
    const filtering = bento.classList.contains("is-filtering");
    let rooms = getRooms().filter((room) => tiles.has(room.id));
    if (ids) rooms = ids.map((id) => rooms.find((room) => room.id === id));
    if (sizes) rooms = rooms.map((room) => sizes.has(room.id) ? { ...room, size: sizes.get(room.id) } : room);
    if (filtering) {
      const matched = (room) => tiles.get(room.id).classList.contains("is-matched");
      rooms = [...rooms.filter(matched), ...rooms.filter((room) => !matched(room))].map((room) => ({ ...room, size: null }));
    }
    const width = bento.clientWidth, columns = stacked.matches ? 1 : boardColumns(width);
    bento.classList.toggle("is-stacked", columns === 1);
    // A single automatic room fills the board, so there is nowhere to move it.
    bento.classList.toggle("is-alone", rooms.length === 1 && (columns === 1 || !isSized(rooms[0])));
    bento.closest("main").querySelector("[data-reset-sizes]").hidden = columns === 1 || !rooms.some(isSized);
    if (!gesture && !lifted) pictures.forget();
    if (columns === 1) {
      bento.style.gridTemplateColumns = bento.style.gridAutoRows = bento.style.minHeight = "";
      rooms.forEach((room, position) => {
        const tile = tiles.get(room.id);
        tile.style.gridColumn = tile.style.gridRow = "";
        tile.style.order = ids ? position : "";
        tile.classList.remove("is-wide", "is-large", "is-small");
        pictures.clear(room.id, tile);
        fitTile(tile, room, null);
      });
      shown = { columns, places: new Map() };
    } else shown = placeTiles(bento, tiles, rooms);
    if (lifted) tiles.get(lifted.id)?.classList.add("is-held");
    for (const [id, tile] of tiles) tile.classList.toggle("is-front", id === front?.id);
    // What the last frame left on a tile must not stretch the rows.
    for (const tile of tiles.values()) pictures.tidy(tile);
    // The page takes its own height again before the way to each place is measured,
    // so that a scroll that this causes is part of the glide.
    if (!gesture) document.body.style.minHeight = "";
    measure([...tiles.values()]);
    if (columns > 1) shown.lines = getComputedStyle(bento).gridTemplateRows.split(" ").map((size) => parseFloat(size) + gap);
    // From a standstill, the way starts once the new page is on screen. Drawing it
    // can take a while, and the first part of the way would be lost to that.
    const waits = !gesture && !frame && ![...flows.keys()].some((id) => speedOf(id, performance.now()).some((speed) => Math.abs(speed) > 1)), waiting = [];
    outline(outlined, waits);
    if (!before) {
      cancelAnimationFrame(frame?.timer);
      frame = null;
      canvas.style.height = "";
      for (const [id, tile] of tiles) pictures.clear(id, tile);
      return;
    }
    const moves = [];
    for (const [id, tile] of tiles) {
      const from = before.get(id);
      if (!from) continue;
      const to = tile.getBoundingClientRect(), x = from.left - to.left, y = from.top - to.top;
      if ([x, y, from.width - to.width, from.height - to.height].some((change) => Math.abs(change) > 1) && (from.bottom > 0 || to.bottom > 0) && (from.top < innerHeight || to.top < innerHeight)) moves.push([tile, x, y, from, to]);
    }
    // The margins make up for the changing size, so the rows keep theirs.
    const size = (box, to) => ({ width: `${box.width}px`, height: `${box.height}px`, marginRight: `${to.width - box.width}px`, marginBottom: `${to.height - box.height}px` });
    const now = performance.now(), settling = front && !gesture;
    if (!moving || keepSpeed) for (const [tile, x, y, from, to] of moves) {
      const id = tile.dataset.tile, off = [x, y, from.width - to.width, from.height - to.height], spring = springFor(Math.hypot(x, y)), steps = [];
      // After a resize, no side goes on in the direction of the hand and then back.
      const speed = speedOf(id, now).map((value, part) => settling && value * off[part] >= 0 ? 0 : calm(value, off[part], spring));
      for (let i = 0; i <= 34; i++) {
        const [dx, dy, dw, dh] = off.map((value, part) => i === 34 ? 0 : springAt(value, speed[part], springTime(spring) * i / 34, spring)[0]);
        steps.push({ transform: `translate(${dx}px, ${dy}px)`, ...size({ width: Math.max(1, to.width + dw), height: Math.max(1, to.height + dh) }, to) });
      }
      const animation = tile.animate(steps, { duration: springTime(spring) * 1000, id: "tile-move" }), entry = { off, speed, start: waits ? Infinity : now, spring };
      if (waits) { animation.pause(); waiting.push([animation, entry]); }
      flows.set(id, entry);
    }
    else for (const [tile, x, y, from, to] of moves)
      tile.animate([{ transform: `translate(${x}px, ${y}px)`, ...size(from, to) }, { transform: "none", ...size(to, to) }], { duration: 240, easing: ease, id: "tile-move" });
    const mine = frame;
    if (waits && (waiting.length || mine)) requestAnimationFrame(() => requestAnimationFrame((start) => {
      for (const [animation, entry] of waiting) if (animation.playState === "paused") { animation.play(); entry.start = start; }
      if (mine?.start === Infinity) mine.start = start;
    }));
    const resized = new Set(moves.filter(([, , , from, to]) => Math.abs(from.width - to.width) > 1 || Math.abs(from.height - to.height) > 1).map(([tile]) => tile));
    // A picture that was still on its way goes on, also on a page that was just redrawn.
    pictures.follow([...tiles].filter(([id, tile]) => resized.has(tile) || pictures.has(id))
      .map(([id, tile]) => [id, tile, rooms.find((room) => room.id === id), rests.get(id)]));
  }

  // A tile in motion counts where it will land.
  function tileAt(x, y) {
    const box = board().getBoundingClientRect();
    x -= box.left; y -= box.top;
    return [...boxes].find(([, { left, top, width, height }]) => x >= left && x < left + width && y >= top && y < top + height)?.[0] || null;
  }

  function begin() {
    const { kind, tile, id, x, y } = gesture;
    gesture.active = true;
    // Rooms may still be on their way from the last change.
    const area = board().getBoundingClientRect(), seen = visible(), at = seen.get(id), outlineNow = board().parentElement.offsetHeight;
    const underway = !stillness.matches && [...board().children].some((entry) => entry.getAnimations().some((animation) => animation.id === "tile-move" && animation.playState !== "finished"));
    moving = kind !== "size";
    measure([...board().children]);
    root.classList.add("room-dragging");
    root.classList.toggle("is-pulling", kind === "size");
    try { tile.setPointerCapture(gesture.pointerId); } catch {}
    if (kind === "size") {
      Object.assign(gesture, { toX: x, toY: y, scrolled: scrollY, seen: scrollY, pushed: 0, w0: gesture.from.w,
        badge: document.createElement("span") });
      gesture.badge.className = "resize-badge";
      gesture.badge.setAttribute("aria-hidden", "true");
      document.body.append(gesture.badge);
      gesture.slot = document.createElement("div");
      gesture.slot.className = "resize-slot";
      // Rooms that were still on their way get there while the pull goes on, at the speed they had.
      const { rects, height } = planFor(gesture.w, gesture.h), started = performance.now(), going = (off, speed) => ({ off, speed: speed.map((value, i) => calm(value, off[i], 18)) });
      gesture.late = { started, height: going([outlineNow - height], [underway ? outlineAt(started)[1] : 0]), tiles: new Map([...rects].map(([key, rect]) => {
        const was = seen.get(key);
        return [key, going([was.left - area.left - rect.left, was.top - area.top - rect.top, was.width - rect.width, was.height - rect.height], underway ? speedOf(key, started) : [0, 0, 0, 0])];
      })) };
      cancelAnimationFrame(frame?.timer);
      frame = null;
      keepHeight();
      tile.classList.add("is-resizing");
      for (const entry of board().querySelectorAll(":scope > [data-tile]")) {
        entry.classList.add("is-flowing");
        entry.style.gridArea = "auto";
      }
      board().prepend(gesture.slot);
      gesture.ticked = started;
      flow(started);
      return;
    }
    lift(tile, id, x, y, at);
    gesture.over = id;
    if (underway) { carried = seen; layout({ ids: gesture.ids, keepSpeed: true }); }
  }

  // Shows the tile as a copy above the page. The tile's own place stays marked.
  function lift(tile, id, x, y, box) {
    const layer = document.createElement("div"), copy = tile.cloneNode(true);
    // The layer gives the copy the same styles that it has on the board.
    layer.className = "bento room-drag-layer";
    layer.classList.toggle("is-stacked", shown.columns === 1);
    layer.inert = true;
    layer.setAttribute("aria-hidden", "true");
    copy.classList.add("room-drag-copy");
    copy.removeAttribute("data-tile");
    copy.style.gridArea = copy.style.order = "";
    pictures.clear(copy, copy);
    layer.append(copy);
    document.body.append(layer);
    lifted = { id, copy, layer, held: true, left: box.left, top: box.top, width: box.width, height: box.height, scale: 1,
      gripX: (x - box.left) / box.width, gripY: (y - box.top) / box.height };
    draw();
    tile.classList.add("is-held");
  }

  function draw() {
    const { id, copy, left, top, width, height, scale } = lifted;
    Object.assign(copy.style, { width: `${width}px`, height: `${height}px`, transform: `translate(${left}px, ${top}px) scale(${scale})` });
    const room = getRooms().find((entry) => entry.id === id), box = boxes.get(id);
    if (room && box && Math.max(Math.abs(box.width - width), Math.abs(box.height - height)) > 0.5) pictures.draw(copy, copy, room, width, height);
    else if (pictures.has(copy)) {
      pictures.clear(copy, copy);
      // By its columns and rows, like the tiles: a long name can stretch its box.
      const place = shown.places.get(id);
      if (room && place && shown.cell) shape(copy, room, place.w * (shown.cell + gap) - gap, place.h * (shown.rowHeight + gap) - gap);
    }
  }
  // Moves the lifted room one frame closer to the pointer, or to its place.
  function fly(now) {
    if (!lifted) return;
    // Measured afresh on the way down, as the page may have been redrawn.
    if (!lifted.held) { const tile = tileOf(lifted.id); if (tile) boxes.set(lifted.id, measured(tile)); }
    const box = boxes.get(lifted.id), area = board()?.getBoundingClientRect();
    if (!box || !area) { land(); return; }
    const share = stillness.matches ? 1 : 1 - Math.exp(-Math.min(50, now - (lifted.drawn || now - 16)) / (lifted.held ? 45 : 60));
    lifted.drawn = now;
    const toward = (key, to) => { lifted[key] += (to - lifted[key]) * share; };
    toward("width", box.width);
    toward("height", box.height);
    if (lifted.held) {
      // Large rooms shrink in the hand, so the board stays in view.
      toward("scale", Math.min(0.97, 400 / box.width, 320 / box.height));
      lifted.left = gesture.atX - lifted.gripX * lifted.width * lifted.scale;
      lifted.top = gesture.atY - lifted.gripY * lifted.height * lifted.scale;
    } else {
      toward("scale", 1);
      const x = area.left + scrollX + box.left, y = area.top + scrollY + box.top;
      toward("left", x);
      toward("top", y);
      coverPage();
      const left = Math.max(Math.abs(x - lifted.left), Math.abs(y - lifted.top),
        Math.abs(box.width - lifted.width), Math.abs(box.height - lifted.height), Math.abs(1 - lifted.scale) * box.width);
      if (left < 0.4) { land(); return; }
    }
    draw();
    if (!lifted.held) lifted.timer = requestAnimationFrame(fly);
  }
  // Swaps the copy for the real tile, which looks the same by now.
  function land() {
    if (!lifted) return;
    cancelAnimationFrame(lifted.timer);
    lifted.layer.remove();
    const tile = tileOf(lifted.id);
    if (tile) {
      // At once: fading out of the marked look would tint the room.
      tile.style.transition = "none";
      tile.classList.remove("is-held");
      tile.getBoundingClientRect();
      tile.style.transition = "";
    }
    lifted = null;
  }
  // As high as the page, so that a room on its way never makes the page longer.
  const coverPage = () => { lifted.layer.style.height = `${Math.max(document.body.offsetHeight, innerHeight)}px`; };
  // In the hand, a room stays with the window. Let go, it is a part of the page
  // again and scrolls with it.
  function letGo() {
    if (!lifted?.held) return;
    lifted.held = false;
    lifted.left += scrollX;
    lifted.top += scrollY;
    lifted.layer.classList.add("is-landing");
    coverPage();
    draw();
    lifted.timer = requestAnimationFrame(fly);
  }

  // A room's new size, and what that does to the rooms next to it.
  const resized = (id, from, { w, h }, { places, columns }) => resizePlaces(places, id, { x: Math.min(from.x, columns - w), y: from.y, w, h }, columns);
  // The sizes to preview. The size it started with needs no change, as it may be automatic.
  const sizesFor = (w, h) => w === gesture.from.w && h === gesture.from.h && gesture.from.x === gesture.places.get(gesture.id).x ? null : resized(gesture.id, gesture.from, { w, h }, gesture);
  const saveSizes = (sizes, id) => sizes.size > 1 ? onPlace(sizes, id) : onSize(id, sizes.get(id));

  // A long name can make a row taller than the others. This is where a point would be
  // if it had not, and how high each row is, with its gap.
  const rowSize = ({ lines, rowHeight }, row) => lines?.[row] || rowHeight + gap;
  function evenRows(shown, y) {
    let row = 0;
    while (y >= rowSize(shown, row)) y -= rowSize(shown, row++);
    return (row + y / rowSize(shown, row)) * (shown.rowHeight + gap);
  }
  // Which cell the pointer is in along one side. It has to go a little way into
  // the next one, so that a resting hand never flips between two.
  function cellAt(position, unit, last, most) {
    const cell = Math.floor(position / unit);
    const into = cell > last ? position - cell * unit : (cell + 1) * unit - position;
    return clamp(Math.abs(cell - last) === 1 && into < 12 ? last : cell, 0, most);
  }
  // How far down a room can start: on any row in the window, or just below the others.
  const lastRow = (id, { places, visibleRows, lowest }) =>
    Math.min(lowest, Math.max(visibleRows - places.get(id).h, ...[...places].filter(([other]) => other !== id).map(([, { y, h }]) => y + h)));
  // Finds where the held room would go. Rooms are always moved from where they
  // were at the start, so passing over one on the way leaves it alone.
  function carry() {
    const { id, places, columns, cell, rowHeight, atX, atY, column, line } = gesture;
    const area = board().getBoundingClientRect(), from = places.get(id), rooms = getRooms();
    const end = Math.max(...[...places.values()].map(({ y, h }) => y + h));
    // An automatic board is full, so there is nothing below its rooms.
    const bottom = rooms.some(isSized) ? Math.max(end, gesture.visibleRows - 1) : end - 1;
    const col = cellAt(atX - area.left, cell + gap, column, columns - 1), row = cellAt(evenRows(gesture, atY - area.top), rowHeight + gap, line, bottom);
    if (col === column && row === line) return;
    Object.assign(gesture, { column: col, line: row, ids: rooms.map((room) => room.id), sizes: null });
    const over = [...places].find(([, { x, y, w, h }]) => col >= x && col < x + w && row >= y && row < y + h)?.[0];
    const automatic = (room) => !isSized(rooms.find((entry) => entry.id === room));
    if (automatic(id) && over && automatic(over)) {
      // Automatic rooms trade places, and with them their sizes.
      const a = gesture.ids.indexOf(id), b = gesture.ids.indexOf(over);
      [gesture.ids[a], gesture.ids[b]] = [over, id];
    } else {
      // The pointer keeps hold of the same part of the room.
      const x = clamp(col - Math.floor(lifted.gripX * from.w), 0, columns - from.w), y = clamp(row - Math.floor(lifted.gripY * from.h), 0, Math.max(from.y, lastRow(id, gesture)));
      if (x !== from.x || y !== from.y) gesture.sizes = placeRoom(places, id, { ...from, x, y }, columns);
    }
    layout({ ids: gesture.ids, sizes: gesture.sizes, animate: true });
  }
  const axisAt = (count) => ({ count, rest: 0, next: count, share: 0, give: 0, largest: false, smallest: false, full: false, least: false });
  // Finds the size nearest to the pull, and how far the pull is on the way to the
  // one after it. `rest` is the pull that fits the size exactly.
  // `unitOf` is how far it is from one size to the next one up.
  function pull(axis, pulled, unitOf, most) {
    const has = (count) => count >= 1 && count <= most;
    let way, unit;
    for (;;) {
      way = pulled < axis.rest ? -1 : 1;
      unit = unitOf(way > 0 ? axis.count : axis.count - 1);
      if (!has(axis.count + way) || Math.abs(pulled - axis.rest) < unit * switchAt) break;
      axis.rest += unit * way;
      axis.count += way;
    }
    axis.largest = !has(axis.count + 1);
    axis.smallest = !has(axis.count - 1);
    axis.full = axis.largest && pulled >= axis.rest;
    axis.least = axis.smallest && pulled <= axis.rest;
    const off = Math.abs(pulled - axis.rest), further = has(axis.count + way);
    axis.next = further ? axis.count + way : axis.count;
    axis.share = further ? off / unit : 0;
    axis.give = further ? 0 : way * limitGive * (1 - Math.exp(-off / 60));
  }
  // Names the size next to the pointer, and marks the edges that can go no further.
  function describe() {
    const { across, down, tile, badge, atX, atY } = gesture;
    // Said once the room is there, not while it is on its way.
    const arrived = ({ share }) => share < 0.06;
    const limit = (axis) => !arrived(axis) ? "" : axis.largest && axis.smallest ? " (only size)" : axis.largest ? " (max)" : axis.smallest ? " (min)" : "";
    const text = `${across.count} wide${limit(across)} · ${down.count} tall${limit(down)}`;
    // Measured only when it says something else, as that lays out the whole page.
    if (text !== gesture.said) {
      badge.textContent = gesture.said = text;
      gesture.badgeSize = [badge.offsetWidth, badge.offsetHeight, document.documentElement.clientWidth];
    }
    const [width, height, space] = gesture.badgeSize;
    badge.style.transform = `translate(${clamp(atX - width - 16, 8, space - width - 8)}px, ${clamp(atY - height - 20, 8, innerHeight - height - dockSpace)}px)`;
    tile.classList.toggle("at-widest", across.largest && arrived(across));
    tile.classList.toggle("at-tallest", down.largest && arrived(down));
  }

  // A hidden copy of the board, to try sizes on without touching the real one.
  function modelBoard() {
    const bento = board(), space = spaceOf(bento), copy = bento.cloneNode(true), layer = document.createElement("div");
    layer.className = "board-model";
    layer.inert = true;
    layer.setAttribute("aria-hidden", "true");
    const tiles = new Map([...copy.children].filter((tile) => tile.dataset.tile).map((tile) => {
      const { tile: id } = tile.dataset;
      tile.removeAttribute("data-tile");
      pictures.tidy(tile);
      // Only sizes matter here, and a drawing has many parts.
      tile.querySelector(".card-image > svg")?.replaceChildren();
      return [id, tile];
    }));
    copy.style.width = `${space.width}px`;
    layer.append(copy);
    document.body.append(layer);
    return { layer, copy, tiles, space, given: new Map(), around: bento.parentElement.offsetHeight - bento.offsetHeight };
  }
  // Where each room is with the held room at a size, and how tall the board.
  function planFor(w, h) {
    const key = `${w}/${h}/${gesture.from.x}`, known = gesture.plans.get(key);
    if (known) return known;
    const { copy, tiles, space, given, around } = gesture.model ||= modelBoard(), sizes = sizesFor(w, h);
    const rooms = getRooms().filter((room) => tiles.has(room.id)).map((room) => sizes?.has(room.id) ? { ...room, size: sizes.get(room.id) } : room);
    const { places } = placeTiles(copy, tiles, rooms, space, given);
    const plan = { places, rects: new Map([...tiles].map(([id, tile]) => [id, measured(tile)])), height: copy.offsetHeight + around };
    gesture.plans.set(key, plan);
    return plan;
  }
  // Works out one of the sizes next to this one, before the hand gets there.
  function planAhead() {
    const { across, down, columns, plans, from } = gesture;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const w = across.count + dx, h = down.count + dy;
      if (w < 1 || w > columns || h < 1 || h > MAX_ROOM_HEIGHT || plans.has(`${w}/${h}/${from.x}`)) continue;
      planFor(w, h);
      return true;
    }
  }
  // A room with no space left goes to another place, which can be across the board.
  // Until the hand is close to that size, it is squeezed where it is. Then it goes
  // over in one movement, rather than lie across other rooms for as long as the hand rests.
  function makeWay(id, box, { near, nearest, taken, same, reach, late, now }) {
    const here = nearest.places.get(id), hop = gesture.hops.get(id), steady = near.filter(({ plan }) => stays(plan.places.get(id), here));
    if (steady.length && steady.length < near.length) {
      const whole = steady.reduce((sum, { share }) => sum + share, 0);
      box = ["left", "top", "width", "height"].map((key, i) => steady.reduce((sum, { plan, share }) => sum + plan.rects.get(id)[key] * share / whole, 0) + late[i]);
    }
    const whole = box;
    // Those that stay as they are never cover each other.
    box = squeeze(box, same ? taken.slice(0, 1) : taken);
    taken.push(box);
    // Nothing goes further in a frame than the hand does, unless its place is another one.
    // A room that was still on its way at the start gives its space up gradually, too.
    const moved = hop && (!stays(hop.here, here) || hop.to.some((value, i) => Math.abs(value - box[i]) > 3 + 1.5 * (reach + Math.abs(late[i] - hop.late[i])))), time = hop ? Math.max(0, now - hop.started) / 1000 : 0;
    const next = moved ? { off: hop.box.map((value, i) => value - box[i]), speed: hop.off.map((value, i) => springAt(value, hop.speed[i], time, 18)[1]), started: now }
      : hop || { off: whole.map((value, i) => value - box[i]), speed: [0, 0, 0, 0], started: now };
    if (moved) next.speed = next.speed.map((value, i) => calm(value, next.off[i], 18));
    const drawn = box.map((value, i) => value + springAt(next.off[i], next.speed[i], moved ? 0 : time, 18)[0]);
    gesture.hops.set(id, { ...next, here, to: box, box: drawn, late });
    return drawn;
  }

  // Draws every room in between the sizes on either side of the pull. All of it
  // follows from where the hand is, so nothing runs ahead, waits or catches up.
  function flow(now) {
    const { across, down, id: held, late, slot, plans } = gesture, still = stillness.matches, planned = plans.size;
    const near = [[across.count, down.count, (1 - across.share) * (1 - down.share)], [across.next, down.count, across.share * (1 - down.share)],
      [across.count, down.next, (1 - across.share) * down.share], [across.next, down.next, across.share * down.share]]
      .filter(([, , share]) => share > 0.0005).map(([w, h, share]) => ({ plan: planFor(w, h), share }));
    const nearest = planFor(across.count, down.count), whole = near.reduce((sum, { share }) => sum + share, 0);
    const since = Math.max(0, now - late.started) / 1000, leftOf = ({ off, speed }) => off.map((value, i) => still ? 0 : springAt(value, speed[i], since, 18)[0]), settled = still || since > 0.5, passed = clamp(now - (gesture.drawn ?? now - 16), 1, 50);
    gesture.drawn = now;
    const between = (of, late) => near.reduce((sum, { plan, share }) => sum + of(plan) * share / whole, 0) + late;
    // Sides are on whole pixels, so that one that stays put never flickers.
    const dot = 1 / devicePixelRatio, snap = (value) => Math.round(value / dot) * dot;
    // The held room first, as the others make way for it. Then those that stay as they
    // are, which keep their space from the ones that change.
    const above = -board().getBoundingClientRect().top;
    const taken = [], same = (id) => near.every(({ plan }) => ["x", "y", "w", "h"].every((side) => plan.places.get(id)[side] === gesture.places.get(id)[side]));
    const others = [...gesture.tiles.keys()].filter((id) => id !== held), fixed = new Set(others.filter(same));
    let reach = 0;
    for (const id of [held, ...fixed, ...others.filter((id) => !fixed.has(id))]) {
      const tile = gesture.tiles.get(id);
      const off = leftOf(late.tiles.get(id)), mine = id === held, goal = nearest.rects.get(id), before = gesture.boxes.get(id);
      let box = ["left", "top", "width", "height"].map((key, i) => still && !mine ? goal[key] : between(({ rects }) => rects.get(id)[key], off[i]));
      if (mine) { box[2] += across.give; box[3] += down.give; taken.push(box); reach = before ? Math.max(...box.map((value, i) => Math.abs(value - before.box[i]))) : 0; }
      else if (still) taken.push(box = squeeze(box, taken));
      else box = makeWay(id, box, { near, nearest, taken, same: fixed.has(id), reach, late: off, now });
      const room = gesture.rooms.get(id), start = gesture.looks.get(id), [left, top] = box.map(snap);
      // A room that only moves keeps its exact size: rounding both of its sides would make it tremble.
      const width = Math.abs(box[2] - start.width) < 0.5 ? start.width : snap(box[0] + box[2]) - left;
      const height = Math.abs(box[3] - start.height) < 0.5 ? start.height : snap(box[1] + box[3]) - top;
      if (mine) tile.classList.toggle("is-snapped", ["left", "top", "width", "height"].every((key, i) => Math.abs(box[i] - goal[key]) < limitGive + 1));
      flows.set(id, { start: now, speed: before ? box.map((value, i) => (value - before.box[i]) / passed * 1000) : [0, 0, 0, 0] });
      const drawn = [left, top, width, height].join(), away = Math.max(above - top - height, top - above - innerHeight);
      // A little way between the two, so that no room goes back and forth.
      if (away > 700) tile.classList.add("is-far"); else if (away < 400) tile.classList.remove("is-far");
      gesture.boxes.set(id, { box, drawn });
      // Most rooms stay as they are, and cost nothing.
      if (before?.drawn === drawn && !(pictures.has(id) && !settled)) continue;
      tile.style.width = `${width}px`;
      tile.style.height = `${height}px`;
      tile.style.transform = `translate(${left}px, ${top}px)`;
      if (still) shape(tile, room, mine ? width : goal.width, mine ? height : goal.height);
      else if (pictures.has(id) || Math.abs(start.width - width) > 1 || Math.abs(start.height - height) > 1) pictures.draw(id, tile, room, width, height, { goal: start, pulled: true, crop: !mine, now });
    }
    const place = nearest.rects.get(held);
    Object.assign(slot.style, { left: `${place.left}px`, top: `${place.top}px`, width: `${place.width}px`, height: `${place.height}px` });
    board().parentElement.style.height = `${still ? nearest.height : between((plan) => plan.height, leftOf(late.height)[0])}px`;
    if (plans.size === planned) planAhead();
  }

  function update() {
    const { kind, id, x, y, atX, atY } = gesture;
    if (kind === "size") {
      const { across, down, columns, cell, w, h } = gesture;
      pull(across, atX - x + gesture.pushed, () => cell + gap, columns);
      pull(down, atY - y + scrollY - gesture.scrolled, (count) => rowSize(gesture, gesture.from.y + count), MAX_ROOM_HEIGHT);
      describe();
      if (across.count === w && down.count === h) return;
      Object.assign(gesture, { w: across.count, h: down.count });
      return;
    }
    if (gesture.columns > 1) { carry(); return; }
    const over = tileAt(atX, atY);
    // Only entering another tile moves things, so tiles never swap back and forth.
    if (over === gesture.over) return;
    gesture.over = over;
    if (!over || over === id) return;
    gesture.ids = moveRoom(gesture.ids, id, gesture.ids.indexOf(over));
    layout({ ids: gesture.ids, animate: true });
    gesture.over = tileAt(atX, atY);
  }

  // The page never gets shorter during a resize, or the room would slip away from the pointer.
  function keepHeight(height = document.documentElement.scrollHeight) {
    if (height > (gesture.height || 0)) document.body.style.minHeight = `${gesture.height = height}px`;
  }
  // A room beside the window's edge has no space to be pulled wider, so pushing
  // at the edge widens it to the left. Moving away takes hold of its corner again.
  function push(step) {
    const { atX, across, from, columns, cell } = gesture;
    if (atX >= innerWidth - 8) { if (!across.full) gesture.pushed += step; return; }
    if (!gesture.pushed) return;
    gesture.pushed = 0;
    const flush = columns - across.count;
    if (from.x <= flush) { update(); return; }
    // Where the pointer was when the corner reached the side of the board.
    const edge = gesture.x + (columns - from.x - gesture.w0) * (cell + gap);
    gesture.x = edge;
    gesture.w0 = across.count;
    gesture.from = { ...from, x: flush };
    across.rest = 0;
    update();
  }

  // Runs every frame of a drag: draws it, and keeps going while the pointer is held at the edge of the window.
  function autoScroll(now = performance.now()) {
    if (!gesture?.active) return;
    // A frame can carry an earlier time than the event that the drag began with.
    now = Math.max(now, gesture.ticked ?? now);
    if (gesture.slot) {
      // Evens out the steps in which a mouse reports where it is.
      const share = stillness.matches ? 1 : 1 - Math.exp(-Math.min(50, now - (gesture.ticked ?? now - 16)) / 12);
      gesture.atX += (gesture.toX - gesture.atX) * share;
      gesture.atY += (gesture.toY - gesture.atY) * share;
    }
    // Speeds are in pixels per 1/60 s, so that a faster screen does not go faster.
    const { atX, atY, slot } = gesture, frames = Math.min(50, now - (gesture.ticked ?? now)) / (1000 / 60);
    gesture.ticked = now;
    const near = slot ? 40 : 70, top = near - atY, bottom = atY - (innerHeight - (slot ? 40 : 90)), most = slot ? 4 : 16;
    let speed = top > 0 ? -Math.min(most, top / 4) : bottom > 0 ? Math.min(most, bottom / 4) : 0;
    if (slot) {
      // How fast the hand goes, evened out over a few frames.
      const passed = Math.max(1, frames * (1000 / 60)), went = Math.hypot(atX - (gesture.wasX ?? atX), atY - (gesture.wasY ?? atY)) / passed;
      gesture.rush = (gesture.rush || 0) + (went - (gesture.rush || 0)) * (1 - Math.exp(-passed / 30));
      Object.assign(gesture, { wasX: atX, wasY: atY });
      // The page only starts to scroll for a hand that stays at the edge.
      gesture.edge = speed && gesture.rush < quickPull ? Math.min(1, (gesture.edge || 0) + passed / 160) : 0;
      speed *= gesture.edge;
      if (speed > 0 ? gesture.down.full : gesture.down.least) speed = 0;
      push(frames * 8);
    }
    // Whole pixels only, as the page may drop the rest.
    const due = (gesture.due || 0) + speed * frames, whole = Math.trunc(due);
    gesture.due = speed ? due - whole : 0;
    // A room can grow past the end of the page, so the page gets longer with it.
    if (slot && whole > 0) keepHeight(scrollY + innerHeight + whole);
    if (whole) scrollBy({ top: whole, behavior: "instant" });
    if (slot || scrollY !== gesture.seen) update();
    gesture.seen = scrollY;
    if (slot) flow(now);
    else fly(now);
    gesture.timer = requestAnimationFrame(autoScroll);
  }

  // Takes the held tile's extras off the page and returns the gesture.
  function release() {
    const ended = gesture;
    // A resized tile glides from the size it was pulled to into its place.
    if (ended.slot) { bringForward(ended.id); carried = visible(); outlineWas = board().parentElement.offsetHeight; for (const id of ended.tiles.keys()) pictures.letGo(id); }
    gesture = null;
    cancelAnimationFrame(ended.timer);
    root.classList.remove("room-dragging", "is-pulling");
    ended.slot?.remove();
    ended.model?.layer.remove();
    ended.badge?.remove();
    ended.tile.classList.remove("is-resizing", "is-snapped", "at-widest", "at-tallest");
    if (ended.slot) for (const tile of board()?.querySelectorAll(":scope > .is-flowing") || []) {
      tile.classList.remove("is-flowing", "is-far");
      Object.assign(tile.style, { width: "", height: "", transform: "" });
    }
    try { ended.tile.releasePointerCapture(ended.pointerId); } catch {}
    return ended;
  }
  function cancel() {
    // The page is about to be redrawn with the saved change: keep things gliding.
    if (saving && board()) { carried = visible(); outlineWas = board().parentElement.offsetHeight; }
    if (!gesture) return;
    const { active, pointerId } = release();
    if (active) { calledOff = pointerId; layout({ animate: true }); }
    letGo();
  }

  // Ends all movement at once, as the rooms on the page are about to make way for those
  // of another house or account. A room can have the same id there.
  function reset() {
    if (gesture) {
      const { active, pointerId } = release();
      if (active) calledOff = pointerId;
    }
    land();
    saving = false;
    carried = outlineWas = null;
    flows.clear();
    clearTimeout(front?.timer);
    front = null;
    cancelAnimationFrame(frame?.timer);
    frame = null;
  }

  // Runs one save at a time. A save that fails puts the board back.
  async function commit(change, id, handle) {
    let ended;
    saveEnds = new Promise((resolve) => { ended = resolve; });
    saving = true;
    if (handle) moving = false;
    let saved = false;
    // A redraw empties the page for a moment, which must not scroll it to the top.
    document.body.style.minHeight = `${document.documentElement.scrollHeight}px`;
    try { saved = await change(); } finally {
      saving = false;
      ended();
      document.body.style.minHeight = "";
      if (!saved) layout({ animate: true });
    }
    if (saved && handle) focusHandle(id, handle);
    return saved;
  }

  // The click that follows a drag must not open the room.
  function ignoreClick() {
    swallowClick = true;
    setTimeout(() => { swallowClick = false; });
  }
  async function finish() {
    if (gesture.active && gesture.slot) {
      gesture.atX = gesture.toX;
      gesture.atY = gesture.toY;
      update();
    }
    const sizes = gesture.active && gesture.kind === "size" ? sizesFor(gesture.w, gesture.h) : null;
    const { active, kind, id, ids, sizes: moved } = release();
    if (!active) return;
    ignoreClick();
    if (kind === "size") {
      layout({ sizes, animate: true });
      if (sizes) await commit(() => saveSizes(sizes, id), id);
      return;
    }
    letGo();
    if (moved) await commit(() => onPlace(moved, id));
    else if (ids.some((entry, position) => entry !== getRooms()[position]?.id)) await commit(() => onOrder(ids, id));
    else layout();
  }

  window.addEventListener("pointerdown", () => { calledOff = null; swallowClick = false; }, true);
  root.addEventListener("pointerdown", (event) => {
    const bento = board();
    if (gesture || saving || event.button !== 0 || !event.isPrimary || !bento?.contains(event.target) || bento.classList.contains("has-filter")) return;
    const tile = event.target.closest("[data-tile]"), id = tile?.dataset.tile;
    if (!tile) return;
    const sizing = event.target.closest("[data-room-resize]"), grip = event.target.closest("[data-room-grip]");
    // A mouse can hold the tile anywhere that is not another control. Touch
    // needs the grip, so that a swipe over a tile still scrolls the page.
    if (!sizing && !grip && (event.pointerType !== "mouse" || event.target.closest("button:not(.card-open), [draggable=true], .tile-matches"))) return;
    if (!sizing && bento.children.length < 2 && !isSized(getRooms()[0])) return;
    land();
    gesture = { kind: sizing ? "size" : "move", tile, id, pointerId: event.pointerId, x: event.clientX, y: event.clientY,
      atX: event.clientX, atY: event.clientY, ids: getRooms().map((room) => room.id), ...shown, w: shown.places.get(id)?.w, h: shown.places.get(id)?.h };
    if (!sizing) return;
    // Prepared while the hand is still, so that the pull starts without a hitch.
    Object.assign(gesture, { from: gesture.places.get(id), plans: new Map(), hops: new Map(), across: axisAt(gesture.w), down: axisAt(gesture.h) });
    const tiles = [...board().querySelectorAll(":scope > [data-tile]")].map((entry) => [entry.dataset.tile, entry]);
    Object.assign(gesture, { tiles: new Map(tiles), boxes: new Map(), rooms: new Map(getRooms().map((room) => [room.id, room])), looks: new Map(tiles.map(([key]) => [key, restOf(key)])) });
    planFor(gesture.w, gesture.h);
    if (!stillness.matches) pictures.learn(tiles.map(([key, entry]) => ({ tile: entry, room: gesture.rooms.get(key), size: gesture.looks.get(key) })));
    const mine = gesture;
    (function prepare() { if (gesture === mine && !mine.active && planAhead()) requestAnimationFrame(prepare); })();
  });
  window.addEventListener("pointermove", (event) => {
    if (event.pointerId !== gesture?.pointerId) return;
    if (!event.buttons) { cancel(); calledOff = null; return; }
    gesture.toX = event.clientX;
    gesture.toY = event.clientY;
    if (gesture.slot) return;
    gesture.atX = gesture.toX;
    gesture.atY = gesture.toY;
    if (!gesture.active) {
      if (Math.hypot(gesture.atX - gesture.x, gesture.atY - gesture.y) < startDistance) return;
      const { atX, atY } = gesture;
      begin();
      if (gesture.slot) Object.assign(gesture, { toX: atX, toY: atY, atX: gesture.x, atY: gesture.y });
      update();
      autoScroll();
      return;
    }
    update();
  });
  window.addEventListener("pointerup", (event) => {
    // Letting go after a drag was called off is not a click either.
    if (event.pointerId === calledOff) { calledOff = null; ignoreClick(); }
    if (event.pointerId === gesture?.pointerId) finish();
  });
  window.addEventListener("pointercancel", (event) => {
    if (event.pointerId === gesture?.pointerId) cancel();
    calledOff = null;
  });
  window.addEventListener("blur", cancel);
  window.addEventListener("click", (event) => {
    if (!swallowClick) return;
    swallowClick = false;
    event.stopPropagation();
    event.preventDefault();
  }, true);
  // Photos and links would otherwise start the browser's own drag.
  root.addEventListener("dragstart", (event) => {
    if (event.target.closest?.("[data-tile]") && !event.target.closest("[draggable=true]")) event.preventDefault();
  });
  root.addEventListener("dblclick", (event) => {
    const id = event.target.closest("[data-room-resize]")?.closest("[data-tile]").dataset.tile;
    if (id && !saving && getRooms().some((room) => room.id === id && isSized(room))) commit(() => onSize(id, null), id, "data-room-resize");
  });

  window.addEventListener("keydown", (event) => {
    if (gesture?.active && event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      cancel();
      return;
    }
    const button = event.target.closest?.("[data-room-grip], [data-room-resize]"), id = button?.closest("[data-tile]")?.dataset.tile;
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!step || !id || event.ctrlKey || event.altKey || event.metaKey) return;
    event.preventDefault();
    if (gesture || saving) return;
    const from = shown.places.get(id);
    if (button.hasAttribute("data-room-grip")) {
      if (from && getRooms().some(isSized)) {
        const x = clamp(from.x + step[0], 0, shown.columns - from.w), y = clamp(from.y + step[1], 0, Math.max(from.y, lastRow(id, shown)));
        if (x !== from.x || y !== from.y) commit(() => onPlace(placeRoom(shown.places, id, { ...from, x, y }, shown.columns), id), id, "data-room-grip");
        return;
      }
      const ids = getRooms().map((room) => room.id), position = ids.indexOf(id) + step[0] + step[1];
      if (position >= 0 && position < ids.length) commit(() => onOrder(moveRoom(ids, id, position), id), id, "data-room-grip");
      return;
    }
    if (!from) return;
    const w = clamp(from.w + step[0], 1, shown.columns), h = clamp(from.h + step[1], 1, MAX_ROOM_HEIGHT);
    if (w !== from.w || h !== from.h) commit(() => saveSizes(resized(id, from, { w, h }, shown), id), id, "data-room-resize");
  }, true);
  // How many rows the window shows. If the page opened in a room, the board has
  // not been drawn yet; its top is then taken to be 160 px down, as it usually is.
  const visibleRows = () => shown?.visibleRows || arrangeRooms([{}], { columns: 1, width: innerWidth, height: innerHeight - 160 - dockSpace }).visibleRows;
  // Saves a change to the board that is made elsewhere on the page.
  async function follow(save) {
    while (saving) await saveEnds;
    if (gesture) return;
    moving = false;
    await commit(() => save);
  }
  return { layout, cancel, reset, visibleRows, follow };
}
