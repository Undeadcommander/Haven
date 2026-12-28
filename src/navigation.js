const still = matchMedia("(prefers-reduced-motion: reduce)");
const narrowBar = matchMedia("(max-width:760px)");
const rect = (el) => el?.getBoundingClientRect();
export function placeSpaces(panel, toggle) {
  const bounds = rect(toggle),
    top = bounds.bottom + 8;
  const floor = narrowBar.matches ? 92 : 12;
  panel.style.width = Math.min(350, document.documentElement.clientWidth - 20) + "px";
  const width = panel.offsetWidth;
  panel.style.top = top + "px";
  panel.style.left = Math.max(8, Math.min(bounds.left, document.documentElement.clientWidth - width - 8)) + "px";
  panel.style.maxHeight = Math.min(510, Math.max(100, innerHeight - top - floor)) + "px";
}

// Keep one live set of controls, including the current search selection, across breakpoints.
export function arrangeNavigation(root) {
  const shell = root.querySelector(".shell"),
    ribbon = root.querySelector(".ribbon");
  const anchor = root.querySelector(".space-anchor"),
    hero = root.querySelector(".hero");
  const dock = root.querySelector(".dock-wrap"),
    house = ribbon.querySelector(".house-switcher");
  const search = root.querySelector(".search-wrap"),
    add = root.querySelector(".page-add");
  if (narrowBar.matches) {
    shell.append(dock);
    if (hero) {
      hero.querySelector("h1").after(add);
      if (search) hero.append(search);
    } else {
      const row = root.querySelector(".room-switcher");
      const strip = document.createElement("div");
      strip.className = "room-strip";
      row.before(strip);
      strip.append(anchor, row);
    }
  } else {
    const strip = root.querySelector(".room-strip");
    if (strip) strip.replaceWith(strip.querySelector(".room-switcher"));
    house.after(anchor);
    if (hero) hero.append(add);
    if (search) house.before(search);
    ribbon.querySelector(".brand").after(dock);
  }
}

export function createNavigation(root) {
  let previous, current, index, view, roomMode, itemPage, activeHouseId, highlight;
  let returnY = 0;
  const active = () => !still.matches;
  const ease = "cubic-bezier(.19,.82,.23,1)";
  function motion(el, frames, duration, easing = ease, delay = 0, cleanup) {
    if (!active() || !el || !el.animate) {
      cleanup?.();
      return;
    }
    const a = el.animate(frames, {
      id: "haven-nav",
      duration,
      easing,
      delay,
      fill: el.classList.contains("depth-history") ? "both" : "backwards",
    });
    if (cleanup) a.onfinish = a.oncancel = cleanup;
    return a;
  }
  function clean() {
    cancelAnimationFrame(chipFrame);
    root.querySelectorAll("[data-depth]").forEach((el) => delete el.dataset.depth);
    document.querySelectorAll(".transition-copy,.reveal-window,.reveal-indicator").forEach((el) => el.remove());
    root.querySelectorAll(".dock-pill").forEach((el) => el.remove());
    root.querySelectorAll(".sliding").forEach((el) => el.classList.remove("sliding"));
    document
      .getAnimations()
      .filter((a) => a.id === "haven-nav")
      .forEach((a) => a.cancel());
  }

  const onscreen = (r) =>
    r && r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
  function copy(el) {
    const ghost = el.cloneNode(true);
    ghost.classList.add("transition-copy");
    ghost.removeAttribute("id");
    ghost.querySelectorAll("[id]").forEach((n) => n.removeAttribute("id"));
    ghost.setAttribute("aria-hidden", "true");
    ghost.inert = true;
    // The live page owns the document heading and form controls during the transition.
    for (const heading of ghost.querySelectorAll("h1")) {
      const label = document.createElement("div");
      label.className = "transition-title";
      label.textContent = heading.textContent;
      heading.replaceWith(label);
    }
    ghost.querySelectorAll("input,textarea,select").forEach((control) => control.removeAttribute("name"));
    return ghost;
  }
  const groupSelectors = [
    ".segmented",
    ".dock",
    ".room-switcher",
    ".container-chips",
    '[aria-label="Filter containers by room"]',
  ];
  const selected = (group) => group?.querySelector("button:is([aria-pressed=true],[aria-current])");
  function sliderBoxes() {
    return groupSelectors.map((s) => {
      const g = root.querySelector(s),
        b = selected(g),
        r = rect(b);
      if (!onscreen(r)) return;
      return { x: r.left - rect(g).left, w: r.width, name: b.textContent };
    });
  }
  // Only the full-height fill moves. All three buttons keep their layout,
  // original SVG and label, focus ring and pointer target.
  function glideDock(g, b, prev) {
    const group = rect(g),
      target = rect(b);
    const dest = { x: target.left - group.left, w: target.width };
    const distance = Math.abs(prev.x + prev.w / 2 - dest.x - dest.w / 2);
    if (distance < 0.25 && Math.abs(prev.w - dest.w) < 0.25) return;
    const ms = Math.round(345 + Math.min(1, distance / (group.width * 0.65)) * 95);
    const curve = "cubic-bezier(.32,.09,.25,1)";
    const pill = document.createElement("span");
    pill.className = "dock-pill";
    pill.inert = true;
    pill.setAttribute("aria-hidden", "true");
    Object.assign(pill.style, {
      left: -g.clientLeft + "px",
      top: target.top - group.top - g.clientTop + "px",
      height: target.height + "px",
      width: dest.w + "px",
      transform: "translateX(" + dest.x + "px)",
    });
    const delta = dest.x - prev.x,
      deltaRight = delta + dest.w - prev.w;
    // A small lead on the front edge avoids framing an intervening menu as
    // the selected tab. Both edges stay monotonic even on a reversal.
    const stretch =
      delta * deltaRight > 0
        ? Math.min(Math.abs(delta) * 0.14, Math.abs(deltaRight) * 0.14, group.width * 0.044)
        : 0;
    const steps = Array.from({ length: 33 }, (_, i) => {
      const p = i / 32,
        lead = 4 * p * (1 - p) * stretch;
      return { offset: p, x: prev.x + p * delta - lead, w: prev.w + (dest.w - prev.w) * p + 2 * lead };
    });
    // Keep the real glyphs in place. Compensate the contrast blend as each
    // icon or word passes from the dock surface onto the selection color.
    const theme = document.documentElement.dataset.theme;
    const [idle, covered] =
      theme === "graphite"
        ? [
            [212, 215, 221],
            [188, 158, 104],
          ]
        : theme === "evergreen"
          ? [
              [197, 228, 206],
              [131, 157, 113],
            ]
          : theme === "harbor"
            ? [
                [175, 158, 133],
                [255, 255, 255],
              ]
            : [
                [173, 154, 165],
                [255, 255, 255],
              ];
    if (narrowBar.matches)
      for (const el of g.querySelectorAll("button > :is(svg,span)")) {
        const r = rect(el),
          left = r.left - group.left,
          right = r.right - group.left;
        if (!r.width) continue;
        const colors = steps.map(({ offset, x, w }) => {
          const amount = Math.min(1, Math.max(0, (Math.min(right, x + w) - Math.max(left, x)) / r.width));
          const t = 1 - Math.pow(1 - amount, 2.2);
          return {
            offset,
            color: "rgb(" + idle.map((v, i) => Math.round(v + (covered[i] - v) * t)).join(",") + ")",
          };
        });
        if (colors.some((k) => k.color !== colors[0].color)) motion(el, colors, ms, curve);
      }
    g.prepend(pill);
    motion(
      pill,
      steps.map(({ offset, x, w }) => ({ offset, transform: "translateX(" + x + "px)", width: w + "px" })),
      ms,
      curve,
      0,
      () => pill.remove(),
    );
  }
  function slidePills(old) {
    groupSelectors.forEach((s, i) => {
      const g = root.querySelector(s),
        b = selected(g),
        r = rect(b),
        prev = old[i];
      if (!active() || !prev || !onscreen(r) || prev.name === b.textContent) return;
      if (g.matches(".dock")) {
        glideDock(g, b, prev);
        return;
      }
      const bg = getComputedStyle(b).backgroundColor;

      // Keep the live label, focus ring and hit area in one place.
      const dx = prev.x - (r.left - rect(g).left);
      if (g.matches(".segmented")) {
        const indicator = document.createElement("i");
        indicator.className = "reveal-indicator";
        indicator.setAttribute("aria-hidden", "true");
        indicator.style.backgroundColor = bg;
        b.prepend(indicator);
        b.classList.add("sliding");
        motion(
          indicator,
          [{ transform: "translateX(" + dx + "px) scaleX(" + prev.w / r.width + ")" }, { transform: "none" }],
          190,
          ease,
          0,
          () => {
            indicator.remove();
            if (!b.querySelector(".reveal-indicator")) b.classList.remove("sliding");
          },
        );
      } else if (!g.matches(".container-chips")) {
        motion(b, [{ scale: ".971" }, { scale: "1" }], 160);
      }
    });
  }
  const area = () => root.querySelector(".studio-grid,.studio-body") || root.querySelector("main");
  let tapped;
  const entryChips = new Map();
  function boxFor(surface, id) {
    const origin = tapped?.dataset.open === id && surface.contains(tapped) ? tapped : null;
    const key = JSON.stringify([current, id]);
    const options = [
      ...surface.querySelectorAll(
        ".column-open,.card-open,.deeper .pill,.tree-open,.container-chips .chip,.pill[data-open]",
      ),
    ].filter((el) => el.dataset.open === id && onscreen(rect(el)) && !el.closest(".transition-copy"));
    const el =
      origin || options.find((el) => el.matches(".container-chips .chip") === !!entryChips.get(key)) || options[0];
    if (origin) entryChips.set(JSON.stringify([previous.current, id]), origin.matches(".container-chips .chip"));
    return rect(el?.closest(".nested,.column,.room-card,.tree-row") || el);
  }
  function scene(el) {
    const ghost = copy(el);
    ghost
      .querySelectorAll(".room-tools,.popover,.search-results,.transition-copy")
      .forEach((node) => node.remove());
    ghost.querySelectorAll(".chip-row").forEach((row, i) => {
      row.dataset.startScroll = el.querySelectorAll(".chip-row")[i].scrollLeft;
    });
    ghost.style.backgroundColor = "var(--page)";
    ghost.style.boxSizing = "border-box";
    return ghost;
  }

  function beforeRender() {
    const old = previous;
    if (!old || !active() || old.house !== activeHouseId) return;
    if (old.view === view && old.mode === roomMode && old.current === current && old.page === itemPage) return;
    const movingFill = root.querySelector(".dock-pill");
    const pill = movingFill && {
      x: rect(movingFill).left - rect(movingFill.parentElement).left,
      w: rect(movingFill).width,
    };
    const moving = area();
    const atTap = moving && current && boxFor(moving, current);
    const edge = root.querySelector(".reveal-edge");
    old.edge = rect(edge);
    old.board = rect(moving?.querySelector(".board"));
    old.chipOffset = moving?.querySelector(".container-chips")?.scrollLeft;
    clean();

    const surface = area();
    if (!surface) return;
    old.pills = sliderBoxes();
    old.r = rect(surface);
    old.source = atTap;
    if (pill && old.pills[1]) Object.assign(old.pills[1], pill);
    const room = (id) => id && index.byId.get(id)?.parentId === null;
    old.enter = !old.current && room(current) && !highlight;
    old.leave = room(old.current) && !current && view === "rooms";
    if (old.enter || old.leave) old.plane = scene(surface);
    return old;
  }

  const parentScroll = new Map();
  function revealScroll(old, next, index) {
    if (old === next) return 0;
    if (!old && next && view === "rooms") returnY = scrollY;
    if (old && !next && index.byId.get(old)?.parentId === null) return returnY;
    if (old && next && index.contains(old, next)) parentScroll.set(old, scrollY);
    return next && old && index.contains(next, old) ? parentScroll.get(next) || 0 : 0;
  }
  function visibleBox(r) {
    if (!onscreen(r)) return null;
    const x = Math.max(0, r.left),
      right = Math.min(innerWidth, r.right);
    const y = Math.max(0, r.top),
      bottom = Math.min(innerHeight, r.bottom);
    return right - x > 3 && bottom - y > 3 ? { x, y, w: right - x, h: bottom - y } : null;
  }
  function contentIn(surface) {
    return surface.querySelector(".board,.item-grid,.card-grid,.item-list,.empty-card,.bento-canvas") || surface;
  }
  const revealEase = "cubic-bezier(.29,.15,.21,1)";
  let chipFrame = 0;
  function followChips(surface, old, ms) {
    const row = surface.querySelector(".container-chips");
    if (!row?.offsetWidth || old.chipOffset == null) return;
    const target = row.scrollLeft,
      start = old.chipOffset;
    if (Math.abs(target - start) < 2) return;
    const span = ms,
      begin = performance.now();
    const cancel = () => cancelAnimationFrame(chipFrame);
    for (const evt of ["pointerdown", "wheel", "keydown"])
      row.addEventListener(evt, cancel, { once: true, passive: true });
    row.scrollLeft = start;
    function follow(t) {
      if (!row.isConnected) return;
      const p = Math.max(0, Math.min(1, (t - begin) / span));
      row.scrollLeft = start + (target - start) * p * p * (3 - 2 * p);
      if (p < 1) chipFrame = requestAnimationFrame(follow);
    }
    chipFrame = requestAnimationFrame(follow);
  }
  function revealContent(el, point, back, ms = 300) {
    const r = rect(el);
    const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
    const pivot = point
      ? clamp(point.x + point.w / 2 - r.left, 0, r.width) +
        "px " +
        clamp(point.y + point.h / 2 - r.top, 0, r.height) +
        "px"
      : "50% 20%";
    const start = {
      opacity: point ? (back ? 0.45 : 0.32) : 0.58,
      scale: point ? (back ? ".984" : ".963") : "1",
      transformOrigin: pivot,
    };
    motion(el, [start, { opacity: 1, scale: "1", transformOrigin: pivot }], ms, revealEase);
  }
  function unfold(surface, old, up, side) {
    const content = contentIn(surface);
    const anchor = up ? boxFor(surface, old.current) : old.source;
    const point = !side && visibleBox(anchor);
    const end = visibleBox(rect(content));
    const ms = up ? 440 : 480;
    if (old.current && current && old.current !== current && !side) {
      followChips(surface, old, ms);
      motion(root.querySelector(".studio-title"), [{ opacity: 0.52 }, { opacity: 1 }], 320, revealEase);
    }
    if (!point || !end || highlight || !current || (old.mode === "grid" && current === old.current)) {
      if (!highlight) revealContent(content, null, false);
      return;
    }
    const host = root.querySelector(".studio"),
      h = rect(host);
    const color = index.byId.get(up ? old.current : current)?.color;
    // Start a reversal at the shape that was visible when Back was pressed.
    const from = visibleBox(old.edge) || (up ? visibleBox(old.board) || end : point),
      to = up ? point : end;
    // Confine the color to the actual card silhouettes, even where the scan
    // panel is shorter than the adjacent column. Nothing covers the controls.
    const panels = content.matches(".board,.item-grid") ? [...content.children] : [content];
    for (const r of panels.map(rect).filter(onscreen)) {
      const windowEl = document.createElement("div");
      windowEl.className = "reveal-window";
      windowEl.setAttribute("aria-hidden", "true");
      Object.assign(windowEl.style, {
        left: r.x - h.x - host.clientLeft + "px",
        top: r.y - h.y - host.clientTop + "px",
        width: r.width + "px",
        height: r.height + "px",
      });
      const edge = document.createElement("div");
      edge.className = "reveal-edge";
      if (color) edge.classList.add(color);
      const shape = (box) => ({
        transform:
          "translate3d(" +
          (box.x - r.x) +
          "px," +
          (box.y - r.y) +
          "px,0) scale(" +
          box.w / end.w +
          "," +
          box.h / end.h +
          ")",
      });
      Object.assign(edge.style, { width: end.w + "px", height: end.h + "px" });
      windowEl.append(edge);
      host.prepend(windowEl);
      motion(edge, [shape(from), shape(to)], ms, revealEase, 0, () => windowEl.remove());
      motion(
        edge,
        up
          ? [{ opacity: 0.24 }, { opacity: 0.74, offset: 0.57 }, { opacity: 0 }]
          : [{ opacity: 0.86 }, { opacity: 0.73, offset: 0.45 }, { opacity: 0 }],
        ms,
        "linear",
      );
    }
    revealContent(content, point, up, ms);
    if (up) {
      const links = [
        ...surface.querySelectorAll(".column-open,.card-open,.deeper .pill,.tree-open,.container-chips .chip"),
      ].filter((e) => e.dataset.open === old.current && onscreen(rect(e)));
      const link =
        links.find(
          (e) => e.matches(".container-chips .chip") === !!entryChips.get(JSON.stringify([current, old.current])),
        ) || links[0];
      const card = link?.closest(".nested,.column,.room-card,.tree-row") || link;
      if (card)
        motion(
          card,
          [
            { outline: "2px solid transparent", outlineOffset: "1px" },
            { outline: "2px solid var(--tone, var(--accent))", outlineOffset: "1px", offset: 0.64 },
            { outline: "2px solid transparent", outlineOffset: "1px" },
          ],
          620,
          "ease-in-out",
        );
    }
  }
  function depth(surface, old, back) {
    const ghost = old.plane;
    if (!ghost) return;
    const ms = 340,
      curve = "cubic-bezier(.23,.72,.23,1)";
    // Only the departing view is a picture. The destination's geometry and its
    // interactive controls always share the same transform.
    const frame = document.createElement("div");
    frame.className = "transition-copy depth-history";
    frame.setAttribute("aria-hidden", "true");
    const prev = old.r,
      now = rect(surface);
    Object.assign(frame.style, {
      position: "fixed",
      left: prev.left + "px",
      top: prev.top + "px",
      width: prev.width + "px",
      height: prev.height + "px",
      zIndex: back ? "12" : "1",
      overflow: "hidden",
      background: "var(--page)",
      pointerEvents: "none",
    });
    Object.assign(ghost.style, {
      position: "absolute",
      left: 0,
      top: 0,
      width: "100%",
      height: "100%",
      zIndex: "auto",
    });
    frame.append(ghost);
    surface.parentElement.append(frame);
    for (const row of ghost.querySelectorAll("[data-start-scroll]")) row.scrollLeft = +row.dataset.startScroll;
    const front = back ? frame : surface,
      base = back ? surface : frame;
    const height = back ? prev : now;
    const distance = Math.max(90, innerHeight - height.top + 12);
    const flat = { transform: "scale(1)", opacity: 1, borderRadius: "0px", transformOrigin: "50% 0" };
    const away = { transform: "scale(.925)", opacity: 0.43, borderRadius: "18px", transformOrigin: "50% 0" };
    const settled = {
      transform: "perspective(1100px) translateY(0px) rotateX(0deg)",
      borderRadius: "0px",
      boxShadow: "0 0 0 transparent",
    };
    const below = {
      transform: "perspective(1100px) translateY(" + distance + "px) rotateX(4deg)",
      borderRadius: "22px",
      boxShadow: "0 -10px 32px rgb(0 0 0 / .32)",
    };
    // A stable pivot prevents tall phone boards swinging below the fold.
    for (const step of [settled, below]) step.transformOrigin = "50% " + Math.min(height.height, distance) + "px";
    const ticket = String(++depthId);
    surface.dataset.depth = ticket;
    const done = () => {
      frame.remove();
      if (surface.dataset.depth === ticket) delete surface.dataset.depth;
    };
    motion(base, back ? [away, flat] : [flat, away], ms, back ? "ease-out" : curve);
    motion(
      front,
      back ? [settled, below] : [below, settled],
      ms,
      back ? "cubic-bezier(.44,0,.4,1)" : curve,
      0,
      done,
    );
  }
  let depthId = 0;
  function afterRender(old) {
    previous = { view, current, mode: roomMode, page: itemPage, house: activeHouseId };
    if (!old || !active() || !old.pills) return;
    const up = old.current !== current && (!current || (old.current && index.contains(current, old.current)));
    const rooms = index.children.get(null) || [],
      rank = (id) => rooms.findIndex((r) => r.id === id);
    const side =
      old.mode !== roomMode || (!current && !old.current) || (rank(current) >= 0 && rank(old.current) >= 0);
    const surface = area();
    if (current && old.current && !up && !side && !old.source && old.current !== current) {
      old.source = rect(root.querySelector(".container-chips [aria-current=true]"));
    }
    if (old.enter || old.leave) depth(surface, old, old.leave);
    else if (old.current && !current && view !== "rooms")
      motion(surface, [{ opacity: 0.42 }, { opacity: 1 }], 310, "cubic-bezier(.27,.22,.25,1)");
    else if (old.current || current) unfold(surface, old, up, side);
    else if (old.view !== view)
      motion(surface, [{ opacity: 0.42 }, { opacity: 1 }], 310, "cubic-bezier(.27,.22,.25,1)");
    else listMotion();
    slidePills(old.pills);
  }

  function listMotion() {
    const el = root.querySelector("[data-list],.items-section");
    if (el && active()) revealContent(contentIn(el), null, false);
  }
  root.addEventListener(
    "click",
    (event) => {
      tapped = event.target.closest("button");
      queueMicrotask(() => {
        tapped = null;
      });
    },
    true,
  );
  const reset = () => {
    clean();
    previous = null;
    index = null;
    parentScroll.clear();
    entryChips.clear();
    returnY = 0;
  };
  // A preference or layout change interrupts motion but preserves the current route.
  still.addEventListener("change", clean);
  return {
    before(ctx) {
      ({ current, index, view, roomMode, itemPage, activeHouseId, highlight } = ctx);
      return beforeRender();
    },
    after: afterRender,
    revealScroll,
    listMotion,
    interrupt: clean,
    reset,
  };
}
