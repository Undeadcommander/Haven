import test from "node:test";
import assert from "node:assert/strict";
import { imageChoices, imageOf, itemImageChoices, savedImage } from "../src/location-images.js";

// What the first version of Haven accepts as an image. It refuses the whole inventory
// for any other one, and can then replace changes that were not yet synced.
const known = ["living", "bedroom", "kitchen", "office", "garage", "bathroom", "box", "drawers", "shelf", "wardrobe",
  "keys", "book", "phone", "laptop", "headphones", "camera", "tools", "clothing", "shoes", "documents", "mug", "cables"];

test("artwork is saved in a way that the first version can read", () => {
  for (const [id] of [...imageChoices, ...itemImageChoices]) {
    const saved = savedImage(id);
    assert.ok(saved.image === undefined || known.includes(saved.image), id);
    assert.equal(imageOf(saved), id);
  }
  assert.equal(imageOf({ image: "box", art: "from a later version" }), "box");
  assert.equal(imageOf(savedImage(undefined)), undefined);
});
