import { newId } from "./new-id.js";
import "@fontsource-variable/inter/wght.css";
import "@fontsource/instrument-serif/400.css";
import "./fonts.css";
import { locationImage, itemImage, imageOf, savedImage, imageFields, bindImagePicker } from "./location-images.js";
import "./themes.css";
import "./style.css";
import "./features.css";
import "./drawings.css";
import "./account.css";
import { setupInventoryDrag } from "./inventory-drag.js";
import { setupRoomBoard } from "./room-board.js";
import { closeRows, placeRooms, reorderRooms, resetRoomSizes, resizeRoom } from "./room-layout.js";
import { setupAccount } from "./account.js";
import { houseSwitcherMarkup, bindHouseSwitcher } from "./house-switcher.js";
import "./house-switcher.css";
import "./navigation.css";
import "./add-entry.css";
import { arrangeNavigation, createNavigation, placeSpaces } from "./navigation.js";
import { layoutEntry } from "./add-entry.js";
import { addHouse, renameHouse, removeHouse, withHouses, inventoryForHouse, replaceHouseInventory, MAX_HOUSE_NAME_LENGTH, LAST_HOUSE_DELETE_MESSAGE } from "./houses.js";
import { pruneScanLinks, transferItem, transferContainer } from "./scan-data.js";
import { removeItem, removeLocation } from "./inventory-delete.js";
import { createDeletionMoves } from "./deletion-moves.js";
import {
  createBackupBlob,
  MAX_BACKUP_BYTES,
  stageBackup,
  getAssetScope,
} from "./scan-storage.js";
import { initialState, validState, createIndex, descendants, searchInventory, filterItems, groupHasItems, itemGroups, inventoryColors } from "./store.js";
import { icon, esc, focusWindow } from "./ui.js";
import { applyTheme } from "./themes.js";
import { ITEMS_PER_PAGE, containerList, containersView, dockView, pageAdd, fitTile, headerView, homeView, isExpanded, itemList, itemsInside, itemsView, pinnedItems, roomView, searchResult, treeView, updateTiles } from "./views.js";
const recoveryMessage = "Saved data could not be loaded. Editing is paused to protect it. Export the raw saved data, reload to retry, or restore a backup.";
let guestSnapshot;
let state = initialState(),
  storageIssue = "";
try {
  const raw = localStorage.getItem("haven-inventory");
  guestSnapshot = raw;
  if (raw) {
    const parsed = JSON.parse(raw);
    if (!validState(parsed)) throw Error("invalid");
    state = parsed;
  }
} catch {
  storageIssue = recoveryMessage;
}
let inventory = withHouses(state);
const housePreferenceKey = () => `haven-active-house:${getAssetScope() ? `account:${getAssetScope()}` : "guest"}`;
function preferredHouse(houses) {
  let saved;
  try { saved = localStorage.getItem(housePreferenceKey()); } catch {}
  return houses.some((house) => house.id === saved) ? saved : houses[0].id;
}
// The page this visit asked for, until the user goes somewhere else.
let startPage = { state: history.state, hash: location.hash };
let activeHouseId = preferredHouse(inventory.houses);
state = inventoryForHouse(inventory, activeHouseId);
let index = createIndex(state),
  current = null,
  query = "",
  view = "rooms",
  highlight = null,
  itemPage = 0,
  tileFilter = "all",
  containerRoom = null,
  roomMode = "board";
try { if (localStorage.getItem("haven-room-view") === "grid") roomMode = "grid"; } catch {}
// How many matches each room tile lists, once the user asks for more.
const matchLimits = new Map();
// Rooms and containers the user opened or closed in the Spaces tree.
const expanded = new Map();
// What each page in this tab's history was showing, so Back and Forward return
// to it. Kept in memory: a reload starts fresh, and a new inventory clears it.
const visited = new Map();
// crypto.randomUUID is missing on plain HTTP, where the app must still open.
const newPageKey = () => `${Date.now()}-${Math.random()}`;
let pageKey = newPageKey();
const root = document.querySelector("#app");
const navigation = createNavigation(root);
let section = "rooms";
const inventoryChanges = new EventTarget();
let inventoryEpoch = 0;
// Counts the times that the page went over to other data: of another house, account or tab.
let replacements = 0;
// Saves made on the page itself, without a form, take turns. Each starts from what
// the one before it left, as a save that is overtaken by another one is dropped.
let savesUnderway, stopWaiting = () => {}, replaced;
function forgetSaves() {
  stopWaiting(false);
  savesUnderway = Promise.resolve();
  replaced = new Promise((resolve) => { stopWaiting = resolve; });
}
forgetSaves();
// Ends what belongs to the inventory that is going away: its messages, and the saves that still wait.
function leaveInventory() {
  navigation.reset();
  section = "rooms";
  // Messages may name things from it.
  document.querySelector("#toast.visible")?.classList.remove("visible");
  inventoryEpoch++;
  replacements++;
  forgetSaves();
}
let cancelDrag = () => {};
// Whose rooms the page shows.
let shownScope = getAssetScope();
let board = { layout() {}, cancel() {}, reset() {}, visibleRows: () => Infinity };
let unbindHouseSwitcher = () => {};
const formClosedMessage = "Your inventory was updated, so the open form was closed without saving.";
const account = setupAccount({
  guestSnapshot,
  storageIssue: () => storageIssue,
  replace(next, options = {}) {
    const shown = document.querySelector("#toast.visible");
    const closesForm = document.querySelector("#editor")?.open || shown?.textContent === formClosedMessage;
    leaveInventory();
    // The same person's rooms go on moving when a change arrives from another device.
    if (shownScope !== getAssetScope()) board.reset();
    shownScope = getAssetScope();
    storageIssue = options.storageIssue || "";
    inventory = withHouses(next);
    activeHouseId = inventory.houses.some((house) => house.id === options.houseId)
      ? options.houseId : preferredHouse(inventory.houses);
    if (options.houseId) rememberHouse();
    state = inventoryForHouse(inventory, activeHouseId);
    index = createIndex(state);
    current = null;
    query = "";
    view = "rooms";
    highlight = null;
    itemPage = 0;
    tileFilter = "all";
    containerRoom = null;
    matchLimits.clear();
    expanded.clear();
    visited.clear();
    if (waitingForInventory) {
      // Do not resolve the original URL against provisional starter rooms.
      const button = root.querySelector(".start-continue");
      if (button && account.uid) button.textContent = "Open account";
      const previousOwner = startPage?.state?.scope;
      if (account.uid && (!options.keepPage || (previousOwner && previousOwner !== account.uid))) {
        startPage = null;
        history.replaceState(historyEntry(), "", "#");
      }
    } else if (options.keepPage) {
      // The first route may have run before the account's rooms were known.
      if (startPage) history.replaceState(startPage.state, "", startPage.hash || "#");
      route();
    } else {
      startPage = null;
      history.replaceState(historyEntry(), "", "#");
      render();
    }
    if (closesForm) toast(formClosedMessage);
    inventoryChanges.dispatchEvent(new Event("replace"));
  },
});
let waitingForInventory = !account.ready;
function save(next, options = {}) {
  return saveInventory(replaceHouseInventory(inventory, activeHouseId, pruneScanLinks(next)), options);
}
// Why the last save failed, so the open form can say more than "try again".
let saveFailure = "";
async function saveInventory(next, options = {}) {
  const version = inventoryEpoch, owner = account.authEpoch, scope = getAssetScope();
  const houseId = activeHouseId, shown = replacements;
  const editor = document.querySelector("#editor");
  // A save that a form did not start does not depend on it.
  const ownsEditor = editor?.open && !options.background ? editorOwner(editor) : () => true;
  const isCurrent = () => inventoryEpoch === version && account.authEpoch === owner &&
    getAssetScope() === scope && ownsEditor() && (options.isCurrent?.() ?? true);
  next = pruneScanLinks(withHouses(next));
  let committed = false;
  const onCommitted = () => {
    committed = true;
    if (account.authEpoch !== owner || getAssetScope() !== scope) return;
    inventoryEpoch++;
    inventory = next;
    if (!inventory.houses.some((house) => house.id === activeHouseId))
      activeHouseId = preferredHouse(inventory.houses);
    state = inventoryForHouse(inventory, activeHouseId);
    index = createIndex(state);
  };
  try {
    await account.save(next, { ...options, isCurrent, onCommitted });
  } catch (error) {
    // localStorage is already durable if the mutex's IndexedDB transaction
    // later aborts. Cancellation cannot undo that write or roll back its files.
    if (committed) return true;
    if (error.name === "AbortError") throw error;
    // It can fail long after someone went to another house or account, where it means nothing.
    if (houseId !== activeHouseId || scope !== getAssetScope() || shown !== replacements)
      throw new DOMException("The page has moved on from this save.", "AbortError");
    saveFailure = error.message && error.name !== "QuotaExceededError" ? error.message
      : "Browser storage may be full or unavailable. Export a backup.";
    toast(saveFailure, true);
    return false;
  }
  return committed;
}
function rememberHouse() {
  try {
    localStorage.setItem(housePreferenceKey(), activeHouseId);
    return true;
  } catch {
    return false;
  }
}
function historyEntry() {
  return { houseId: activeHouseId, scope: getAssetScope(), key: pageKey };
}
function rememberPage() {
  visited.set(pageKey, { query: current ? "" : query, tileFilter, containerRoom, itemPage, limits: [...matchLimits] });
}
function leavePage() {
  rememberPage();
  history.replaceState({ ...history.state, ...historyEntry() }, "");
}
function pushPage(hash) {
  startPage = null;
  pageKey = newPageKey();
  history.pushState(historyEntry(), "", hash);
}
function activateHouse(id) {
  if (id === activeHouseId || !inventory.houses.some((house) => house.id === id)) return;
  leaveInventory();
  board.reset();
  activeHouseId = id;
  const remembered = rememberHouse();
  state = inventoryForHouse(inventory, activeHouseId);
  index = createIndex(state);
  document.querySelector("#editor")?.close();
  document.querySelector(".scan-dialog")?.close();
  inventoryChanges.dispatchEvent(new Event("replace"));
  return remembered;
}
function selectHouse(id) {
  rememberPage();
  const remembered = activateHouse(id);
  if (remembered === undefined) return;
  navigate(null, null, { remember: false });
  root.querySelector("[data-house-toggle]")?.focus();
  toast(remembered ? `Switched to ${inventory.houses.find((house) => house.id === id).name}`
    : "House switched for this session. Browser storage is unavailable.");
  return remembered;
}
function editHouse(houseId = null) {
  const house = inventory.houses.find((entry) => entry.id === houseId);
  modal(
    house ? "Rename house" : "Add a house",
    house ? "Choose a new name. All rooms, containers, items, and scans stay in this house."
      : "Keep each house’s rooms, containers, items, and scans in its own space. Switch houses anytime from the menu at the top.",
    `<label>House<input name="inventoryLabel" required maxlength="${MAX_HOUSE_NAME_LENGTH}" placeholder="e.g. Lake house" value="${esc(house?.name || "")}" autocomplete="off"></label><p class="warning" data-settings-error role="alert" hidden></p>`,
    async (data, dialog, ownsEditor) => {
      try {
        const id = house ? house.id : newId();
        const next = house ? renameHouse(inventory, id, data.get("inventoryLabel")) : addHouse(inventory, data.get("inventoryLabel"), id);
        if (!await saveInventory(next)) {
          showSettingsError(dialog, `Could not save this house. ${saveFailure}`);
          return;
        }
        if (!ownsEditor()) return;
        dialog.close();
        if (house) {
          render();
          root.querySelector("[data-house-toggle]")?.focus();
          toast("House renamed.");
          return;
        }
        if (selectHouse(id)) toast("Your new house is ready. Add a room to get started.");
      } catch (error) {
        showSettingsError(dialog, error);
      }
    },
    house ? "Save" : "Add house",
  );
  if (house) addDeleteOption("house", () => deleteHouse(house.id), {
    disabledReason: inventory.houses.length < 2 ? LAST_HOUSE_DELETE_MESSAGE : "",
  });
}
function navigate(id = null, itemId = null, { remember = true } = {}) {
  if (remember) leavePage();
  matchLimits.clear();
  const restoreY = navigation.revealScroll(current, id, index);
  current = id;
  highlight = itemId;
  query = "";
  view = "rooms";
  tileFilter = "all";
  itemPage = itemId ? pageOf(itemId) : 0;
  pushPage(id ? `#room/${encodeURIComponent(id)}` : "#");
  render(itemId ? undefined : restoreY);
  if (itemId)
    requestAnimationFrame(() =>
      document
        .getElementById(`item-${itemId}`)
        ?.scrollIntoView({ block: "center",
          behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }),
    );
}
// The items behind the current page numbers, in the order they are shown.
function listedItems() {
  if (!current) return view === "items" ? filterItems(state, index, query) : [];
  return roomMode === "grid" ? itemsInside(state, index, current) : index.items.get(current) || [];
}
function pageOf(itemId) {
  return Math.floor(Math.max(0, listedItems().findIndex((item) => item.id === itemId)) / ITEMS_PER_PAGE);
}
function openList(name, roomId = null) {
  leavePage();
  matchLimits.clear();
  current = null;
  highlight = null;
  view = name;
  query = "";
  itemPage = 0;
  containerRoom = roomId;
  pushPage(`#${name}`);
  render();
  window.scrollTo(0, 0);
}
const defaultRoomArt = () => locationImage("living");
function viewContext() {
  return {
    state, index, query, view, highlight, expanded, matchLimits,
    houseName: inventory.houses.find((house) => house.id === activeHouseId).name,
    location: index.byId.get(current),
    filter: tileFilter, roomFilter: containerRoom, mode: roomMode, page: itemPage,
    pinned: pinnedItems(state),
  };
}
function render(restoreY) {
  const firstRender = root.firstElementChild?.classList.contains("start");
  cancelDrag();
  board.cancel();
  unbindHouseSwitcher();
  openPop = null;
  const previousEditor = root.querySelector("#editor");
  if (previousEditor) {
    previousEditor.close();
    clearClosedEditor({ currentTarget: previousEditor });
  }
  if (current && !index.byId.has(current)) current = null;
  if (containerRoom && index.byId.get(containerRoom)?.parentId !== null) containerRoom = null;
  // A filter goes away with the last thing it could show.
  if (itemGroups[tileFilter] ? !groupHasItems(state, index, tileFilter)
    : tileFilter === "scan" && !(index.children.get(null) || []).some((room) => index.scanByLocation.has(room.id))) tileFilter = "all";
  const ctx = viewContext(), { location } = ctx;
  const previous = navigation.before({current, index, view, roomMode, itemPage, activeHouseId, highlight});
  if (!location) section = view;
  else if (location.parentId === null || section !== "containers") section = "rooms";
  const warning = storageIssue ? `<div class="warning storage-warning"><span>${esc(storageIssue)}</span><span class="warning-actions"><button class="secondary" data-export>Export raw data</button><button class="secondary" data-import>Restore backup</button></span></div>` : "";
  const page = location ? roomView(ctx) : view === "containers" ? containersView(ctx) : view === "items" ? itemsView(ctx) : homeView(ctx);
  const message = root.querySelector("#toast.visible");
  root.innerHTML = `<div class="shell ${location ? "in-room" : ""}">${headerView({ navigation: dockView({ ...ctx, view: section }), inRoom: Boolean(location), query, houseSwitcher: houseSwitcherMarkup({ houses: inventory.houses, activeHouseId }) })}<div data-account-status hidden></div><main ${location ? `class="studio ${location.color}"` : ""}>${warning}${page}</main></div><div id="toast" role="status"></div><dialog id="editor"></dialog>`;
  // A message stays for its full time, even if the page changes under it.
  if (message) root.querySelector("#toast").replaceWith(message);
  if (!location) root.querySelector(".hero").insertAdjacentHTML("beforeend", pageAdd(ctx));
  arrangeNavigation(root);
  unbindHouseSwitcher = bindHouseSwitcher({
    root, houses: inventory.houses, activeHouseId, onSelect: selectHouse,
    onAdd: () => editHouse(), onRename: () => editHouse(activeHouseId),
    onDelete: () => deleteHouse(activeHouseId),
  });
  account.bind();
  const search = root.querySelector("#search");
  if (search) {
    search.oninput = () => { query = search.value; updateSearch(); };
    if (location) search.onfocus = updateSearch;
  }
  if (!location && view === "rooms" && (query || tileFilter !== "all")) updateTiles(root, ctx);
  // On a page without the board, this takes back the height that the board gave the page.
  board.layout();
  showCurrent();
  // The loading outline uses system fonts. Wait for the app fonts only once
  // the first real page has requested them, including after a delayed sign-in.
  if (firstRender) document.fonts?.ready.then(() => { showCurrent(); board.layout(); });
  if (typeof restoreY === "number") window.scrollTo(0, restoreY);
  navigation.after(previous);
}
matchMedia("(max-width:760px)").addEventListener("change", () => {
  if (waitingForInventory) return;
  closePop();
  navigation.interrupt();
  arrangeNavigation(root);
  board.layout();
  showCurrent();
});
window.addEventListener("scroll", () => {
  if (openPop?.panel.dataset.pop === "spaces" && !root.classList.contains("inventory-dragging")) closePop();
}, { passive: true });
// Scrolls the chip rows and the path to the space that is open.
function showCurrent() {
  root.querySelectorAll('.chip-row [aria-current="true"]').forEach((chip) => {
    const row = chip.parentElement;
    row.scrollLeft = chip.offsetLeft - (row.clientWidth - chip.offsetWidth) / 2;
  });
  const path = root.querySelector(".breadcrumb");
  if (!path) return;
  measureBanner();
  path.onscroll = () => path.classList.toggle("is-cut", path.scrollLeft > 1);
  path.scrollLeft = path.scrollWidth;
}
// Keyboard focus scrolls to just below the banner, whose height varies.
function measureBanner() {
  const banner = root.querySelector(".studio-banner");
  if (banner) root.style.setProperty("--banner", `${banner.offsetHeight}px`);
}
let shownWidth = innerWidth;
window.addEventListener("resize", () => {
  // Phones also resize when their toolbars hide; only a new width moves the rows.
  if (innerWidth !== shownWidth) showCurrent();
  else measureBanner();
  shownWidth = innerWidth;
  board.cancel();
  board.layout();
  fitPop();
});
// Typing updates only the results, so the search field keeps its focus and caret.
function updateSearch() {
  if (current) return showSearch();
  if (view === "rooms") {
    matchLimits.clear();
    if (query.trim()) tileFilter = "all";
    showMatches();
    return;
  }
  itemPage = 0;
  updateList();
}
function showMatches() {
  updateTiles(root, viewContext());
  board.layout();
}
function updateList() {
  root.querySelector("[data-list]").innerHTML = view === "items" ? itemList(viewContext()) : containerList(viewContext());
  // The list changed page without a render; the next render compares with this one.
  navigation.showingPage(itemPage);
}
function showSearch() {
  const panel = document.querySelector("#search-results");
  if (!panel) return;
  if (!query.trim()) {
    panel.hidden = true;
    return;
  }
  const { total, results } = searchInventory(index, query);
  panel.hidden = false;
  panel.innerHTML = `<div class="results-label">${total} result${total === 1 ? "" : "s"}${total > 30 ? " · showing first 30" : ""}</div>${
    results.map(searchResult).join("") || '<p class="no-results">No matches yet. Try an item, room, or detail.</p>'}`;
}
function focusSearch() {
  closePop();
  if (!root.querySelector("#search")?.offsetParent) navigate();
  root.querySelector("#search")?.focus();
}
// One popover is open at a time. They stay in the page so status text can update.
let openPop = null;
function closePop(restoreFocus = false) {
  if (!openPop) return;
  const { panel, toggle } = openPop;
  openPop = null;
  panel.hidden = true;
  toggle.setAttribute("aria-expanded", "false");
  if (restoreFocus && toggle.isConnected) toggle.focus();
}
// Menus that drop down scroll inside short windows.
function fitPop() {
  const panel = openPop?.panel;
  if (panel?.dataset.pop === "spaces") return placeSpaces(panel, openPop.toggle);
  if (panel) panel.style.maxHeight = `${Math.max(140, innerHeight - panel.getBoundingClientRect().top - 10)}px`;
}
function togglePop(toggle, moveFocus = true) {
  const name = toggle.dataset.popToggle, wasOpen = openPop?.toggle === toggle;
  closePop();
  if (wasOpen) return;
  const panel = root.querySelector(`[data-pop="${name}"]`);
  if (name === "spaces") {
    panel.querySelector("[data-tree]").innerHTML = treeView(viewContext());
  }
  panel.hidden = false;
  toggle.setAttribute("aria-expanded", "true");
  openPop = { panel, toggle };
  panel.scrollTop = 0;
  fitPop();
  if (name === "spaces" && moveFocus) (panel.querySelector(".tree-open") || panel.querySelector("button")).focus({ preventScroll: true });
}
function toggleBranch(button) {
  const id = button.dataset.treeToggle, tree = button.closest("[data-tree]"), ctx = viewContext();
  const roots = tree.dataset.tree ? [index.byId.get(tree.dataset.tree)] : index.children.get(null) || [];
  expanded.set(id, !isExpanded(ctx, index.byId.get(id), roots.length));
  tree.innerHTML = treeView(ctx, roots);
  const toggle = [...tree.querySelectorAll("[data-tree-toggle]")].find((entry) => entry.dataset.treeToggle === id);
  if (!toggle) return;
  // The arrow is a new element, so it turns only if it first shows the old state.
  const open = toggle.getAttribute("aria-expanded");
  toggle.setAttribute("aria-expanded", String(open !== "true"));
  getComputedStyle(toggle.querySelector(".icon")).transform;
  toggle.setAttribute("aria-expanded", open);
  toggle.focus();
}
function setTheme(theme) {
  document.documentElement.classList.add("changing");
  setTimeout(() => document.documentElement.classList.remove("changing"), 220);
  applyTheme(theme);
  let saved = true;
  try {
    localStorage.setItem("haven-theme", theme);
  } catch {
    saved = false;
  }
  render();
  root.querySelector('[data-pop-toggle="theme"]').focus();
  if (!saved) toast("Theme changed for this session. Browser storage is unavailable.", true);
}
function setRoomMode(mode) {
  if (mode === roomMode) return;
  roomMode = mode;
  itemPage = 0;
  try { localStorage.setItem("haven-room-view", mode); } catch {}
  render();
  const control = root.querySelector(`.segmented [data-room-mode="${mode}"]`);
  (control.offsetParent ? control : root.querySelector('[data-pop-toggle="room-tools"]')).focus();
}
function changePage(button) {
  const before = itemPage;
  itemPage = Number(button.dataset.itemPage);
  if (current) render();
  else { const held = navigation.holdList(); updateList(); navigation.listMotion(Math.sign(itemPage - before), held); }
  const section = root.querySelector(".items-section");
  // From here, Tab goes to the first item rather than on from the end of the list.
  section.tabIndex = -1;
  section.focus({ preventScroll: true });
  section.scrollIntoView({ block: "start" });
}
// Each button carries one of these data attributes; its value is passed along.
const actions = {
  popToggle: (_, button) => togglePop(button),
  treeToggle: (_, button) => toggleBranch(button),
  home: () => navigate(),
  open: (id) => navigate(id),
  up: () => navigate(index.byId.get(current)?.parentId ?? null),
  target: (id, button) => navigate(id, button.dataset.item || null),
  find: (id) => navigate(index.itemById.get(id).locationId, id),
  all: () => openList("items"),
  allContainers: () => openList("containers"),
  roomContainers: (id) => openList("containers", id),
  moreMatches(id) {
    const list = root.querySelector(`[data-tile="${CSS.escape(id)}"] [data-tile-matches]`), shown = list.querySelectorAll(".search-result").length;
    matchLimits.set(id, shown + 50);
    showMatches();
    list.querySelectorAll(".search-result")[shown]?.focus();
  },
  resetSizes() {
    board.follow(saveBoard(() => resetRoomSizes(state), () => "Every room is back to an automatic size and place."));
  },
  openAccount: () => account.open(),
  searchEverything() {
    const words = query;
    navigate();
    const search = root.querySelector("#search");
    query = search.value = words;
    updateSearch();
    search.focus();
  },
  goSearch: () => focusSearch(),
  roomFilter(filter) {
    matchLimits.clear();
    tileFilter = filter;
    query = root.querySelector("#search").value = "";
    showMatches();
  },
  containerRoom(id) {
    if ((id || null) === containerRoom) return;
    const order = [...root.querySelectorAll("[data-container-room]")].map((b) => b.dataset.containerRoom || null);
    const turn = Math.sign(order.indexOf(id || null) - order.indexOf(containerRoom));
    containerRoom = id || null;
    root.querySelectorAll("[data-container-room]").forEach((button) =>
      button.setAttribute("aria-pressed", String(button.dataset.containerRoom === id)));
    const held = navigation.holdList();
    updateList();
    navigation.listMotion(turn, held);
  },
  roomMode: (mode) => setRoomMode(mode),
  setTheme: (theme) => setTheme(theme),
  itemPage: (_, button) => changePage(button),
  locationSettings: (id) => editLocation(index.byId.get(id), null),
  roomScan: (id) => showRoomScan(id),
  addRoot: () => editLocation(null, null),
  addContainer: () => editLocation(null, null, true),
  addLocation: () => editLocation(null, current),
  addItem: () => editItem(),
  editItem: (id) => editItem(index.itemById.get(id)),
  editLocation: () => editLocation(index.byId.get(current), null),
  moveContainer: () => moveContainer(current),
  deleteLocation: () => deleteLocation(current),
  export: () => exportData(),
  import: () => importData(),
};
root.addEventListener("click", (event) => {
  // Dialogs and the house switcher handle their own buttons.
  if (event.target.closest("dialog, [data-house-switcher]")) return;
  const button = event.target.closest("button");
  // Within a space, the highlighted tab still leads back to its top-level list.
  if (!current && button?.matches('.dock [aria-current="page"]') && root.querySelector(".dock-pill")) return;
  if (button?.matches('.container-chips [aria-current="true"]') && root.querySelector(".reveal-edge")) return;
  if (!button) {
    const tile = event.target.closest("[data-tile]");
    if (tile) navigate(tile.dataset.tile);
    return;
  }
  const name = Object.keys(button.dataset).find((key) => Object.hasOwn(actions, key));
  if (!name) return;
  if (!["popToggle", "treeToggle"].includes(name)) closePop();
  actions[name](button.dataset[name], button);
});
function clearClosedEditor(event) {
  const dialog = event.currentTarget;
  if (!dialog.open) {
    // Native form bookkeeping can retain a detached form. Empty it first so
    // its destination options and photo controls are released as well.
    dialog.querySelectorAll("form").forEach((form) => {
      form.dispatchEvent(new Event("dispose"));
      form.onsubmit = null;
      form.querySelectorAll("select").forEach((select) => select.replaceChildren());
      form.replaceChildren();
    });
    dialog.replaceChildren();
    dialog.oncancel = dialog.onclose = null;
    delete dialog.close;
  }
}
function editorOwner(dialog) {
  const form = dialog.querySelector("form");
  return () => dialog.isConnected && dialog.open && dialog.querySelector("form") === form;
}
function releaseEditorChoices(dialog) {
  dialog.querySelectorAll("select").forEach((select) => {
    select.onfocus = select.onblur = select.onpointerdown = select.onchange = null;
    select.replaceChildren();
  });
}
function modal(title, description, fields, onSubmit, label = "Save", { destructive = false } = {}) {
  const d = document.querySelector("#editor");
  const openedVersion = inventoryEpoch;
  // Native select bookkeeping can retain a closed form's option descendants.
  // Empty choices before native close, including auth and house-switch closes.
  const nativeClose = HTMLDialogElement.prototype.close;
  d.close = (...args) => {
    releaseEditorChoices(d);
    nativeClose.apply(d, args);
    // The fading form stays painted briefly after focus returns to the page.
    form.setAttribute("aria-hidden", "true");
  };
  delete d.dataset.entry;
  delete d.dataset.places;
  delete d.dataset.pane;
  d.classList.toggle("delete-dialog", destructive);
  d.setAttribute("aria-labelledby", "editor-title");
  d.setAttribute("aria-describedby", "editor-description");
  d.querySelectorAll("form").forEach((form) => {
    form.dispatchEvent(new Event("dispose"));
    form.onsubmit = null;
    form.querySelectorAll("select").forEach((select) => select.replaceChildren());
    form.replaceChildren();
  });
  const content = `<p class="modal-description" id="editor-description">${description}</p>${fields}`;
  d.innerHTML = `<form><div class="modal-heading"><div><h2 id="editor-title">${title}</h2></div><button type="button" class="icon-button" data-cancel aria-label="Close dialog">${icon("close")}</button></div>${destructive ? `<div class="delete-content">${content}</div>` : content}<div class="modal-actions"><button type="button" class="${destructive ? "primary" : "secondary"}" data-cancel ${destructive ? "autofocus" : ""}>Cancel</button><button type="submit" class="${destructive ? "secondary destructive-action" : "primary"}">${label}</button></div></form>`;
  const cancel = () => {
    d.close();
    if (inventoryEpoch === openedVersion) return;
    // What was typed in the search field stays.
    rememberPage();
    route();
  };
  d.querySelectorAll("[data-cancel]").forEach((button) => { button.onclick = cancel; });
  d.oncancel = (event) => {
    // Dismissing a file picker also fires a bubbling cancel event.
    if (event.target !== d) return;
    if (d.dataset.pane) {
      event.preventDefault();
      form.querySelector(".phone-back").click();
      return;
    }
    releaseEditorChoices(d);
    queueMicrotask(() => {
      if (!event.defaultPrevented && !d.open && inventoryEpoch !== openedVersion) route();
    });
  };
  const form = d.querySelector("form"), ownsEditor = editorOwner(d);
  let submitting = false;
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (submitting || !ownsEditor()) return;
    submitting = true;
    const data = new FormData(form);
    const controls = [...form.querySelectorAll('input, select, textarea, button[type="submit"]')]
      .map((control) => [control, control.disabled]);
    controls.forEach(([control]) => { control.disabled = true; });
    try {
      // A layout that is still being saved comes first, or one would undo the other.
      await savesUnderway;
      if (!ownsEditor()) return;
      await onSubmit(data, d, ownsEditor);
    } catch (error) {
      if (ownsEditor() && error.name !== "AbortError") {
        if (form.querySelector("[data-settings-error]")) showSettingsError(d, error);
        else toast(error.message || "Could not save. Please try again.", true);
      }
    } finally {
      submitting = false;
      if (ownsEditor()) controls.forEach(([control, disabled]) => { control.disabled = disabled; });
    }
  };
  // Closed forms can retain parsed backups and decoded photo editor images
  // through their handlers until the next navigation or modal is opened.
  d.onclose = (event) => {
    if (d.open) return;
    const fade = d.getAnimations().find((a) => a.transitionProperty === "opacity");
    if (!fade) return clearClosedEditor(event);
    form.inert = true;
    form.setAttribute("aria-hidden", "true");
    const dispose = () => {
      if (form.parentNode === d) clearClosedEditor({ currentTarget: d });
    };
    fade.finished.then(dispose, dispose);
  };
  d.showModal();
  if (destructive) d.querySelector(".modal-actions [data-cancel]").focus({ preventScroll: true });
  else focusWindow(d);
}
function colorFields(selected = "sage") {
  return `<fieldset class="color-picker" aria-describedby="photo-color-help"><legend>Color</legend><div class="color-options">${inventoryColors.map((color) => `<label class="color-option ${color}"><input type="radio" name="color" value="${color}" ${selected === color ? "checked" : ""}><span>${color}</span></label>`).join("")}</div><p id="photo-color-help" class="modal-description" data-photo-color-note hidden>Your photo keeps its own colors. Choose artwork to use these colors.</p></fieldset>`;
}
function destinationOptions(selected, excluded = new Set()) {
  return index.sortedLocations().filter((l) => !excluded.has(l.id))
    .map((l) => `<option value="${esc(l.id)}" ${l.id === selected ? "selected" : ""}>${esc(l.path)}${l.id === selected ? " (current)" : ""}</option>`).join("");
}
function showSettingsError(dialog, message) {
  if (message?.name === "AbortError" || !dialog.open) return;
  const error = dialog.querySelector("[data-settings-error]");
  if (!error) return;
  error.textContent = message?.message || message;
  error.hidden = false;
  // Save stays in view while the end of the form, where this message is, may not be.
  error.scrollIntoView({ block: "nearest" });
}
function addDeleteOption(kind, onDelete, { disabledReason = "" } = {}) {
  const dialog = document.querySelector("#editor");
  const button = document.createElement("button");
  button.type = "button";
  button.className = "secondary editor-delete";
  button.innerHTML = `${icon("trash")} Delete ${kind}`;
  if (disabledReason) {
    button.disabled = true;
    button.setAttribute("aria-describedby", "editor-delete-help");
    const help = document.createElement("p");
    help.id = "editor-delete-help";
    help.className = "modal-description";
    help.textContent = disabledReason;
    dialog.querySelector(".modal-actions").before(help);
  }
  button.onclick = () => {
    dialog.close();
    onDelete();
  };
  // On a phone it ends the form, so the bar that stays in view keeps to one row.
  const actions = dialog.querySelector(".modal-actions");
  if (matchMedia("(max-width: 480px)").matches) actions.before(button);
  else actions.prepend(button);
}
function addImportOption(kind, destination) {
  const dialog = document.querySelector("#editor");
  const button = document.createElement("button");
  button.type = "button";
  button.className = "secondary import-existing";
  button.textContent = `Import existing ${kind}`;
  button.onclick = () => importExisting(kind,
    kind === "item" ? dialog.querySelector('[name="location"]').value : destination);
  dialog.querySelector(".modal-description").after(button);
}
function importExisting(kind, destination) {
  const isContainer = kind === "container";
  // A destination's ancestors cannot be moved into it without creating a cycle.
  const excluded = new Set();
  for (let location = index.byId.get(destination); location; location = index.byId.get(location.parentId))
    excluded.add(location.id);
  const candidates = (isContainer ? state.locations : state.items)
    .filter((entry) => isContainer
      ? entry.parentId !== null && entry.parentId !== destination && !excluded.has(entry.id)
      : entry.locationId !== destination)
    .map((entry) => ({
      ...entry,
      path: isContainer ? index.path(entry.id) : `${index.path(entry.locationId)} / ${entry.name}`,
    }))
    .sort((a, b) => a.path.localeCompare(b.path));
  modal(
    `Import existing ${kind}`,
    `Move an existing ${kind} to <strong>${esc(index.path(destination))}</strong>. ${isContainer
      ? "Everything inside, including nested containers and scans, moves with it. Pins showing its old position in other scans will be cleared."
      : "Its scan pins will be cleared so you can mark its new position."}`,
    `${candidates.length
      ? `<label>Choose ${kind}<select name="source" required><option value="">Select an existing ${kind}</option>${candidates.map((entry) => `<option value="${esc(entry.id)}">${esc(entry.path)}</option>`).join("")}</select></label>`
      : `<p class="modal-description">No ${isContainer ? "containers" : "items"} are available to import into this location. ${isContainer ? "Rooms, this container, its ancestors, and containers already directly here cannot be imported." : "Items already here are not listed."}</p>`}
      <button type="button" class="text-button" data-create-new>Create a new ${kind}</button>
      <p class="warning" data-settings-error role="alert" hidden></p>`,
    async (data, dialog, ownsEditor) => {
      try {
        const next = isContainer
          ? transferContainer(state, data.get("source"), destination)
          : transferItem(state, data.get("source"), destination);
        if (!await save(next)) throw Error(`Could not save this move. Your ${kind} has not moved. ${saveFailure}`);
        if (!ownsEditor()) return;
        dialog.close();
        render();
        toast(`${isContainer ? "Container" : "Item"} moved to ${index.path(destination)}.`);
      } catch (error) {
        showSettingsError(dialog, error);
      }
    },
    `Move ${kind} here`,
  );
  const dialog = document.querySelector("#editor");
  const submit = dialog.querySelector('[type="submit"]');
  submit.disabled = true;
  const source = dialog.querySelector('[name="source"]');
  if (source) source.onchange = () => {
    submit.disabled = !source.value;
    dialog.querySelector("[data-settings-error]").hidden = true;
  };
  dialog.querySelector("[data-create-new]").onclick = () => {
    if (isContainer) editLocation(null, destination);
    else {
      editItem(null, destination);
    }
  };
}
// Where a form puts something. If the user left the place alone, a move that was
// still being saved when the form opened counts, rather than being undone.
const chosenPlace = (chosen, shown, latest) => chosen === shown && latest ? latest : chosen;
function editLocation(l, parent, chooseParent = false) {
  const isRoom = l ? l.parentId === null : parent === null && !chooseParent;
  let getImage;
  modal(
    `${l ? "Edit" : "Add"} ${isRoom ? "a room" : "a container"}`,
    isRoom
      ? "Give this part of your home a name."
      : l ? "Update this container or choose a new destination." : "Create a home for the things inside this space.",
    `<label>${isRoom ? "Room" : "Container"}<input name="inventoryLabel" autocomplete="off" required maxlength="100" placeholder="${isRoom ? "e.g. Living room" : "e.g. Top drawer"}" value="${esc(l?.name || "")}"></label><label>Description <span>optional</span><textarea name="description" autocomplete="off" maxlength="500" placeholder="What makes this space yours?">${esc(l?.description || "")}</textarea></label>${colorFields(l?.color)}${imageFields(isRoom)}${l && !isRoom ? `<label>Destination<select name="parent">${destinationOptions(l.parentId, descendants(index, l.id))}</select></label><p class="modal-description">Changing destination moves everything inside. Pins showing the old position in other scans will be cleared.</p>` : ""}${chooseParent ? `<label>Location<select name="parent">${destinationOptions(null)}</select></label>` : ""}<p class="warning" data-settings-error role="alert" hidden></p>`,
    async (data, d, ownsEditor) => {
      const name = data.get("inventoryLabel").trim();
      if (!name) return;
      let next = state, image;
      const parentId = !l && !chooseParent ? parent : isRoom ? null : chosenPlace(data.get("parent"), l?.parentId, index.byId.get(l?.id)?.parentId);
      if (!isRoom && !index.byId.has(parentId)) {
        showSettingsError(d, "Choose a valid location before saving.");
        return;
      }
      try {
        image = getImage();
        if (l && !isRoom) next = transferContainer(state, l.id, parentId);
      } catch (error) {
        showSettingsError(d, error);
        return;
      }
      const entry = {
        id: l?.id || newId(),
        parentId,
        ...savedImage(image),
        name,
        description: data.get("description").trim(),
        color: d.querySelector('input[name="color"]:checked')?.value || "sage",
        ...(index.byId.get(l?.id)?.size && { size: index.byId.get(l.id).size }),
      };
      if (
        await save({
          ...next,
          locations: l
            ? next.locations.map((x) => (x.id === l.id ? entry : x))
            : [...next.locations, entry],
        })
      ) {
        if (!ownsEditor()) return;
        d.close();
        render();
        toast(l ? "Space updated" : "A new space, ready for your things");
      } else {
        showSettingsError(d, `Could not save your changes. ${saveFailure}`);
      }
    },
  );
  getImage = bindImagePicker(document.querySelector("#editor"), l && imageOf(l),
    isRoom ? defaultRoomArt() : `<div class="container-art">${icon("folder")}</div>`, locationImage, isRoom ? "living" : null);
  if (l) addDeleteOption(isRoom ? "room" : "container", () => deleteLocation(l.id));
  if (!l && !isRoom && !chooseParent) addImportOption("container", parent);
  if (!l) layoutEntry(root.querySelector("#editor"), isRoom ? "room" : "container", index, viewContext().houseName, parent);
}
function editItem(item, destination = current, repeat = false) {
  const pinned = item && state.markers?.some((marker) => marker.kind === "item" && marker.targetId === item.id);
  let getImage;
  modal(
    item ? "Edit item" : "Add an item",
    "A little detail now makes it easy to find later.",
    `<label>Item<input name="inventoryLabel" autocomplete="off" required maxlength="150" placeholder="e.g. Spare keys" value="${esc(item?.name || "")}"></label><label>Description <span>optional · Where exactly?</span><textarea name="notes" autocomplete="off" maxlength="1000" placeholder="e.g. In the small blue box, behind the books">${esc(item?.notes || "")}</textarea></label><label>Location<select name="location">${state.locations.map((l) => `<option value="${esc(l.id)}" ${l.id === (item?.locationId || destination) ? "selected" : ""}>${esc(index.path(l.id))}</option>`).join("")}</select></label>${pinned ? '<p class="warning" data-pin-note hidden>Moving this item clears its pin from the 3D scan, so you can mark its new spot.</p>' : ""}${colorFields(item?.color)}${imageFields("item")}<p class="warning" data-settings-error role="alert" hidden></p>`,
    async (data, d, ownsEditor) => {
      const name = data.get("inventoryLabel").trim();
      if (!name) return;
      const entry = {
        id: item?.id || newId(),
        name,
        notes: data.get("notes").trim(),
        locationId: chosenPlace(data.get("location"), item?.locationId, index.itemById.get(item?.id)?.locationId),
        color: d.querySelector('input[name="color"]:checked')?.value || "sage",
      };
      if (!index.byId.has(entry.locationId)) {
        showSettingsError(d, "Choose a valid location before saving.");
        return;
      }
      let next;
      try {
        Object.assign(entry, savedImage(getImage()));
        next = item ? transferItem(state, item.id, entry.locationId) : state;
      } catch (error) {
        showSettingsError(d, error);
        return;
      }
      if (
        await save({
          ...next,
          items: item
            ? state.items.map((i) => (i.id === item.id ? entry : i))
            : [...state.items, entry],
        })
      ) {
        if (!ownsEditor()) return;
        d.close();
        if (listedItems().some((saved) => saved.id === entry.id)) itemPage = pageOf(entry.id);
        render();
        toast("Item saved. Right where it belongs.");
        if (!item && data.has("add-next")) editItem(null, entry.locationId, true);
      } else {
        showSettingsError(d, `Could not save your changes. ${saveFailure}`);
      }
    },
  );
  getImage = bindImagePicker(document.querySelector("#editor"), item && imageOf(item),
    `<div class="container-art">${icon("box")}</div>`, itemImage);
  if (pinned) document.querySelector('#editor [name="location"]').onchange = (event) => {
    document.querySelector("#editor [data-pin-note]").hidden = event.target.value === item.locationId;
  };
  if (item) addDeleteOption("item", () => deleteItem(item.id));
  if (!item) {
    addImportOption("item", destination);
    layoutEntry(root.querySelector("#editor"), "item", index, viewContext().houseName, null, repeat);
  }
}
function confirmDelete(title, description, fn, label = "Delete") {
  const version = inventoryEpoch;
  modal(
    title,
    description,
    '<p class="warning" data-settings-error role="alert" hidden></p>',
    async (_, d) => {
      try {
        if (inventoryEpoch !== version) throw Error("Your inventory changed. Cancel and start again to review the latest contents.");
        await fn(d);
      } catch (error) {
        showSettingsError(d, error);
      }
    },
    label,
    { destructive: true },
  );
}
function deleteItem(id) {
  const item = index.itemById.get(id);
  if (!item) return;
  confirmDelete(
    `Delete ${esc(item.name)}?`,
    "This item and its scan pins will be removed from your inventory. This cannot be undone.",
    async (dialog) => {
      const ownsEditor = editorOwner(dialog);
      if (!await save(removeItem(state, id))) throw Error(`Could not save this deletion. Your item has not been deleted. ${saveFailure}`);
      if (!ownsEditor()) return;
      dialog.close();
      render();
      toast(`${item.name} deleted.`);
    },
    "Delete item",
  );
}
async function finishLocationDeletion(id, options, dialog) {
  const ownsEditor = editorOwner(dialog);
  const location = index.byId.get(id);
  const keptContents = options.mode === "move" && (index.children.get(id)?.length || index.items.get(id)?.length);
  const next = closeRows(removeLocation(state, id, options), location, board.visibleRows());
  if (!await save(next)) throw Error(`Could not save this deletion. Nothing has been moved or deleted. ${saveFailure}`);
  if (!ownsEditor()) return;
  dialog.close();
  if (current && !index.byId.has(current)) navigate(location.parentId);
  else render();
  toast(`${location.name} deleted.${keptContents ? " Contents kept safely." : ""}`);
}
function deleteLocation(id) {
  const location = index.byId.get(id);
  if (!location) return;
  const ids = descendants(index, id);
  const containers = state.locations.filter((entry) => entry.id !== id && ids.has(entry.id));
  const items = state.items.filter((item) => ids.has(item.locationId));
  const kind = location.parentId === null ? "room" : "container";
  const scanNote = "The deleted space’s own 3D scan will also be removed. This cannot be undone.";
  if (!containers.length && !items.length) {
    confirmDelete(`Delete ${esc(location.name)}?`, `This ${kind} is empty. ${scanNote}`,
      (dialog) => finishLocationDeletion(id, { mode: "move" }, dialog), `Delete ${kind}`);
    return;
  }
  const destinations = destinationOptions(null, ids);
  const moves = createDeletionMoves({ rootId: id, containers, items, index, esc, destinations });
  const summary = `${containers.length} container${containers.length === 1 ? "" : "s"} and ${items.length} item${items.length === 1 ? "" : "s"}`;
  chooseSpaceDeletion({ name: location.name, kind, summary, destinations, moves, scanNote,
    finish: (options, dialog) => finishLocationDeletion(id, options, dialog) });
}
async function finishHouseDeletion(id, options, dialog) {
  const ownsEditor = editorOwner(dialog);
  const house = inventory.houses.find((entry) => entry.id === id);
  const keptContents = options.mode === "move" && inventoryForHouse(inventory, id).locations.length;
  const next = removeHouse(inventory, id, options);
  if (!await saveInventory(next)) throw Error(`Could not save this deletion. Nothing has been moved or deleted. ${saveFailure}`);
  if (!ownsEditor()) return;
  dialog.close();
  const destination = options.destinationHouseId || options.roomDestinations?.values().next().value;
  if (options.mode === "move" && destination) activateHouse(destination);
  rememberHouse();
  inventoryChanges.dispatchEvent(new Event("replace"));
  visited.delete(pageKey);
  startPage = null;
  history.replaceState(historyEntry(), "", "#");
  navigate(null, null, { remember: false });
  root.querySelector("[data-house-toggle]")?.focus();
  toast(`${house.name} deleted.${keptContents ? " Contents kept safely." : ""}`);
}
function deleteHouse(id) {
  const house = inventory.houses.find((entry) => entry.id === id);
  if (!house) return;
  if (inventory.houses.length < 2) {
    toast(LAST_HOUSE_DELETE_MESSAGE, true);
    return;
  }
  const contents = inventoryForHouse(inventory, id);
  const rooms = contents.locations.filter((location) => location.parentId === null);
  const containers = contents.locations.filter((location) => location.parentId !== null);
  if (!rooms.length) {
    confirmDelete(`Delete ${esc(house.name)}?`, "This house is empty. This cannot be undone.",
      (dialog) => finishHouseDeletion(id, { mode: "move" }, dialog), "Delete house");
    return;
  }
  const houses = inventory.houses.filter((entry) => entry.id !== id);
  const destinations = houses.map((entry) => `<option value="${esc(entry.id)}">${esc(entry.name)}</option>`).join("");
  // Only separate moves need a cross-house location index and full paths.
  let moveIndex;
  const destinationIndex = () => {
    if (moveIndex) return moveIndex;
    const allIndex = createIndex(inventory);
    const houseNames = new Map(inventory.houses.map((entry) => [entry.id, entry.name]));
    const owners = new Map();
    const pending = inventory.locations.filter((location) => location.parentId === null);
    for (let position = 0; position < pending.length; position++) {
      const location = pending[position];
      owners.set(location.id, location.parentId === null ? location.houseId : owners.get(location.parentId));
      for (const child of allIndex.children.get(location.id) || []) pending.push(child);
    }
    const path = (locationId) => `${houseNames.get(owners.get(locationId))} / ${allIndex.path(locationId)}`;
    let sorted;
    return moveIndex = { byId: allIndex.byId, path, sortedLocations: () => sorted ||= allIndex.sortedLocations()
      .map((location) => ({ id: location.id, path: path(location.id) })).sort((a, b) => a.path.localeCompare(b.path)) };
  };
  const moves = createDeletionMoves({ rootId: id, rooms, houses, containers, items: contents.items,
    index: { get byId() { return destinationIndex().byId; }, path: (id) => destinationIndex().path(id),
      sortedLocations: () => destinationIndex().sortedLocations() }, esc, destinations });
  const summary = `${rooms.length} room${rooms.length === 1 ? "" : "s"}, ${containers.length} container${containers.length === 1 ? "" : "s"}, and ${contents.items.length} item${contents.items.length === 1 ? "" : "s"}`;
  chooseSpaceDeletion({ name: house.name, kind: "house", summary, destinations, moves,
    scanNote: "Rooms keep their own 3D scans when moved.",
    moveDescription: "Keep your rooms, containers, and items, then delete only this house.",
    noDestinationMessage: "There is no other house to move contents to. Cancel and add another house to keep the contents, or choose Delete everything.",
    finish: (options, dialog) => finishHouseDeletion(id, options, dialog) });
}
function chooseSpaceDeletion({ name, kind, summary, destinations, moves, scanNote,
  moveDescription = `Keep your containers and items, then delete only this ${kind}.`,
  noDestinationMessage = "There is no destination outside this space. Cancel and add another room to keep the contents, or choose Delete everything.",
  finish }) {
  const version = inventoryEpoch;
  modal(
    `Delete ${esc(name)}?`,
    `This ${kind} contains ${summary}. Choose what happens to the contents before deleting it.`,
    `<fieldset class="deletion-choices"><legend>What should happen to the contents?</legend>
      <label class="deletion-option"><input type="radio" name="delete-mode" value="move" ${destinations ? "checked" : "disabled"} required><span><strong>Move contents</strong><small>${moveDescription}</small></span></label>
      <label class="deletion-option"><input type="radio" name="delete-mode" value="delete" required><span><strong>Delete everything</strong><small>Delete this ${kind} and everything inside. You will confirm again.</small></span></label>
    </fieldset>
    ${destinations ? "" : `<p class="warning">${noDestinationMessage}</p>`}
    <fieldset data-delete-move ${destinations ? "" : "hidden disabled"}>
      ${moves.fields}
      <p class="modal-description">Pins showing moved contents in their old positions will be cleared. ${scanNote}</p>
    </fieldset><p class="warning" data-settings-error role="alert" hidden></p>`,
    async (data, dialog) => {
      try {
        if (inventoryEpoch !== version) throw Error("Your inventory changed. Cancel and start again to review the latest contents.");
        if (data.get("delete-mode") === "delete") {
          dialog.close();
          confirmDelete(
            `Delete everything in ${esc(name)}?`,
            `Permanently delete this ${kind}, ${summary}, and their scans and pins. This cannot be undone.`,
            (confirmation) => finish({ mode: "delete" }, confirmation),
            "Delete everything",
          );
          return;
        }
        if (data.get("delete-mode") !== "move") throw Error("Choose what should happen to the contents.");
        await finish(moveEditor.read(data), dialog);
      } catch (error) {
        showSettingsError(dialog, error);
      }
    },
    "Move contents & delete",
    { destructive: true },
  );
  const dialog = document.querySelector("#editor");
  const moveEditor = moves.bind(dialog);
  const update = () => {
    const mode = dialog.querySelector('[name="delete-mode"]:checked')?.value;
    const moving = mode === "move";
    const moveFields = dialog.querySelector("[data-delete-move]");
    moveFields.hidden = moveFields.disabled = !moving;
    moveEditor.update(moving);
    const submit = dialog.querySelector('[type="submit"]');
    submit.textContent = moving ? "Move contents & delete" : "Continue";
    submit.disabled = !mode;
    dialog.querySelector("[data-settings-error]").hidden = true;
  };
  dialog.querySelectorAll('[name="delete-mode"], [name="move-layout"]').forEach((input) => input.onchange = update);
  update();
}
let toastTimer;
function toast(message, error = false) {
  // An open form covers the message, so it says what went wrong itself.
  const editor = document.querySelector("#editor");
  if (error && editor?.open) showSettingsError(editor, message);
  const el = document.querySelector("#toast");
  el.textContent = message;
  // Right after a render the message needs a hidden style to fade in from.
  getComputedStyle(el).opacity;
  el.className = `visible ${error ? "error" : ""}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("visible"), 5000);
}
async function exportData() {
  try {
    const recovering = !!storageIssue && !account.uid;
    toast(recovering ? "Preparing raw recovery metadata…" : "Preparing a full backup, including room scans…");
    let backup;
    if (recovering) {
      const raw = localStorage.getItem("haven-inventory");
      if (raw === null) throw Error("Saved data is unavailable. Reload to retry; no data has been replaced.");
      backup = new Blob([raw], { type: "application/json" });
    } else backup = await createBackupBlob(inventory);
    const url = URL.createObjectURL(backup);
    const a = document.createElement("a");
    a.href = url;
    a.download = `haven-${recovering ? "raw-recovery" : "backup"}-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast(recovering ? "Raw recovery metadata exported unchanged. Scan files remain on this device."
      : "Backup ready. Keep it somewhere safe.");
  } catch (error) {
    toast(error.message || "Could not export the backup.", true);
  }
}
function importData() {
  const owner = account.authEpoch;
  const version = inventoryEpoch;
  const scope = getAssetScope();
  const isCurrent = () => account.authEpoch === owner && inventoryEpoch === version && getAssetScope() === scope;
  const staleMessage = "Your account or inventory changed. Please choose the backup again.";
  const requireCurrent = () => { if (!isCurrent()) throw Error(staleMessage); };
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".json,application/json";
  input.onchange = async () => {
    try {
      const file = input.files[0];
      if (!file) return;
      if (file.size > MAX_BACKUP_BYTES)
        throw Error("This backup exceeds the 250 MB restore limit.");
      const text = await file.text();
      requireCurrent();
      const parsed = JSON.parse(text);
      const modern = parsed.format === "haven-backup" && parsed.version === 2;
      const data = modern ? parsed.inventory : parsed;
      if (!validState(data) || (modern && !Array.isArray(parsed.assets)))
        throw Error("That file is not a valid Haven backup.");
      if (!modern && data.scans?.length)
        throw Error(
          "This backup is missing its scan files. Restore a full backup instead.",
        );
      if (root.querySelector("#editor").open)
        throw Error("Finish or close the open form, then choose the backup again.");
      modal(
        "Restore this backup?",
        `Replace all your houses with ${data.houses?.length || 1} house(s), ${data.locations.length} spaces, ${data.items.length} items, and ${data.scans?.length || 0} scans? Export a backup first to keep a copy of every house.`,
        "",
        async (_, dialog) => {
          const form = dialog.querySelector("form");
          const ownsDialog = () => dialog.isConnected && dialog.open && dialog.querySelector("form") === form;
          const buttons = dialog.querySelectorAll("button");
          buttons.forEach((b) => (b.disabled = true));
          const preventClose = (e) => e.preventDefault();
          dialog.addEventListener("cancel", preventClose);
          let staged, persisted = false;
          try {
            requireCurrent();
            if (!ownsDialog()) throw Error(staleMessage);
            staged = modern
              ? await stageBackup(parsed)
              : { inventory: data, rollback: async () => {} };
            if (!isCurrent() || !ownsDialog()) {
              throw Error(staleMessage);
            }
            if (!await saveInventory(staged.inventory, { replaceUnreadable: true })) {
              throw Error("Could not save the restored inventory.");
            }
            persisted = true;
            const restoredVersion = inventoryEpoch;
            if (staged.commit) await staged.commit().catch(() => {});
            if (account.authEpoch !== owner || getAssetScope() !== scope ||
                inventoryEpoch !== restoredVersion || !ownsDialog()) return;
            storageIssue = "";
            dialog.close();
            visited.clear();
            expanded.clear();
            navigate(null, null, { remember: false });
            inventoryChanges.dispatchEvent(new Event("replace"));
            toast("All houses, inventory, and scans have been restored.");
          } catch (error) {
            if (staged && !persisted) await staged.rollback().catch(() => {});
            if (error.name === "AbortError") return;
            toast(error.message || "Could not restore the backup.", true);
            if (ownsDialog())
              form.querySelector(".modal-description").textContent = error.message;
          } finally {
            dialog.removeEventListener("cancel", preventClose);
            buttons.forEach((b) => (b.disabled = false));
          }
        },
        "Restore",
      );
    } catch (error) {
      toast(error.message || "That file is not a valid Haven backup.", true);
    }
  };
  input.click();
}
let scanOpening = false;
async function showRoomScan(id) {
  if (scanOpening) return;
  scanOpening = true;
  const page = current;
  const houseId = activeHouseId, owner = account.authEpoch, version = inventoryEpoch;
  try {
    const { openScanViewer } = await import("./scan-viewer.js");
    if (current !== page || activeHouseId !== houseId || account.authEpoch !== owner || inventoryEpoch !== version) return;
    // Whoever opened a form while this was loading has moved on.
    if (root.querySelector("#editor").open) return;
    await openScanViewer(id, {
      getState: () => state,
      getIndex: () => index,
      getScope: () => account.uid,
      cleanupAssets: () => account.cleanupAssets(),
      subscribe(listener) {
        inventoryChanges.addEventListener("replace", listener);
        return () => inventoryChanges.removeEventListener("replace", listener);
      },
      save,
      navigate,
      toast,
      esc,
      onClose: renderSaved,
    });
  } catch (error) {
    toast(error.message || "Could not open the 3D viewer.", true);
  } finally {
    scanOpening = false;
  }
}
// Redraws the page after a save that ran in the background. A form that was opened
// in the meantime stays, and so does the place in the search field.
function renderSaved() {
  const editor = root.querySelector("#editor");
  if (editor.open) {
    // The form may have redrawn the page itself, or opened another one in its place.
    editor.addEventListener("close", () => { if (editor.isConnected) renderSaved(); }, { once: true });
    return;
  }
  const typed = document.activeElement?.id === "search" ? document.activeElement : null;
  const { selectionStart, selectionEnd } = typed || {};
  render();
  if (!typed) return;
  const search = root.querySelector("#search");
  search?.focus({ preventScroll: true });
  search?.setSelectionRange(selectionStart, selectionEnd);
}
// Whether the house on screen is still the one from when this was called.
function sameInventory() {
  const houseId = activeHouseId, owner = account.authEpoch, version = replacements;
  return () => houseId === activeHouseId && owner === account.authEpoch && version === replacements;
}
function inTurn(work) {
  const isSame = sameInventory(), turn = Promise.race([savesUnderway.then(() => isSame() && work(isSame)), replaced]);
  savesUnderway = turn.catch(() => {});
  return turn;
}
// Saves a new order or size and redraws the home page, menus included.
const saveBoard = (change, describe) => inTurn(async (isSame) => {
  let message;
  try {
    const next = change();
    message = describe();
    if (!await save(next, { background: true })) return false;
  } catch (error) {
    if (error.name !== "AbortError") toast(error.message || "Could not save the new layout.", true);
    return false;
  }
  // The save can end after someone signed out, and must not show up there.
  if (!isSame()) return false;
  renderSaved();
  // Announced once the new page is in place, or screen readers miss it.
  setTimeout(() => {
    const status = root.querySelector("[data-board-status]");
    if (status && isSame()) status.textContent = message;
  }, 100);
  return true;
});
const dropInventory = (kind, id, destination) => inTurn(async (isSame) => {
  const record = kind === "container" ? index.byId.get(id) : state.items.find((i) => i.id === id);
  if (!record) return;
  try {
    const next = kind === "container"
      ? transferContainer(state, id, destination)
      : transferItem(state, id, destination);
    if (next === state || !await save(next, { background: true }) || !isSame()) return;
    renderSaved();
    toast(`Moved ${record.name} to ${index.path(destination)}.`);
    return true;
  } catch (error) {
    if (error.name === "AbortError") return;
    toast(error.message || "Could not move this item or container.", true);
  }
});
function moveContainer(id) {
  const container = index.byId.get(id);
  if (!container || container.parentId === null) return;
  const excluded = descendants(index, id);
  const options = destinationOptions(container.parentId, excluded);
  const destinationCount = state.locations.length - excluded.size;
  modal(
    `Move ${esc(container.name)}`,
    "Choose a room or another container. Everything inside moves with it. Pins showing its old position in other scans will be cleared.",
    `<label>Destination<select name="destination" required>${options}</select></label>${destinationCount === 1 ? '<p class="modal-description">Add another room or container to create a destination.</p>' : ""}<p class="warning" data-move-error role="alert" hidden></p>`,
    async (data, d, ownsEditor) => {
      const destination = data.get("destination");
      try {
        const next = transferContainer(state, id, destination);
        if (!await save(next))
          throw Error(`Could not save this move. Your container has not moved. ${saveFailure}`);
        if (!ownsEditor()) return;
        d.close();
        render();
        toast(`Moved ${container.name} to ${index.path(destination)}.`);
      } catch (error) {
        if (error.name === "AbortError") return;
        const message = d.querySelector("[data-move-error]");
        if (!message || !d.open) return;
        message.textContent = error.message;
        message.hidden = false;
      }
    },
    "Move container",
  );
  const dialog = document.querySelector("#editor");
  const submit = dialog.querySelector('[type="submit"]');
  submit.disabled = true;
  dialog.querySelector('[name="destination"]').onchange = (event) => {
    submit.disabled = event.target.value === container.parentId;
    dialog.querySelector("[data-move-error]").hidden = true;
  };
}
let routed = "";
function route(event) {
  if (waitingForInventory) {
    if (event) startPage = { state: history.state, hash: location.hash };
    return;
  }
  // Back fires popstate and then hashchange for the same entry. A second render
  // would replace the page that is sliding in with a still copy.
  const visit = location.href + "|" + (history.state?.key ?? "");
  if (event?.type === "hashchange" && visit === routed) return;
  // The page being left is still on screen here, so its state can be kept.
  if (event) {
    rememberPage();
    startPage = null;
  }
  itemPage = 0;
  query = "";
  highlight = null;
  tileFilter = "all";
  containerRoom = null;
  matchLimits.clear();
  const entry = history.state;
  let unresolvedLegacyRoom = null;
  const foreignHistory = entry?.houseId && entry.scope !== getAssetScope();
  const hash = foreignHistory ? "" : location.hash.slice(1);
  if (!foreignHistory && inventory.houses.some((house) => house.id === entry?.houseId))
    activateHouse(entry.houseId);
  if (hash === "items" || hash === "containers") {
    view = hash;
    current = null;
  } else {
    view = "rooms";
    try {
      current = hash.startsWith("room/")
        ? decodeURIComponent(hash.slice(5))
        : null;
    } catch {
      current = null;
    }
    if (current && !index.byId.has(current)) {
      const locations = new Map(inventory.locations.map((location) => [location.id, location]));
      let location = locations.get(current);
      while (location && location.parentId !== null) location = locations.get(location.parentId);
      if (location) activateHouse(location.houseId);
      if (!index.byId.has(current)) {
        if (!entry?.houseId || entry.pendingRoom === current) unresolvedLegacyRoom = current;
        current = null;
      }
    }
  }
  pageKey = entry?.key || newPageKey();
  const page = visited.get(pageKey);
  if (page && !foreignHistory && entry.houseId === activeHouseId) {
    ({ query, tileFilter, containerRoom, itemPage } = page);
    for (const [id, limit] of page.limits) matchLimits.set(id, limit);
  }
  const nextEntry = historyEntry();
  if (unresolvedLegacyRoom) nextEntry.pendingRoom = unresolvedLegacyRoom;
  history.replaceState(nextEntry, "", unresolvedLegacyRoom ? `#room/${encodeURIComponent(unresolvedLegacyRoom)}`
    : current ? `#room/${encodeURIComponent(current)}`
    : view === "rooms" ? "#" : `#${view}`);
  routed = location.href + "|" + (history.state?.key ?? "");
  render();
}
window.addEventListener("hashchange", route);
window.addEventListener("popstate", route);
document.addEventListener("keydown", (e) => {
  if (waitingForInventory || document.querySelector("dialog[open]")) return;
  if (e.key === "/" && !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) {
    e.preventDefault();
    focusSearch();
  }
  if (e.key === "Escape") {
    closePop(true);
    hideSearchResults();
  }
});
function hideSearchResults() {
  const panel = document.querySelector("#search-results");
  if (panel) panel.hidden = true;
}
document.addEventListener("click", (e) => {
  if (!e.target.closest(".search-wrap")) hideSearchResults();
  // The path is fixed at click time, so it still holds after a tree re-renders.
  if (openPop && !e.composedPath().includes(openPop.toggle.closest(".pop-anchor"))) closePop();
});
// Tabbing out of a menu closes it, so focus never sits behind it.
root.addEventListener("focusin", (e) => {
  if (openPop && !openPop.toggle.closest(".pop-anchor").contains(e.target)) closePop();
  if (!e.target.closest(".search-wrap")) hideSearchResults();
});
window.addEventListener("storage", (e) => {
  if (e.storageArea && e.storageArea !== localStorage) return;
  try {
    account.externalChange(e.key, e);
  } catch {
    storageIssue = recoveryMessage;
    inventoryEpoch++;
    if (waitingForInventory) return;
    render();
    toast(
      recoveryMessage,
      true,
    );
  }
});
// Lists have no rooms to drop on, so dragging over Spaces opens the tree of them.
root.addEventListener("dragenter", (event) => {
  const toggle = event.target.closest?.('[data-pop-toggle="spaces"]');
  if (toggle && openPop?.toggle !== toggle && root.classList.contains("inventory-dragging")) {
    togglePop(toggle, false);
    root.dispatchEvent(new Event("drop-targets-added"));
  }
});
board = setupRoomBoard(root, {
  getRooms: () => index.children.get(null) || [],
  fitTile: (tile, room, size) => fitTile(index, tile, room, size),
  onOrder: (ids, id) => saveBoard(() => reorderRooms(state, ids), () => `${index.byId.get(id).name} is now ${ids.indexOf(id) + 1} of ${ids.length}.`),
  onPlace: (sizes, id) => saveBoard(() => placeRooms(state, sizes), () => `${index.byId.get(id).name} is now in column ${sizes.get(id).x + 1}, row ${sizes.get(id).y + 1}, ${sizes.get(id).w} wide and ${sizes.get(id).h} tall.`),
  onSize: (id, size) => saveBoard(() => resizeRoom(state, id, size), () => size
    ? `${index.byId.get(id).name} is now ${size.w} wide and ${size.h} tall.` : `${index.byId.get(id).name} is back to an automatic size.`),
});
cancelDrag = setupInventoryDrag(root, { getState: () => state, getIndex: () => index, onMove: dropInventory });
if (waitingForInventory) {
  // An offline account without a cache may never receive a server snapshot.
  // Let the owner retry or sign out without offering edits to starter rooms.
  const offer = setTimeout(() => {
    const button = document.createElement("button");
    button.className = "secondary start-continue";
    button.textContent = account.uid ? "Open account" : "Continue on this device";
    button.onclick = () => account.uid ? account.open() : showInventory();
    root.querySelector(".start").append(button);
  }, 5000);
  function showInventory() {
    if (!waitingForInventory) return;
    clearTimeout(offer);
    waitingForInventory = false;
    route();
  }
  account.firstInventory.then(showInventory);
} else route();
