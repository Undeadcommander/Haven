// Markup for each screen. These functions only read; main.js owns state and actions.
import { dropdownChevron, icon, esc, plural } from "./ui.js";
import { locationImage, itemImage, imageOf } from "./location-images.js";
import { filterContainers, filterItems, groupHasItems, groupRooms, itemGroups, searchRooms } from "./store.js";
import { currentTheme, themes } from "./themes.js";

export const ITEMS_PER_PAGE = 100;
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
// A board column previews its contents; opening the container shows the rest.
const COLUMN_ITEMS = 20, NESTED_GROUPS = 8, NESTED_ITEMS = 6;
const defaultRoomImage = () => locationImage("living");
const roomImage = (room) => locationImage(imageOf(room)) || defaultRoomImage();
const note = (location, className) => location.description ? `<span class="${className}">${esc(location.description)}</span>` : "";
const scanLabel = (count) => `3D scan · ${plural(count, "pin")}`;
const pinCount = (index, scan) => index.markersByScan.get(scan?.id)?.length || 0;

export function pinnedItems(state) {
  return new Set((state.markers || []).filter((marker) => marker.kind === "item").map((marker) => marker.targetId));
}

export function headerView({ inRoom, query, houseSwitcher, navigation }) {
  const theme = currentTheme();
  return `<header class="ribbon">
    <button class="brand" data-home aria-label="Haven home">${icon("home")}<span>haven<span class="brand-dot">.</span></span></button>
    ${navigation}
    ${houseSwitcher}
    <div class="pop-anchor space-anchor">
      <button class="tool-button" data-pop-toggle="spaces" aria-expanded="false" aria-label="Spaces" title="Browse spaces">${icon("tree")}<span>Spaces</span>${dropdownChevron}</button>
      <div class="spaces" data-pop="spaces" role="group" aria-label="Spaces" hidden><div class="spaces-head"><h2>Spaces</h2><button class="icon-button" data-add-root aria-label="Add a room" title="Add a room">${icon("plus")}</button></div><div data-tree=""></div></div>
    </div>
    ${inRoom ? searchBox(query, "Find anything…", true) : ""}
    <div class="header-right">
      <div class="pop-anchor"><button class="tool-button" data-pop-toggle="backup" aria-expanded="false" aria-label="Backup and storage" title="Backup and storage">${icon("download")}</button>
        <div class="popover" data-pop="backup" role="group" aria-label="Backup and storage" hidden>
          <p class="save-line"><span class="save-dot"></span><span data-save-status>Saved on this device</span></p>
          <button class="pop-item" data-export>${icon("download")} Export a backup</button>
          <button class="pop-item" data-import>${icon("upload")} Restore a backup</button>
        </div></div>
      <div class="pop-anchor"><button class="tool-button theme-toggle" data-pop-toggle="theme" aria-expanded="false" aria-label="Color theme: ${theme.label}" title="Color theme">${icon("palette")}<span class="theme-dot"></span></button>
        <div class="popover" data-pop="theme" role="group" aria-label="Color theme" hidden>${["light", "dark"].map((scheme) => `<p class="pop-title">${scheme === "light" ? "Light" : "Dark"}</p>${themes.filter((entry) => entry.scheme === scheme).map((entry) => `<button class="pop-item" data-set-theme="${entry.id}" aria-pressed="${entry === theme}"><span class="swatch" style="--swatch-page:${entry.page};--swatch-accent:${entry.accent}"></span>${entry.label}${icon("check")}</button>`).join("")}`).join("")}</div></div>
      <button class="account-button" data-account title="Sign up or sign in with Google" aria-label="Sign in">${icon("user")}<span>Sign in</span></button>
      <button class="avatar" type="button" data-account-avatar aria-label="Account" title="Manage your account" hidden>H</button>
    </div>
  </header>`;
}

function searchBox(query, placeholder, dropdown = false) {
  return `<div class="search-wrap">${icon("search")}<input id="search" type="search" placeholder="${placeholder}" value="${esc(query)}" aria-label="Search items and rooms" autocomplete="off"><kbd>/</kbd>${dropdown ? '<div id="search-results" class="search-results" hidden></div>' : ""}</div>`;
}

const hero = (title, counts, search, filters = "") =>
  `<div class="hero"><div><h1>${esc(title)}</h1><p class="hero-counts">${counts}</p></div>${filters}${search}</div>`;

const emptyCard = (symbol, title, text, actions = "") =>
  `<div class="empty-card"><span class="empty-symbol">${icon(symbol)}</span><h2>${title}</h2><p>${text}</p>${actions ? `<div class="empty-actions">${actions}</div>` : ""}</div>`;

/* Home: every room as a tile, with live matches on the tiles themselves. */

export function homeView(ctx) {
  const { state, index, houseName, query, filter } = ctx;
  const rooms = index.children.get(null) || [];
  if (!rooms.length) return `${hero(houseName, "No rooms yet", "")}${emptyCard("home", `Start with a room in ${esc(houseName)}`,
    "Add a place like a kitchen or garage, then fill it with containers and items.",
    `<button class="primary" data-add-root>${icon("plus")} Add your first room</button><button class="secondary" data-import>Restore from a backup</button>`)}`;
  const mapped = rooms.filter((room) => index.scanByLocation.has(room.id)).length;
  const groups = Object.entries(itemGroups).filter(([id]) => groupHasItems(state, index, id));
  const pill = (id, label) => `<button class="chip" data-room-filter="${id}" aria-pressed="${filter === id}">${label}</button>`;
  return `${hero(houseName, `${plural(rooms.length, "room")} · ${plural(state.locations.length - rooms.length, "container")} · ${plural(state.items.length, "item")}`, searchBox(query, "Find an item or room…"),
    `<div class="filter-row">${mapped || groups.length ? `<div class="chip-row" role="group" aria-label="Filter rooms">${pill("all", "All rooms")}${mapped ? pill("scan", `${icon("cube")} 3D mapped (${mapped})`) : ""}${groups.map(([id, group]) => pill(id, esc(group.label))).join("")}</div>` : ""}<p class="results-label" data-match-status aria-live="polite"></p><button class="text-button" data-reset-sizes title="Return every room to an automatic size" hidden>Reset layout</button></div>`)}
    <div class="bento-canvas"><div class="bento">${rooms.map((room) => roomTile(ctx, room)).join("")}</div></div><p class="sr-only" data-board-status aria-live="polite"></p>`;
}

function roomTile({ index }, room) {
  const { count } = index.summaries.get(room.id);
  const scan = index.scanByLocation.get(room.id);
  return `<article class="room-card ${room.color}" data-tile="${esc(room.id)}" data-drop-location="${esc(room.id)}">
    <button class="card-open" data-open="${esc(room.id)}" aria-label="Open ${esc(room.name)}"><span class="card-title"><span class="card-name">${esc(room.name)}</span><span class="count-pill">${count || index.children.get(room.id)?.length ? plural(count, "item") : "Empty"}</span></span>${note(room, "card-note")}<span class="card-image">${roomImage(room)}</span></button>
    ${scan ? `<button class="scan-badge" data-room-scan="${esc(room.id)}" aria-label="Open 3D scan of ${esc(room.name)}, ${plural(pinCount(index, scan), "pin")}">${icon("cube")} ${scanLabel(pinCount(index, scan))}</button>` : ""}
    <button class="icon-button card-settings" data-location-settings="${esc(room.id)}" aria-label="Settings for ${esc(room.name)}" title="Edit or delete ${esc(room.name)}">${icon("gear")}</button>
    <button class="icon-button card-grip" data-room-grip aria-label="Move ${esc(room.name)}" title="Drag to move ${esc(room.name)}, or use the arrow keys">${icon("grip")}</button>
    <div class="tile-foot"><div class="tile-containers"></div><div class="tile-matches" data-tile-matches hidden></div></div>
    <button class="card-resize" data-room-resize aria-label="Resize ${esc(room.name)}" title="Drag to resize ${esc(room.name)}, or use the arrow keys. Double-click for an automatic size."></button>
  </article>`;
}

// A room's first items, including those inside its containers.
function firstItems(index, id, limit) {
  const found = [], stack = [id];
  while (stack.length && found.length < limit) {
    const next = stack.pop(), children = index.children.get(next) || [];
    found.push(...(index.items.get(next) || []).slice(0, limit - found.length));
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i].id);
  }
  return found;
}

// Lists as much of the room as its tile has space for. A null size is a phone's.
export function fitTile(index, tile, room, size) {
  const containers = index.children.get(room.id) || [], { count } = index.summaries.get(room.id);
  tile.classList.toggle("is-empty", !containers.length && !count);
  let containerLimit = 4, itemLimit = 3;
  if (size) {
    // About 140px a label and 34px a line, leaving the title and picture their space.
    const across = (size.width * (tile.classList.contains("is-wide") ? 0.45 : 1) - 62) / 140;
    const lines = clamp(Math.floor(Math.min(size.height - 170, size.height * 0.42) / 34), 1, 9);
    const total = Math.max(3, Math.floor(across * lines) - 1);
    itemLimit = lines === 1 && containers.length ? 0 : Math.max(1, Math.floor(total * 0.4), total - containers.length);
    containerLimit = Math.max(2, total - Math.min(count, itemLimit));
  }
  // The last one shows its name instead of "+1 more".
  if (containers.length === containerLimit + 1) containerLimit++;
  if (itemLimit && count === itemLimit + 1) itemLimit++;
  const key = `${containerLimit}/${itemLimit}`;
  if (tile.dataset.fitted === key) return;
  tile.dataset.fitted = key;
  const shown = containers.slice(0, containerLimit), items = firstItems(index, room.id, itemLimit);
  tile.querySelector(".tile-containers").innerHTML = `${shown.map((container) => containerPill(index, container)).join("")}${containers.length > shown.length ? `<button class="pill" data-open="${esc(room.id)}">+${containers.length - shown.length} more</button>` : ""}${items.map((item) => `<button class="pill" data-find="${esc(item.id)}">${icon("box")}<span>${esc(item.name)}</span></button>`).join("")}${count > items.length ? `<button class="pill" data-open="${esc(room.id)}">+${plural(count - items.length, "item")}</button>` : ""}`;
}

function containerPill(index, container) {
  const nested = index.children.get(container.id)?.length || 0;
  return `<button class="pill" data-open="${esc(container.id)}" data-drop-location="${esc(container.id)}" draggable="true" data-drag-kind="container" data-drag-id="${esc(container.id)}" ${nested ? `title="${plural(nested, "nested container")}"` : ""}>${icon("folder")}<span>${esc(container.name)}</span> <span class="pill-count">${index.summaries.get(container.id).count}${nested ? ` · +${nested}` : ""}</span></button>`;
}

const shownResults = new WeakMap();
// Tiles are patched in place so typing never rebuilds the page or moves focus.
export function updateTiles(root, { state, index, query, filter, matchLimits }) {
  const searching = Boolean(query.trim()), limitFor = (id) => matchLimits.get(id) || 4;
  const matches = searching ? searchRooms(index, query, limitFor)
    : itemGroups[filter] ? groupRooms(state, index, filter, limitFor)
    : filter === "scan" ? new Map([...index.scanByLocation.keys()].map((id) => [id, { total: 0, hits: [] }]))
    : null;
  let rooms = 0, total = 0;
  root.querySelectorAll("[data-tile]").forEach((tile) => {
    const match = matches?.get(tile.dataset.tile);
    tile.classList.toggle("is-matched", Boolean(match));
    tile.classList.toggle("is-dimmed", Boolean(matches && !match));
    if (match) { rooms++; total += match.total; }
    const list = tile.querySelector("[data-tile-matches]"), hits = match?.hits || [];
    if (!hits.length && list.hidden) return;
    list.hidden = !hits.length;
    tile.querySelector(".tile-containers").hidden = Boolean(hits.length);
    const results = hits.map(searchResult).join("") +
      (match?.total > hits.length ? `<button class="more-matches" data-more-matches="${esc(tile.dataset.tile)}">Show more (${match.total - hits.length} left)</button>` : "");
    // Most rooms keep their results from one letter to the next.
    if (shownResults.get(list) === results) return;
    shownResults.set(list, results);
    list.innerHTML = results;
  });
  // With rooms below the fold, bring the ones that match to the top.
  const bento = root.querySelector(".bento");
  bento?.classList.toggle("is-filtering", rooms > 0 && bento.children.length > 3);
  bento?.classList.toggle("has-filter", Boolean(matches));
  root.querySelectorAll("[data-room-filter]").forEach((button) =>
    button.setAttribute("aria-pressed", String(!searching && button.dataset.roomFilter === filter)));
  const status = root.querySelector("[data-match-status]");
  if (!status) return;
  status.classList.toggle("no-results", Boolean(matches && !rooms));
  status.textContent = !searching ? "" : !rooms ? "No matches. Try an item, room, or detail."
    : total ? `${total} ${total === 1 ? "match" : "matches"} in ${plural(rooms, "room")}` : `${plural(rooms, "room")} found`;
}

export function searchResult(result) {
  const [room, ...rest] = result.path.split(" / ");
  return `<button class="search-result" data-target="${esc(result.id)}" data-item="${esc(result.item || "")}">${icon(result.type)}<span><strong>${esc(result.name)}</strong><small>${rest.length ? `<span class="path-room">${esc(room)} / </span>${esc(rest.join(" / "))}` : esc(room)}</small></span></button>`;
}

/* Containers and items: flat lists that filter as you type. */

export function containersView(ctx) {
  const { state, index, query, roomFilter } = ctx, rooms = index.children.get(null) || [];
  const total = state.locations.length - rooms.length;
  return `${hero("Containers", `${plural(total, "container")} in ${plural(rooms.length, "room")}`, total ? searchBox(query, "Filter containers…") : "")}
    ${total && rooms.length > 1 ? `<div class="filter-row"><div class="chip-row" role="group" aria-label="Filter containers by room"><button class="chip" data-container-room="" aria-pressed="${!roomFilter}">All rooms</button>${rooms.map((room) => `<button class="chip" data-container-room="${esc(room.id)}" aria-pressed="${roomFilter === room.id}"><span class="room-dot ${room.color}"></span><span class="chip-label">${esc(room.name)}</span></button>`).join("")}</div></div>` : ""}
    <div data-list>${containerList(ctx)}</div>`;
}

// Lists filter their own kind of thing; this carries the words to the home search.
const searchEverything = (query) => query.trim() ? `<button class="text-button search-everything" data-search-everything>${icon("search")} Search everything for “${esc(query.trim())}”</button>` : "";

export function containerList({ state, index, query, roomFilter }) {
  const containers = filterContainers(state, index, query, roomFilter);
  if (containers.length) return `<div class="card-grid">${containers.map((container) => {
    const nested = index.children.get(container.id)?.length || 0;
    return `<article class="room-card container-card ${container.color}" data-drop-location="${esc(container.id)}" draggable="true" data-drag-kind="container" data-drag-id="${esc(container.id)}">
      <button class="card-open" data-open="${esc(container.id)}" aria-label="Open ${esc(container.name)}"><span class="card-image">${locationImage(imageOf(container)) || `<span class="container-art">${icon("folder")}</span>`}</span><span class="card-body"><span class="card-name">${esc(container.name)}</span><span class="container-path">${esc(index.path(container.parentId))}</span>${note(container, "card-note")}${itemNames(index, container)}<span class="card-counts">${plural(index.summaries.get(container.id).count, "item")}${nested ? ` · ${nested} nested` : ""}</span></span></button>
      <button class="icon-button card-settings" data-location-settings="${esc(container.id)}" aria-label="Settings for ${esc(container.name)}" title="Edit, move, or delete ${esc(container.name)}">${icon("gear")}</button></article>`;
  }).join("")}</div>${searchEverything(query)}`;
  if (query.trim() || roomFilter) return emptyCard("folder", "No matching containers", "Try another word or choose All rooms.", searchEverything(query));
  return emptyCard("folder", "No containers yet", "Containers are the drawers, shelves, and boxes inside your rooms.",
    state.locations.length ? `<button class="primary" data-add-container>${icon("plus")} Add your first container</button>` : `<button class="primary" data-add-root>${icon("plus")} Add a room first</button>`);
}

function itemNames(index, container) {
  const { count, preview } = index.summaries.get(container.id);
  return count ? `<span class="card-items">${preview.map((item) => esc(item.name)).join(", ")}${count > preview.length ? ` +${count - preview.length} more` : ""}</span>` : "";
}

export function itemsView(ctx) {
  const { state, houseName, query } = ctx;
  return `${hero("All items", `${plural(state.items.length, "item")} in ${esc(houseName)}`, state.items.length ? searchBox(query, "Filter items…") : "")}<div data-list class="items-section">${itemList(ctx)}</div>`;
}

export function itemList(ctx) {
  const { state, index, query } = ctx, items = filterItems(state, index, query);
  if (!items.length) return query.trim() ? emptyCard("box", "No matching items", "Try a different name, note, or room.", searchEverything(query))
    : emptyCard("box", "No items yet", state.locations.length ? "Save something and where it lives, and you can find it again in seconds." : "Add a room first, then save the things inside it.",
      state.locations.length ? `<button class="primary" data-add-item>${icon("plus")} Add your first item</button>` : `<button class="primary" data-add-root>${icon("plus")} Add a room first</button>`);
  const { visible, pagination } = paginate(ctx, items);
  return `${query.trim() ? `<p class="results-label">${plural(items.length, "matching item")}</p>` : ""}<div class="item-list">${visible.map((item) => itemRow(ctx, item, { row: true, path: true })).join("")}</div>${pagination}${searchEverything(query)}`;
}

function paginate({ page }, items) {
  const pages = Math.ceil(items.length / ITEMS_PER_PAGE), current = Math.max(0, Math.min(page, pages - 1));
  return {
    visible: items.slice(current * ITEMS_PER_PAGE, (current + 1) * ITEMS_PER_PAGE),
    pagination: pages > 1 ? `<nav class="item-pagination" aria-label="Inventory pages"><button class="secondary" data-item-page="${current - 1}" ${current === 0 ? "disabled" : ""}>Previous items</button><span role="status">Page ${current + 1} of ${pages}</span><button class="secondary" data-item-page="${current + 1}" ${current + 1 === pages ? "disabled" : ""}>Next items</button></nav>` : "",
  };
}

function itemRow({ index, pinned, highlight }, item, { row = false, path = false } = {}) {
  return `<article id="item-${esc(item.id)}" class="item-card ${row ? "item-row" : ""} ${item.color || "sage"} ${highlight === item.id ? "highlight" : ""}" draggable="true" data-drag-kind="item" data-drag-id="${esc(item.id)}"><div class="item-symbol">${itemImage(imageOf(item)) || icon("box")}</div><div class="item-info"><h3>${esc(item.name)}</h3>${item.notes ? `<p>${esc(item.notes)}</p>` : ""}${path ? `<button class="item-path" data-find="${esc(item.id)}"><span>${esc(index.path(item.locationId))}</span>${icon("chevron")}</button>` : ""}</div>${pinned.has(item.id) ? `<span class="item-pin" title="Pinned in 3D">${icon("pin")}<span class="sr-only">Pinned in 3D</span></span>` : ""}<button class="icon-button" data-edit-item="${esc(item.id)}" aria-label="Settings for ${esc(item.name)}" title="Edit, move, or delete ${esc(item.name)}">${icon("gear")}</button></article>`;
}

/* Inside a room or container: a board of containers, or a tree beside a grid. */

export function roomView(ctx) {
  const { index, mode, location } = ctx;
  const rooms = index.children.get(null) || [], roomId = index.rootOf.get(location.id);
  const isRoom = location.parentId === null, children = index.children.get(location.id) || [];
  const scan = index.scanByLocation.get(location.id), { count } = index.summaries.get(location.id);
  const name = esc(location.name);
  const tool = (attribute, symbol, label, title, className = "") =>
    `<button class="tool-button ${className}" ${attribute} aria-label="${title}" title="${title}">${icon(symbol)}<span>${label}</span></button>`;
  return `<div class="studio-banner">
      <button class="tool-button" data-up aria-label="${isRoom ? "Back to all rooms" : "Up one level"}" title="${isRoom ? "Back to all rooms" : "Up one level"}">${icon("back")}</button>
      <div class="studio-title">${breadcrumb(ctx)}<div class="studio-heading"><h1>${name}</h1><span class="studio-counts">${plural(count, "item")}${children.length ? ` · ${plural(children.length, "container")}` : ""}</span></div></div>
      <nav class="chip-row room-switcher" aria-label="Switch room">${rooms.map((room) => `<button class="chip" data-open="${esc(room.id)}" data-drop-location="${esc(room.id)}" ${room.id === roomId ? 'aria-current="true"' : ""}><span class="room-dot ${room.color}"></span><span class="chip-label">${esc(room.name)}</span></button>`).join("")}</nav>
      <div class="studio-actions">
        <div class="segmented" role="group" aria-label="Room view">${[["board", "Board"], ["grid", "Grid"]].map(([id, label]) => `<button data-room-mode="${id}" aria-pressed="${mode === id}">${label}</button>`).join("")}</div>
        <div class="pop-anchor studio-more"><button class="tool-button" data-pop-toggle="room-tools" aria-expanded="false" aria-label="More options">${icon("more")}</button>
          <div class="room-tools" data-pop="room-tools" hidden>
            ${tool("data-go-search", "search", "Search", "Search your home", "phone-only")}
            ${tool("data-open-account", "user", "Account", "Your account", "phone-only")}
            ${mode === "grid" ? tool('data-room-mode="board"', "tree", "Board view", "Board view", "phone-only") : tool('data-room-mode="grid"', "box", "Grid view", "Grid view", "phone-only")}
            ${tool("data-add-location", "folder", "Container", "Add a container", "labelled")}
            ${isRoom ? "" : tool("data-move-container", "move", "Move", "Move container")}
            ${tool("data-edit-location", "edit", "Edit", "Edit location")}
            ${tool("data-delete-location", "trash", "Delete", "Delete location")}
          </div></div>
        ${tool(`data-room-scan="${esc(location.id)}"`, "cube", scan ? `3D (${pinCount(index, scan)})` : "3D", scan ? "Open 3D scan" : "Add 3D scan", "labelled")}
        <button class="primary" data-add-item aria-label="Add item">${icon("plus")}<span>Item</span></button>
      </div>
    </div>
    ${mode === "grid" ? gridBody(ctx) : boardBody(ctx)}`;
}

function breadcrumb({ index, location, houseName }) {
  const chain = [];
  for (let entry = location; entry; entry = index.byId.get(entry.parentId)) chain.unshift(entry);
  return `<nav class="breadcrumb ${chain.length > 1 ? "" : "is-room"}" aria-label="Location"><button data-home>${esc(houseName)}</button>${chain.map((entry, position) =>
    `<span>/</span>${position === chain.length - 1 ? `<span aria-current="page">${esc(entry.name)}</span>` : `<button data-open="${esc(entry.id)}" data-drop-location="${esc(entry.id)}">${esc(entry.name)}</button>`}`).join("")}</nav>`;
}

function phoneChips({ index, location }) {
  const roomId = index.rootOf.get(location.id), chips = [];
  let more = 0;
  for (const entry of index.order) {
    if (entry.id === roomId || !index.contains(roomId, entry.id)) continue;
    if (chips.length < 40) chips.push(entry);
    else more++;
  }
  if (!chips.length) return "";
  return `<nav class="chip-row container-chips" aria-label="Containers in this room"><button class="chip" data-open="${esc(roomId)}" ${location.id === roomId ? 'aria-current="true"' : ""}>All (${index.summaries.get(roomId).count})</button>${chips.map((entry) => `<button class="chip" data-open="${esc(entry.id)}" ${location.id === entry.id ? 'aria-current="true"' : ""}>${icon("folder")}<span class="chip-label">${esc(entry.name)}</span></button>`).join("")}${more ? `<button class="chip" data-room-containers="${esc(roomId)}">+${more} more</button>` : ""}</nav>`;
}

const description = (location) =>
  location.description ? `<p class="studio-description">${esc(location.description)}</p>` : "";

function scanCard({ index, location }) {
  const scan = index.scanByLocation.get(location.id);
  const art = locationImage(imageOf(location)) || (location.parentId === null ? defaultRoomImage() : `<span class="container-art">${icon("folder")}</span>`);
  return `<aside class="scan-card ${location.color}"><div class="scan-card-art">${art}${scan ? `<button class="scan-badge" data-room-scan="${esc(location.id)}" aria-label="Open 3D viewer, ${plural(pinCount(index, scan), "pin")}">${icon("cube")} ${scanLabel(pinCount(index, scan))}</button>` : ""}</div><div class="scan-card-body"><h2>${scan ? "3D space map" : "Map this space in 3D"}</h2><p>${scan ? esc(scan.name) : "Import a room scan or capture one on a compatible phone, then pin where things are."}</p><button class="secondary" data-room-scan="${esc(location.id)}">${scan ? "Open 3D viewer" : "Import or capture"}</button></div></aside>`;
}

function emptyRoom(location) {
  return emptyCard("box", `${esc(location.name)} is empty`, "Add a container, or save the first thing you keep here.",
    `<button class="secondary" data-add-location>${icon("folder")} Add your first container</button><button class="primary" data-add-item>${icon("plus")} Add your first item</button>`);
}

function boardBody(ctx) {
  const { index, location } = ctx;
  const children = index.children.get(location.id) || [], items = index.items.get(location.id) || [];
  const { visible, pagination } = paginate(ctx, items);
  const loose = items.length ? `<section class="column loose-column items-section ${location.color}" data-drop-location="${esc(location.id)}"><div class="column-head"><h2>${icon(location.parentId === null ? "home" : "folder")}<span>${children.length ? "Directly" : "Items"} in ${esc(location.name)}</span></h2><span class="count-pill">${items.length}</span></div><div class="column-body">${visible.map((item) => itemRow(ctx, item, { row: true })).join("")}</div>${pagination}</section>` : "";
  return `<div class="studio-body">${phoneChips(ctx)}${description(location)}${children.length || items.length ? `<div class="board ${children.length ? "" : "is-flat"}">${children.map((child) => column(ctx, child)).join("")}${loose}${scanCard(ctx)}</div>` : `${emptyRoom(location)}${index.scanByLocation.has(location.id) ? `<div class="board">${scanCard(ctx)}</div>` : ""}`}</div>`;
}

// A chosen drawing or photo replaces the plain folder symbol.
function columnSymbol(container) {
  const art = locationImage(imageOf(container));
  return art ? `<span class="column-art">${art}</span>` : icon("folder");
}
const settingsButton = (location) =>
  `<button class="icon-button" data-location-settings="${esc(location.id)}" aria-label="Settings for ${esc(location.name)}" title="Edit, move, or delete ${esc(location.name)}">${icon("gear")}</button>`;
const showAll = (location, count) =>
  `<button class="show-all" data-open="${esc(location.id)}">Show all ${count} in ${esc(location.name)}</button>`;

function column(ctx, container) {
  const { index } = ctx, nested = index.children.get(container.id) || [], items = index.items.get(container.id) || [];
  return `<section class="column ${container.color}" data-drop-location="${esc(container.id)}" draggable="true" data-drag-kind="container" data-drag-id="${esc(container.id)}">
    <div class="column-head"><h2><button class="column-open" data-open="${esc(container.id)}" aria-label="Open ${esc(container.name)}">${columnSymbol(container)}<span>${esc(container.name)}</span></button></h2><span class="count-pill" aria-label="${plural(index.summaries.get(container.id).count, "item")}">${index.summaries.get(container.id).count}</span>${settingsButton(container)}</div>
    ${container.description ? `<p class="column-note">${esc(container.description)}</p>` : ""}<div class="column-body">${nested.slice(0, NESTED_GROUPS).map((entry) => nestedGroup(ctx, entry)).join("")}${nested.length > NESTED_GROUPS ? showAll(container, `${nested.length} containers`) : ""}${items.slice(0, COLUMN_ITEMS).map((item) => itemRow(ctx, item)).join("")}${items.length > COLUMN_ITEMS ? showAll(container, `${items.length} items`) : ""}${nested.length || items.length ? "" : '<p class="column-empty">Nothing in here yet</p>'}</div></section>`;
}

function nestedGroup(ctx, container) {
  const { index } = ctx, deeper = index.children.get(container.id) || [], items = index.items.get(container.id) || [];
  return `<div class="nested ${container.color}" data-drop-location="${esc(container.id)}" draggable="true" data-drag-kind="container" data-drag-id="${esc(container.id)}"><div class="nested-head"><button class="column-open" data-open="${esc(container.id)}" aria-label="Open ${esc(container.name)}">${columnSymbol(container)}<span>${esc(container.name)}</span></button><span class="nested-count">${index.summaries.get(container.id).count}</span>${settingsButton(container)}</div>${items.slice(0, NESTED_ITEMS).map((item) => itemRow(ctx, item)).join("")}${items.length > NESTED_ITEMS ? showAll(container, `${items.length} items`) : ""}${deeper.length ? `<div class="deeper">${deeper.slice(0, NESTED_GROUPS).map((entry) => containerPill(index, entry)).join("")}${deeper.length > NESTED_GROUPS ? `<button class="pill" data-open="${esc(container.id)}">+${deeper.length - NESTED_GROUPS} more</button>` : ""}</div>` : ""}</div>`;
}

function gridBody(ctx) {
  const { state, index, location } = ctx, roomId = index.rootOf.get(location.id), room = index.byId.get(roomId);
  const items = itemsInside(state, index, location.id), children = index.children.get(location.id) || [];
  const { visible, pagination } = paginate(ctx, items);
  return `<div class="studio-grid"><aside class="studio-rail"><h2 class="rail-title">Inside ${esc(room.name)}</h2><div data-tree="${esc(roomId)}">${treeView(ctx, [room])}</div>${scanCard(ctx)}</aside>
    <div class="studio-body">${phoneChips(ctx)}${description(location)}${items.length ? `<section class="items-section"><h2 class="grid-title">Items <span class="count-pill">${items.length}</span></h2><div class="item-grid">${visible.map((item) => itemRow(ctx, item, { row: true, path: item.locationId !== location.id })).join("")}</div>${pagination}</section>` : children.length ? emptyCard("box", "No items in here yet", "Open one of its containers, or add an item.") : emptyRoom(location)}</div></div>`;
}

export const itemsInside = (state, index, id) =>
  state.items.filter((item) => index.contains(id, item.locationId));

/* The expandable room and container tree. Rows are flat, so depth is only padding. */

export function treeView({ index, expanded, location }, roots = index.children.get(null) || []) {
  if (!roots.length) return '<p class="tree-empty">No rooms yet.</p>';
  const rows = [], stack = roots.map((entry) => [entry, 0]).reverse();
  while (stack.length) {
    const [entry, depth] = stack.pop(), children = index.children.get(entry.id) || [];
    const open = children.length > 0 && isExpanded({ index, expanded, location }, entry, roots.length);
    rows.push(`<div class="tree-row ${location?.id === entry.id ? "is-current" : ""}" style="--depth:${Math.min(depth, 10)}" data-drop-location="${esc(entry.id)}">${children.length ? `<button class="tree-toggle" data-tree-toggle="${esc(entry.id)}" aria-expanded="${open}" aria-label="Show what’s inside ${esc(entry.name)}">${icon("chevron")}</button>` : '<span class="tree-toggle"></span>'}<button class="tree-open" data-open="${esc(entry.id)}" ${location?.id === entry.id ? 'aria-current="true"' : ""}>${depth ? icon("folder") : `<span class="room-dot ${entry.color}"></span>`}<span>${esc(entry.name)}</span><span class="tree-count">${index.summaries.get(entry.id).count}</span></button></div>`);
    if (open) for (let i = children.length - 1; i >= 0; i--) stack.push([children[i], depth + 1]);
  }
  return rows.join("");
}

// Rooms start open in small homes, and the way to the current space is always open.
export function isExpanded({ index, expanded, location }, entry, rootCount) {
  if (expanded.has(entry.id)) return expanded.get(entry.id);
  return (entry.parentId === null && rootCount <= 4) ||
    Boolean(location && entry.id !== location.id && index.contains(entry.id, location.id));
}

export function pageAdd({ state, view }) {
  const add = { rooms: ["data-add-root", "Add room"], containers: ["data-add-container", "Add container"], items: ["data-add-item", "Add item"] }[view];
  const [action, label] = state.locations.length ? add : ["data-add-root", "Add room"];
  return `<button class="primary page-add" ${action}>${icon("plus")}<span>${label}</span></button>`;
}

export function dockView({ state, index, view }) {
  const containers = state.locations.length - (index.children.get(null)?.length || 0);
  return `<div class="dock-wrap">
    <nav class="dock" aria-label="Main">
      <button data-home ${view === "rooms" ? 'aria-current="page"' : ""}>${icon("home")}<span>Rooms</span></button>
      <button data-all-containers aria-label="All containers ${containers}" ${view === "containers" ? 'aria-current="page"' : ""}>${icon("folder")}<span>Containers</span></button>
      <button data-all aria-label="All items ${state.items.length}" ${view === "items" ? 'aria-current="page"' : ""}>${icon("box")}<span>Items</span></button>
    </nav>
  </div>`;
}
