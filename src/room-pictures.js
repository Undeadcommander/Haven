// Keeps a room's picture and words steady while its tile changes size.
// During a pull, a tile keeps the look that it had: its picture is a window on a
// drawing that keeps its scale, unless the tile gets far larger or smaller, and its
// words stay where they are. Once the tile
// is on its way to a size to rest at, all of it goes over to the look for that size,
// in one movement. Looks are measured on hidden copies. Pictures are drawn with a
// transform and a clip, as those are not rounded to whole pixels.
const art = { w: 240, h: 136 }, fadeOut = 0.07, fadeIn = 0.2;
const clamp = (value, low = 0, high = 1) => Math.max(low, Math.min(high, value));
const parts = ["title", "note", "foot", "pills"];

export function roomPictures({ isStill, getRest, shape }) {
  const states = new Map();
  let looks = new WeakMap(), timer = 0;
  const animated = (tile) => tile.getAnimations().some((animation) => animation.id === "tile-move" && animation.playState !== "finished");
  const agree = (a, b) => parts.every((part) => a.signs[part] === b.signs[part]);

  function pictureOf(tile) {
    const image = tile.querySelector(".card-image"), element = image.firstElementChild, photo = element.localName === "img";
    const ratio = photo && element.naturalWidth ? element.naturalHeight / element.naturalWidth : art.h / art.w;
    return { image, element, photo, w: art.w, h: art.w * ratio };
  }

  function hiddenCopy(tile, room, { width, height, shapeWidth, shapeHeight }) {
    const copy = tile.cloneNode(true);
    copy.removeAttribute("data-tile");
    copy.classList.remove("is-flowing", "is-far", "is-resizing", "is-held", "is-snapped");
    copy.classList.add("room-drag-copy");
    tidy(copy);
    copy.style.cssText = `width: ${width}px; height: ${height}px`;
    shape(copy, room, shapeWidth, shapeHeight);
    return copy;
  }
  function hiddenLayer(copies) {
    const layer = document.createElement("div");
    layer.className = "bento room-drag-layer";
    layer.style.visibility = "hidden";
    layer.inert = true;
    layer.append(...copies);
    document.body.append(layer);
    return layer;
  }
  const keyOf = ({ width, height }) => `${width.toFixed(1)}/${height.toFixed(1)}`;
  // How tiles look at rest at these sizes. All are measured in one go, as each go
  // makes the browser lay out the page.
  function learn(wanted) {
    const missing = new Map();
    for (const { tile, room, size } of wanted) {
      if (!looks.has(tile)) looks.set(tile, new Map());
      const known = looks.get(tile), key = keyOf(size);
      if (known.has(key)) continue;
      const entry = { known, key, size, copy: hiddenCopy(tile, room, size) };
      known.set(key, null);
      missing.set(entry.copy, entry);
    }
    if (!missing.size) return;
    const layer = hiddenLayer(missing.keys());
    for (const { known, key, size, copy } of missing.values()) known.set(key, readLook(copy, size));
    // Where the name starts once the picture no longer takes any space.
    for (const copy of missing.keys()) copy.querySelector(".card-image").classList.add("is-gliding");
    for (const { known, key, copy } of missing.values())
      known.get(key).start = copy.querySelector(".card-title").getBoundingClientRect().top - copy.getBoundingClientRect().top;
    layer.remove();
  }
  function readLook(copy, size) {
    const at = copy.getBoundingClientRect(), box = (element) => {
      const rect = element?.getBoundingClientRect();
      return rect?.width ? { left: rect.left - at.left, top: rect.top - at.top, width: rect.width, height: rect.height } : null;
    };
    const kind = pictureOf(copy), image = box(kind.image), title = box(copy.querySelector(".card-title")), count = box(copy.querySelector(".count-pill"));
    const note = box(copy.querySelector(".card-note")), foot = box(copy.querySelector(".tile-foot")), pills = box(copy.querySelector(".tile-containers"));
    const wide = copy.classList.contains("is-wide"), large = copy.classList.contains("is-large"), across = image.width / kind.w, down = image.height / kind.h;
    // Words with the same sign look the same, apart from where they are as a whole.
    const spot = (item) => item && `${Math.round(item.left)},${Math.round(item.top)}`;
    const labels = [...copy.querySelectorAll(".tile-containers > *")].map(box).map((label) => label && spot({ left: label.left - pills.left, top: label.top - pills.top }));
    const signs = {
      title: `${wide} ${large} ${Math.round(title.height)} ${count && spot({ left: count.left - title.left, top: count.top - title.top })}`,
      note: `${wide} ${large} ${note && `${Math.round(note.height)} ${note.height > 24 ? Math.round(note.width) : ""}`}`,
      foot: `${wide}`, pills: `${wide} ${copy.dataset.fitted} ${labels.join(" ")}`,
    };
    return { ...size, wide, signs, photo: kind.photo, empty: copy.classList.contains("is-empty"),
      picture: [image.left, image.top, image.width, image.height], zoom: Math.log(kind.photo ? Math.max(across, down) : Math.min(across, down)),
      titleGap: title.top - image.top - image.height, title: title.width, noteLeft: note?.left || 0, note: note?.width || 0, foot: foot?.height || 0, pills: pills?.width || 0 };
  }
  // The same look, a little larger or smaller than where it rests.
  // Beside words, a picture shares the change in width with them. In an empty room
  // the few words go first, and the picture keeps its width for as long as it fits.
  const stretched = ({ picture: [left, top, w, h], wide, empty, ...look }, width, height) => {
    const share = !wide ? 1 : !empty ? 0.55 : width > look.width ? 1 : 0;
    return [left, top, Math.max(1, w + (width - look.width) * share), Math.max(1, h + height - look.height)];
  };
  // How much a drawing changes scale in a picture this many times the size that it was
  // made for, both as logarithms: hardly at all until it is about twice that size, then nearly as much as the tile.
  const bend = (value) => Math.log1p(Math.exp(12 * (value - 0.69))) / 12;
  const eased = (times) => 0.85 * (bend(times) - bend(-times));
  // A difference that is left to fade, so that nothing changes place in one frame.
  const remaining = ({ off, time }) => { const x = 23 * time; return off * (1 + x) * Math.exp(-x); };

  // Draws a tile at a size on its way to `goal`, the size that it has the look of.
  // `from` is the size that it rested at before. The picture of a room that makes way
  // (`crop`) is only cut off, as it would otherwise zoom out and in with each pull.
  function draw(key, tile, room, width, height, { goal = getRest(key), from = goal, pulled = false, crop = states.get(key)?.crop ?? false, now = performance.now() } = {}) {
    if (isStill() || !goal) { clear(key, tile); return; }
    learn([goal, from].map((size) => ({ tile, room, size })));
    const lookAt = (size) => looks.get(tile).get(keyOf(size)), at = (look) => {
      const picture = stretched(look, width, height);
      const times = Math.log(Math.min(picture[2] / art.w, picture[3] / art.h)) - look.zoom;
      return [...picture, look.zoom + (look.photo ? 0 : eased(crop ? Math.max(0, times) : times))];
    };
    const look = lookAt(goal), picture = at(look), none = () => ({ off: 0, time: 0 });
    let state = states.get(key);
    if (!state) {
      const words = lookAt(from);
      states.set(key, state = { now, goal: keyOf(from), drawn: at(words), words, foot: words.foot, shift: picture.map(none), slide: none(), said: { title: 1, note: 1, foot: 1, pills: 1 } });
    }
    const time = clamp(now - state.now, 0, 50) / 1000;
    // Slow frames must not use up most of it at once.
    for (const shift of [...state.shift, state.slide]) shift.time += Math.min(time, 0.02);
    // With another goal, the picture goes on from where it was.
    if (state.goal !== keyOf(goal)) state.shift = picture.map((value, i) => ({ off: state.drawn[i] - value, time: 0 }));
    Object.assign(state, { tile, room, now, pulled, crop, look, goal: keyOf(goal) });
    state.shift.forEach((shift, i) => { picture[i] += remaining(shift); });
    // The tile can shrink faster than that fades, and must not cut its picture off.
    picture[2] = clamp(picture[2], 1, Math.max(1, width - 2 * picture[0]));
    picture[3] = clamp(picture[3], 1, Math.max(1, height - 2 * picture[1]));
    state.drawn = picture;

    const last = state.words;
    let words = last;
    // Hidden words can change place unseen.
    if (agree(words, look) || parts.every((part) => words.signs[part] === look.signs[part] || state.said[part] < 0.02)) {
      if (words.wide !== look.wide) state.foot = look.foot;
      words = state.words = look;
    }
    state.foot += ((look.wide === words.wide ? look : words).foot - state.foot) * (1 - Math.exp(-time / 0.03));
    // How much of their space the picture takes from the words.
    const takenFrom = ({ picture: [x, y, w, h], ...rest }) => rest.wide ? rest.width - x - w - (width - picture[0] - picture[2])
      : rest.height - y - h - rest.foot - (height - picture[1] - picture[3] - state.foot);
    const backOf = (words) => Math.max(0, takenFrom(words) - (words.wide ? 80 : 22));
    const taken = takenFrom(words);
    // Words that stay in view slide along when others change place.
    if (words.wide !== last.wide) state.slide = { off: 0, time: 0 };
    else if (Math.abs(backOf(last) - backOf(words)) > 0.5) state.slide = { off: remaining(state.slide) + backOf(last) - backOf(words), time: 0 };
    const space = words.wide ? clamp(1 - (taken - 50) / 30) : clamp(1 - (taken - 4) / 18);
    for (const part of parts) {
      const from = state.said[part], fits = words.signs[part] === look.signs[part] ? space : 0, to = fits;
      state.said[part] = to < from ? Math.max(to, from - time / fadeOut) : Math.min(to, from + time / fadeIn);
    }
    paint(state, words, picture, Math.exp(picture[4]), backOf(words) + remaining(state.slide), width);
    // Not before the frame that follows, when the tile may still have a way to go.
    timer ||= requestAnimationFrame(loop);
  }

  // Reads nothing from the page, so that the browser lays it out once a frame.
  function paint({ tile, room, said, foot }, words, [left, top, wide, tall], size, back, width) {
    const { image, element, photo, w, h } = pictureOf(tile), title = tile.querySelector(".card-title"), note = tile.querySelector(".card-note");
    shape(tile, room, words.shapeWidth, words.shapeHeight);
    image.classList.add("is-gliding");
    const panel = left + wide - 1 - back;
    if (words.wide) tile.style.setProperty("--panel", `${panel}px`); else tile.style.removeProperty("--panel");
    if (words.foot) {
      Object.assign(tile.querySelector(".tile-foot").style, { height: `${foot}px`, overflow: "hidden", opacity: said.foot });
      Object.assign(tile.querySelector(".tile-containers").style, { width: `${words.pills}px`, opacity: said.pills });
    }
    // The text keeps the lines that it has at rest, rather than wrapping anew each frame.
    const transform = words.wide ? "" : `translateY(${top + tall + words.titleGap - back - words.start}px)`;
    Object.assign(title.style, { width: `${words.title}px`, opacity: said.title, transform });
    if (note) {
      const over = words.noteLeft + words.note + (words.wide ? panel + 1 - words.picture[0] - words.picture[2] : 0) - (width - 14);
      Object.assign(note.style, { width: words.note ? `${words.note}px` : "", opacity: said.note, transform, clipPath: words.note && over > 0 ? `inset(0 ${over}px 0 0)` : "" });
    }
    if (photo) size = Math.max(size, wide / w, tall / h);
    // A room's drawing goes on past its middle part, on a wall of one colour.
    const past = (length, side) => photo ? 0 : Math.max(2, Math.ceil((length / size / side - 1) / 2));
    const across = past(wide, w), down = past(tall, h), x = left + wide / 2 - (w / 2) * size, y = top + tall / 2 - (h / 2) * size;
    if (!photo) element.setAttribute("viewBox", `${-w * across} ${-h * down} ${w * (across * 2 + 1)} ${h * (down * 2 + 1)}`);
    const side = `${((left - x) / size + w * across).toFixed(3)}px`, edge = `${((top - y) / size + h * down).toFixed(3)}px`;
    Object.assign(element.style, { inset: "0 auto auto 0", width: `${w * (across * 2 + 1)}px`, height: `${h * (down * 2 + 1)}px`, transformOrigin: "0 0",
      transform: `translate(${(x - w * across * size - words.picture[0]).toFixed(3)}px, ${(y - h * down * size - words.picture[1]).toFixed(3)}px) scale(${size.toFixed(5)})`,
      clipPath: `inset(${edge} ${side} round ${(13 / size).toFixed(3)}px)` });
  }
  function tidy(tile) {
    const { image, element } = pictureOf(tile);
    if (!image.classList.contains("is-gliding")) return;
    image.classList.remove("is-gliding");
    element.removeAttribute("style");
    if (element.viewBox) element.setAttribute("viewBox", `0 0 ${art.w} ${art.h}`);
    tile.style.removeProperty("--panel");
    tile.style.minHeight = "";
    for (const words of tile.querySelectorAll(".card-title, .card-note, .tile-foot, .tile-containers")) words.removeAttribute("style");
  }
  function clear(key, tile = states.get(key)?.tile) {
    states.delete(key);
    if (tile) tidy(tile);
  }
  // A tile that is in its place already keeps its row open while its words return.
  const hold = (key, tile, going) => { tile.style.minHeight = going ? "" : `${getRest(key)?.height || 0}px`; };
  // Follows the tiles that are gliding to a place, until they and their words are there.
  function loop(now) {
    timer = 0;
    const moving = [];
    for (const [key, state] of states) {
      if (!state.tile.isConnected) { if (now - state.now > 400) states.delete(key); }
      else if (!state.pulled && typeof key === "string") {
        const going = animated(state.tile);
        moving.push({ key, state, going, box: !going && getRest(key) || state.tile.getBoundingClientRect() });
      }
    }
    for (const { key, state, going, box } of moving) {
      const { tile, room } = state;
      hold(key, tile, going);
      draw(key, tile, room, box.width, box.height, { now });
      state.arrived = going ? null : state.arrived ?? now;
      const done = agree(state.words, state.look) && Math.abs(state.foot - state.words.foot) < 0.5
          && [...state.shift.slice(0, 4), state.slide].every((shift) => Math.abs(remaining(shift)) < 0.5) && parts.every((part) => state.said[part] > 0.99);
      if (going || (!done && now - state.arrived < 1000)) continue;
      const { shapeWidth, shapeHeight } = state.look;
      clear(key);
      shape(tile, room, shapeWidth, shapeHeight);
    }
    if (states.size) timer ||= requestAnimationFrame(loop);
  }
  return {
    clear, tidy, draw, learn, forget() { looks = new WeakMap(); }, has: (key) => states.has(key),
    letGo(key) { const state = states.get(key); if (state) state.pulled = false; },
    // Draws tiles at the sizes that they start their glide with. `from` is the size
    // that they rested at until now.
    follow(tiles) {
      const list = tiles.map(([key, tile, room, from]) => ({ key, tile, room, from, goal: getRest(key), box: tile.getBoundingClientRect() }));
      if (!isStill()) learn(list.flatMap(({ tile, room, from, goal }) => [from, goal].filter(Boolean).map((size) => ({ tile, room, size }))));
      for (const { key, tile, room, from, goal, box } of list) {
        draw(key, tile, room, box.width, box.height, { goal, from });
        if (states.has(key)) hold(key, tile, animated(tile));
      }
    },
  };
}
