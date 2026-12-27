import { validLocationImage, validItemImage } from "./location-images.js";
import { validScanData } from "./scan-data.js";
import { createLocationTree } from "./location-tree.js";
import { validHouses } from "./houses.js";
export const inventoryColors = ["sage", "sand", "blue", "rose", "mint", "lavender", "terracotta"];

export function initialState() {
  return {
    version: 1,
    locations: [
      {
        id: "living-room",
        parentId: null,
        name: "Living room",
        description:
          "The heart of the home. Keep track of the little things that make it yours.",
        color: "sage",
      },
      {
        id: "garage",
        parentId: null,
        name: "Garage",
        description:
          "A little room for big projects. Keep tools, gear, and weekend plans in their place.",
        color: "blue",
        image: "garage",
      },
      {
        id: "bathroom",
        parentId: null,
        name: "Bathroom",
        description:
          "A little calm for your daily rituals. Keep everyday essentials close at hand.",
        color: "sand",
        image: "bathroom",
      },
    ],
    items: [],
  };
}
export function validState(s) {
  if (
    !s ||
    s.version !== 1 ||
    !Array.isArray(s.locations) ||
    !Array.isArray(s.items)
  )
    return false;
  if (
    !s.locations.every((l) => l && typeof l === "object") ||
    !s.items.every((i) => i && typeof i === "object")
  )
    return false;
  const ids = new Set(s.locations.map((l) => l.id));
  if (ids.size !== s.locations.length) return false;
  for (const l of s.locations) {
    if (
      !validLocationImage(l.image) ||
      typeof l.id !== "string" ||
      typeof l.name !== "string" ||
      typeof l.description !== "string" ||
      (l.parentId !== null && typeof l.parentId !== "string") ||
      !inventoryColors.includes(l.color)
    )
      return false;
  }
  // Cycles and orphan chains cannot be reached from any root.
  if (createLocationTree(s.locations).order.length !== s.locations.length) return false;
  return (
    validHouses(s) &&
    validScanData(s) &&
    new Set(s.items.map((i) => i.id)).size === s.items.length &&
    s.items.every(
      (i) =>
        validItemImage(i.image) &&
        typeof i.id === "string" &&
        typeof i.name === "string" &&
        typeof i.notes === "string" &&
        (i.color === undefined || inventoryColors.includes(i.color)) &&
        ids.has(i.locationId),
    )
  );
}
export function createIndex(state) {
  const { byId, children, order, contains } = createLocationTree(state.locations);
  const items = new Map(), itemById = new Map();
  for (const i of state.items) {
    itemById.set(i.id, i);
    if (!items.has(i.locationId)) items.set(i.locationId, []);
    items.get(i.locationId).push(i);
  }
  const paths = new Map();
  function path(id) {
    if (paths.has(id)) return paths.get(id);
    const missing = [];
    let ancestor = byId.get(id);
    while (ancestor && !paths.has(ancestor.id)) {
      missing.push(ancestor);
      ancestor = byId.get(ancestor.parentId);
    }
    let value = ancestor ? paths.get(ancestor.id) : "";
    for (let position = missing.length - 1; position >= 0; position--) {
      const location = missing[position];
      value = location.parentId === null ? location.name : `${value} / ${location.name}`;
      paths.set(location.id, value);
    }
    if (!missing.length && !ancestor) paths.set(id, value);
    return value;
  }
  const rootOf = new Map();
  for (const l of order) rootOf.set(l.id, l.parentId === null ? l.id : rootOf.get(l.parentId));
  // Entries stay in the same order as state.items. ownLength marks where the
  // item's own words end and its location path begins.
  const search = state.items.map((i) => ({
    id: i.id, name: i.name, locationId: i.locationId,
    path: path(i.locationId),
    ownLength: `${i.name} ${i.notes}`.toLowerCase().length,
    text: `${i.name} ${i.notes} ${path(i.locationId)}`.toLowerCase(),
  }));
  const locationSearch = state.locations.map((l) => ({
    id: l.id, name: l.name, text: `${l.name} ${l.description}`.toLowerCase(),
  }));
  const summaries = new Map();
  for (let n = order.length - 1; n >= 0; n--) {
    const l = order[n],
      direct = items.get(l.id) || [];
    let count = direct.length;
    const preview = direct.slice(0, 3);
    for (const child of children.get(l.id) || []) {
      const summary = summaries.get(child.id);
      count += summary.count;
      preview.push(...summary.preview.slice(0, 3 - preview.length));
    }
    summaries.set(l.id, { count, preview });
  }
  const scanByLocation = new Map((state.scans || []).map((scan) => [scan.locationId, scan]));
  const markersByScan = new Map();
  for (const marker of state.markers || []) {
    if (!markersByScan.has(marker.scanId)) markersByScan.set(marker.scanId, []);
    markersByScan.get(marker.scanId).push(marker);
  }
  let destinations;
  const sortedLocations = () => destinations ||= state.locations
    .map((l) => ({ id: l.id, path: path(l.id) }))
    .sort((a, b) => a.path.localeCompare(b.path));
  return { byId, children, order, items, itemById, path, rootOf, search, locationSearch, summaries,
    contains, scanByLocation, markersByScan, sortedLocations };
}

export function searchInventory(index, query, limit = 30) {
  const terms = query.trim().toLowerCase().split(/\s+/);
  const results = [];
  let total = 0;
  if (!query.trim()) return { total, results };
  for (const item of index.search) {
    if (!terms.every((term) => item.text.includes(term))) continue;
    total++;
    if (results.length < limit) results.push({
      id: item.locationId, item: item.id, name: item.name, path: item.path, type: "box",
    });
  }
  for (const location of index.locationSearch) {
    if (!terms.every((term) => location.text.includes(term))) continue;
    total++;
    if (results.length < limit) results.push({
      id: location.id, name: location.name, path: index.path(location.id), type: "folder",
    });
  }
  return { total, results };
}
const searchTerms = (query) => query.trim().toLowerCase().split(/\s+/).filter(Boolean);

// Groups matches by room for the home screen. Things that match by their own
// words come first, then containers, then things that only match by location.
// limitFor(roomId) says how many matches to list; the totals always count all.
export function searchRooms(index, query, limitFor = () => 4) {
  const terms = searchTerms(query), rooms = new Map();
  if (!terms.length) return rooms;
  const matches = (text) => terms.every((term) => text.includes(term));
  const room = (id) => {
    if (!rooms.has(id)) rooms.set(id, { total: 0, limit: limitFor(id), own: [], spaces: [], nearby: [] });
    return rooms.get(id);
  };
  const add = (entry, list, hit) => {
    entry.total++;
    if (list.length < entry.limit) list.push(hit);
  };
  const roomNames = new Map((index.children.get(null) || []).map((l) => [l.id, matches(l.name.toLowerCase())]));
  for (const item of index.search) {
    if (!matches(item.text)) continue;
    const id = index.rootOf.get(item.locationId), known = rooms.get(id);
    // Once a room's list is full, further matches only need counting.
    if (known && known.own.length === known.limit && !roomNames.get(id)) {
      known.total++;
      continue;
    }
    const own = matches(item.text.slice(0, item.ownLength));
    // Searching for a room by name should not list everything inside it.
    if (!own && roomNames.get(id)) continue;
    const entry = room(id);
    add(entry, own ? entry.own : entry.nearby, { type: "box", id: item.locationId, item: item.id, name: item.name, path: item.path });
  }
  for (const location of index.locationSearch) {
    if (!matches(location.text)) continue;
    const id = index.rootOf.get(location.id), entry = room(id);
    if (id !== location.id)
      add(entry, entry.spaces, { type: "folder", id: location.id, name: location.name, path: index.path(location.parentId) });
  }
  return new Map([...rooms].map(([id, { total, limit, own, spaces, nearby }]) =>
    [id, { total, hits: [...own, ...spaces, ...nearby].slice(0, limit) }]));
}
export function filterItems(state, index, query) {
  const terms = searchTerms(query);
  return terms.length
    ? state.items.filter((_, position) => terms.every((term) => index.search[position].text.includes(term)))
    : state.items;
}
export function filterContainers(state, index, query, roomId = null) {
  const terms = searchTerms(query);
  return state.locations.filter((location) => location.parentId !== null &&
    (!roomId || index.rootOf.get(location.id) === roomId) &&
    (!terms.length || terms.every((term) => `${index.path(location.id)} ${location.description}`.toLowerCase().includes(term))));
}
// Quick filters go by an item's artwork and a short list of everyday words.
export const itemGroups = {
  tools: {
    label: "Tools & gear", images: ["tools", "cables"],
    words: /\b(tool|toolbox|drill|hammer|screwdriver|wrench|socket|saw|pliers|tape measure|ladder|level|sander|screw|nail|bolt|rope|tent|lantern|headlamp|flashlight|torch|batteries|battery|extension cord|cable|paint)s?\b/i,
  },
  essentials: {
    label: "Everyday essentials", images: ["keys", "phone", "headphones", "shoes"],
    words: /\b(key|wallet|passport|glasses|sunglasses|umbrella|first[- ]aid|medicine|toothbrush|toiletry|toiletries|towel|remote|charger|phone|headphone|backpack|jacket|coat)s?\b/i,
  },
};
const inGroup = ({ images, words }, item) => images.includes(item.image) || words.test(item.name);
// Asked on every home render, so the answer is kept for as long as the index is.
const groupAnswers = new WeakMap();
export function groupHasItems(state, index, group) {
  if (!groupAnswers.has(index)) groupAnswers.set(index, {});
  return groupAnswers.get(index)[group] ??= state.items.some((item) => inGroup(itemGroups[group], item));
}
export function groupRooms(state, index, group, limitFor = () => 4) {
  const rooms = new Map();
  for (const item of state.items) {
    if (!inGroup(itemGroups[group], item)) continue;
    const id = index.rootOf.get(item.locationId);
    if (!rooms.has(id)) rooms.set(id, { total: 0, limit: limitFor(id), hits: [] });
    const entry = rooms.get(id);
    entry.total++;
    if (entry.hits.length < entry.limit) entry.hits.push({
      type: "box", id: item.locationId, item: item.id, name: item.name, path: index.path(item.locationId),
    });
  }
  return rooms;
}
export function descendants(index, id) {
  const found = new Set(),
    stack = [id];
  while (stack.length) {
    const cur = stack.pop();
    found.add(cur);
    for (const c of index.children.get(cur) || []) stack.push(c.id);
  }
  return found;
}
