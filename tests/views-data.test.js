import { test } from "node:test";
import assert from "node:assert/strict";
import { createIndex, filterContainers, filterItems, groupRooms, initialState, searchRooms } from "../src/store.js";

function fixture() {
  const state = initialState();
  const place = (id, parentId, name, description = "") =>
    state.locations.push({ id, parentId, name, description, color: "sage" });
  place("cabinet", "living-room", "Cable cabinet");
  place("drawer", "cabinet", "Drawer", "Spare parts");
  place("shelf", "garage", "Shelf");
  state.items = [
    { id: "hdmi", locationId: "drawer", name: "HDMI", notes: "video lead" },
    { id: "book", locationId: "living-room", name: "Atlas", notes: "" },
    { id: "hammer", locationId: "shelf", name: "Hammer", notes: "" },
    { id: "ring", locationId: "bathroom", name: "Gold ring", notes: "", image: "keys" },
  ];
  return { state, index: createIndex(state) };
}

test("room search groups matches, putting own words before places", () => {
  const { index } = fixture();
  assert.equal(searchRooms(index, "  ").size, 0);
  const cable = searchRooms(index, "CABLE");
  assert.deepEqual([...cable.keys()], ["living-room"]);
  assert.deepEqual(cable.get("living-room").hits.map((hit) => hit.name), ["Cable cabinet", "HDMI"]);
  assert.deepEqual([...searchRooms(index, "lead hdmi").get("living-room").hits].map((hit) => hit.item), ["hdmi"]);
});

test("searching a room by name matches the room without listing its contents", () => {
  const { index } = fixture();
  const garage = searchRooms(index, "garage");
  assert.deepEqual([...garage.keys()], ["garage"]);
  assert.equal(garage.get("garage").total, 0);
  assert.deepEqual(garage.get("garage").hits, []);
});

test("room search counts everything but caps the listed matches", () => {
  const { state } = fixture();
  state.items = Array.from({ length: 50 }, (_, n) => ({ id: `i${n}`, locationId: "drawer", name: `Widget ${n}`, notes: "" }));
  const match = searchRooms(createIndex(state), "widget").get("living-room");
  assert.equal(match.total, 50);
  assert.equal(match.hits.length, 4);
  assert.equal(searchRooms(createIndex(state), "widget", () => 54).get("living-room").hits.length, 50);
});

test("item and container filters use names, details, places, and the chosen room", () => {
  const { state, index } = fixture();
  assert.equal(filterItems(state, index, ""), state.items);
  assert.deepEqual(filterItems(state, index, "drawer video").map((item) => item.id), ["hdmi"]);
  assert.deepEqual(filterContainers(state, index, "").map((entry) => entry.id), ["cabinet", "drawer", "shelf"]);
  assert.deepEqual(filterContainers(state, index, "spare").map((entry) => entry.id), ["drawer"]);
  assert.deepEqual(filterContainers(state, index, "", "garage").map((entry) => entry.id), ["shelf"]);
  assert.deepEqual(filterContainers(state, index, "drawer", "garage"), []);
});

test("quick filters go by artwork or whole everyday words", () => {
  const { state, index } = fixture();
  assert.deepEqual([...groupRooms(state, index, "tools").keys()], ["garage"]);
  assert.deepEqual([...groupRooms(state, index, "essentials").keys()], ["bathroom"]);
  state.items = [{ id: "monkey", locationId: "garage", name: "Monkey", notes: "" }];
  assert.equal(groupRooms(state, createIndex(state), "essentials").size, 0);
});
