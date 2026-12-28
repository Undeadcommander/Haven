import { test, expect } from "./fixture.js";

const room = (id, name, houseId) => ({ id, parentId: null, name, description: "", color: "sage", ...(houseId && { houseId }) });
const inventory = (locations, houses) => ({ version: 1, items: [], locations, ...(houses && { houses }) });
const home = inventory([room("shed", "Shed"), room("attic", "Attic")]);
const newer = inventory([room("shed", "Shed"), room("cellar", "Cellar")]);

// The first sign-in answer and the cloud version arrive only when a test says so.
async function open(page, hash, { device = home, account, cloud } = {}) {
  await page.route("**/src/firebase-config.json*", (route) => route.fulfill({ contentType: "application/javascript",
    body: 'export default {apiKey:"test",authDomain:"test.invalid",projectId:"test",storageBucket:"test",appId:"test"};' }));
  await page.route("**/src/firebase-service.js*", (route) => route.fulfill({ contentType: "application/javascript", body: `
export async function createFirebaseService() {
  return {
    watchAuth(callback) { window.auth = (uid) => callback(uid ? { uid, displayName: uid, email: "a@example.test" } : null); return () => {}; },
    async login() { window.auth("bob"); }, async logout() { window.auth(null); },
    watch(uid, onValue, onError) {
      window.cloudReady = (revision) => onValue(revision ? { revision } : null);
      window.cloudError = () => onError(Error("Offline"));
      return () => {};
    },
    async read() { return ${JSON.stringify(cloud ?? null)}; },
    async publish(uid, value, base) { return base + 1; },
  };
}` }));
  await page.addInitScript(({ device, account }) => {
    if (localStorage.getItem("haven-inventory")) return;
    if (device) localStorage.setItem("haven-inventory", JSON.stringify(device));
    if (account) localStorage.setItem("haven-account:alice", JSON.stringify({ inventory: account, revision: 1, dirty: false }));
  }, { device, account });
  await page.goto(`/${hash}`);
  await page.waitForFunction(() => window.auth);
}
const auth = (page, uid) => page.evaluate((uid) => window.auth(uid), uid);
const title = (page, name) => expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeVisible();
const hash = (page) => page.evaluate(() => location.hash);
// Lets every step that follows an auth or cloud answer finish.
const settle = (page) => page.waitForTimeout(300);

test("signed out: a room link and its reload stay in the room", async ({ page }) => {
  await open(page, "#room/attic");
  for (let visit = 0; visit < 2; visit++) {
    await auth(page, null);
    await settle(page);
    await title(page, "Attic");
    expect(await hash(page)).toBe("#room/attic");
    await page.reload();
    await page.waitForFunction(() => window.auth);
  }
});

test("signed out: a search typed before the sign-in check survives it", async ({ page }) => {
  await open(page, "");
  const search = page.locator("#search");
  await search.fill("shed");
  await auth(page, null);
  await settle(page);
  await expect(search).toHaveValue("shed");
});

test("signed in: a reload stays in the room, through a newer account version", async ({ page }) => {
  await open(page, "#room/shed", { account: home, cloud: newer });
  await auth(page, "alice");
  await title(page, "Shed");
  await page.reload();
  await page.waitForFunction(() => window.auth);
  await auth(page, "alice");
  await title(page, "Shed");
  await page.evaluate(() => window.cloudReady(2));
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("haven-account:alice")).revision)).toBe(2);
  await settle(page);
  await title(page, "Shed");
  expect(await hash(page)).toBe("#room/shed");
});

test("signed in: a link to a room that only the account has opens once it loads", async ({ page }) => {
  await open(page, "#room/cellar", { account: home, cloud: newer });
  await auth(page, "alice");
  await settle(page);
  await page.evaluate(() => window.cloudReady(2));
  await title(page, "Cellar");
  expect(await hash(page)).toBe("#room/cellar");
});

test("moving on while the account loads is not undone when it arrives", async ({ page }) => {
  await open(page, "#room/shed", { account: home, cloud: newer });
  await auth(page, "alice");
  await title(page, "Shed");
  await page.getByRole("button", { name: "Back to all rooms", exact: true }).click();
  await page.evaluate(() => window.cloudReady(2));
  await expect(page.getByRole("button", { name: "Open Cellar", exact: true })).toBeVisible();
  expect(await hash(page)).toBe("");
});

test("a link to a room in another house opens that house", async ({ page }) => {
  await open(page, "#room/dock", { device: inventory([room("shed", "Shed", "home"), room("dock", "Dock", "lake")],
    [{ id: "home", name: "Home" }, { id: "lake", name: "Lake" }]) });
  await auth(page, null);
  await settle(page);
  await title(page, "Dock");
});

test("a room that does not exist still opens the home page", async ({ page }) => {
  await open(page, "#room/missing", { account: home, cloud: newer });
  await auth(page, "alice");
  await page.evaluate(() => window.cloudReady(2));
  await expect(page.getByRole("button", { name: "Open Cellar", exact: true })).toBeVisible();
});

test("signing in, switching account and signing out still go to the home page", async ({ page }) => {
  await open(page, "#room/shed", { account: home });
  await auth(page, null);
  await title(page, "Shed");
  for (const uid of ["alice", "bob", null]) {
    await auth(page, uid);
    await expect.poll(() => hash(page)).toBe("");
    await settle(page);
    await page.locator(".room-card").first().getByRole("button", { name: /^Open / }).first().click();
    await expect.poll(() => hash(page)).toContain("#room/");
  }
});

test("another account never opens the previous account's room", async ({ page }) => {
  await open(page, "#room/shed", { account: home });
  await auth(page, "alice");
  await title(page, "Shed");
  await page.reload();
  await page.waitForFunction(() => window.auth);
  await auth(page, "bob");
  await settle(page);
  expect(await hash(page)).toBe("");
});

const addItem = async (page, name) => {
  await page.getByRole("button", { name: "Add item", exact: true }).first().click();
  await page.getByRole("textbox", { name: "Item", exact: true }).fill(name);
};
const saveForm = (page) => page.locator("#editor").getByRole("button", { name: /^Save(?: room| item| container)?$/ }).click();
const savedItems = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("haven-inventory")).items.map((item) => item.name));
// What Firebase leaves behind for a user who is still signed in.
const signedInBefore = (page) => page.addInitScript(() => localStorage.setItem("firebase:authUser:test:[DEFAULT]", "{}"));

test("a signed-in home refresh goes from the outline straight to the cached rooms", async ({ page }) => {
  await open(page, "", { device: null, account: home });
  await auth(page, "alice");
  await page.reload();
  await page.waitForFunction(() => window.auth);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.keyboard.press("/");
  await expect(page.locator(".start")).toBeVisible();
  await expect(page.locator(".room-card")).toHaveCount(0);
  await auth(page, "alice");
  await expect(page.locator(".card-name")).toHaveText(["Shed", "Attic"]);
});

test("a saved sign-in with no usable cache waits for cloud rooms, even with guest rooms", async ({ page }) => {
  await signedInBefore(page);
  await open(page, "", { cloud: newer });
  await expect(page.locator(".start")).toBeVisible();
  await page.evaluate(() => localStorage.setItem("haven-account:alice", "{}"));
  await auth(page, "alice");
  await expect(page.locator(".start")).toBeVisible();
  await expect(page.locator(".room-card")).toHaveCount(0);
  await page.evaluate(() => window.cloudReady(2));
  await expect(page.locator(".card-name")).toHaveText(["Shed", "Cellar"]);
});

test("a saved sign-in that expired opens the device inventory", async ({ page }) => {
  await signedInBefore(page);
  await open(page, "");
  await expect(page.locator(".start")).toBeVisible();
  await auth(page, null);
  await expect(page.locator(".card-name")).toHaveText(["Shed", "Attic"]);
});

test("a room refresh keeps its link through device changes and an uncached account load", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await open(page, "#room/cellar", { cloud: newer });
  await auth(page, "alice");
  await page.evaluate(() => window.cloudReady(2));
  await title(page, "Cellar");
  await page.evaluate(() => localStorage.removeItem("haven-account:alice"));
  await page.reload();
  await page.waitForFunction(() => window.auth);
  await page.evaluate((device) => {
    for (const value of ["{", JSON.stringify(device)]) {
      localStorage.setItem("haven-inventory", value);
      window.dispatchEvent(new StorageEvent("storage", { key: "haven-inventory", newValue: value }));
    }
  }, home);
  await auth(page, "alice");
  await expect(page.locator(".start")).toBeVisible();
  expect(await hash(page)).toBe("#room/cellar");
  await page.evaluate(() => window.cloudReady(2));
  await title(page, "Cellar");
  expect(errors).toEqual([]);
});

test("a bookmarked device room waits for the signed-in inventory, even across an account change", async ({ page }) => {
  await signedInBefore(page);
  await open(page, "#room/attic", { cloud: newer });
  await expect(page.locator(".start")).toBeVisible();
  for (const uid of ["alice", "bob"]) {
    await auth(page, uid);
    await expect(page.locator(".start")).toBeVisible();
    await expect(page.locator(".room-card")).toHaveCount(0);
  }
  await page.evaluate(() => window.cloudReady(2));
  await expect(page.locator(".card-name")).toHaveText(["Shed", "Cellar"]);
  expect(await hash(page)).toBe("");
});

test("a silent cloud connection offers account controls without exposing starter rooms", async ({ page }) => {
  await signedInBefore(page);
  await open(page, "", { cloud: newer });
  await auth(page, "alice");
  const proceed = page.getByRole("button", { name: "Open account" });
  await expect(proceed).toBeVisible({ timeout: 10000 });
  await proceed.click();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await page.getByRole("button", { name: "Sync now" }).click();
  await page.keyboard.press("Escape");
  await expect(page.locator(".room-card")).toHaveCount(0);
  await page.evaluate(() => window.cloudReady(2));
  await expect(page.locator(".card-name")).toHaveText(["Shed", "Cellar"]);
});

test("a sign-in service failure releases the outline and explains device mode", async ({ page }) => {
  await signedInBefore(page);
  await open(page, "");
  await page.route("**/src/firebase-service.js*", (route) => route.fulfill({
    contentType: "application/javascript",
    body: 'export function createFirebaseService() { throw Error("Offline"); }',
  }));
  await page.reload();
  await expect(page.locator("[data-account-status]")).toContainText("Account connection is unavailable");
  await expect(page.locator(".card-name")).toHaveText(["Shed", "Attic"]);
});

for (const result of ["empty", "offline"]) {
  test(`an uncached account can finish startup when the cloud is ${result}`, async ({ page }) => {
    await signedInBefore(page);
    await open(page, "", { device: null });
    await auth(page, "alice");
    await expect(page.locator(".start")).toBeVisible();
    await page.evaluate((result) => result === "empty" ? window.cloudReady(0) : window.cloudError(), result);
    await expect(page.getByRole("button", { name: "Open Living room", exact: true })).toBeVisible();
    if (result === "offline") await expect(page.locator("[data-account-status]")).toContainText("Offline");
  });
}

test("signed out: items can be saved before the sign-in check, and an open form survives it", async ({ page }) => {
  await open(page, "#room/shed");
  await addItem(page, "Early item");
  await saveForm(page);
  await expect(page.locator("#editor")).toBeHidden();
  expect(await savedItems(page)).toEqual(["Early item"]);
  await addItem(page, "Later item");
  await auth(page, null);
  await settle(page);
  await expect(page.getByRole("textbox", { name: "Item", exact: true })).toHaveValue("Later item");
  await saveForm(page);
  await expect(page.locator("#editor")).toBeHidden();
  expect(await savedItems(page)).toEqual(["Early item", "Later item"]);
});

test("a saved sign-in keeps saving on hold, says why, and saves once it turns out to have ended", async ({ page }) => {
  await signedInBefore(page);
  await open(page, "#room/shed");
  await page.getByRole("button", { name: "Continue on this device" }).click();
  await addItem(page, "Waiting item");
  await saveForm(page);
  await expect(page.locator("[data-settings-error]")).toContainText("account is still loading");
  expect(await savedItems(page)).toEqual([]);
  await auth(page, null);
  await settle(page);
  await saveForm(page);
  await expect(page.locator("#editor")).toBeHidden();
  expect(await savedItems(page)).toEqual(["Waiting item"]);
});

test("an account that loads over an open form says that the form was closed", async ({ page }) => {
  await signedInBefore(page);
  await open(page, "#room/shed", { account: home, cloud: newer });
  const closed = page.locator("#toast.visible").filter({ hasText: "closed without saving" });
  await page.getByRole("button", { name: "Continue on this device" }).click();
  await addItem(page, "Unsaved item");
  await auth(page, "alice");
  await expect(page.locator("#editor")).toBeHidden();
  await expect(closed).toBeVisible();
  // The newer account version redraws the page, and the message stays.
  await page.evaluate(() => window.cloudReady(2));
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("haven-account:alice")).revision)).toBe(2);
  await settle(page);
  await expect(closed).toBeVisible();
  expect(await savedItems(page)).toEqual([]);
});

test("a form closed by a newer account version says so", async ({ page }) => {
  await signedInBefore(page);
  await open(page, "#room/shed", { account: home, cloud: newer });
  await auth(page, "alice");
  await settle(page);
  await addItem(page, "Unsaved item");
  await page.evaluate(() => window.cloudReady(2));
  await expect(page.locator("#editor")).toBeHidden();
  await expect(page.locator("#toast.visible")).toContainText("closed without saving");
});

for (const key of ["firebase:authUser:test:[DEFAULT]", "haven-signed-in"]) {
  test(`signing in from another tab during startup puts saving on hold (${key})`, async ({ page }) => {
    await open(page, "#room/shed", { account: home });
    await addItem(page, "Early item");
    await page.evaluate((key) => localStorage.setItem(key, "{}"), key);
    await saveForm(page);
    await expect(page.locator("[data-settings-error]")).toContainText("account is still loading");
    expect(await savedItems(page)).toEqual([]);
  });
}

test("the note of a sign-in comes and goes with the account", async ({ page }) => {
  await open(page, "", { account: home });
  const note = () => page.evaluate(() => localStorage.getItem("haven-signed-in"));
  await auth(page, "alice");
  await settle(page);
  expect(await note()).toBe("yes");
  await auth(page, null);
  await settle(page);
  expect(await note()).toBe(null);
});

test("a message about an account's things is gone once that account is", async ({ page }) => {
  await open(page, "#room/shed", { account: home });
  await auth(page, "alice");
  await page.evaluate(() => window.cloudReady(1));
  await settle(page);
  await addItem(page, "Private document");
  await saveForm(page);
  await expect(page.locator("#toast.visible")).toContainText("Item saved");
  await auth(page, null);
  await expect.poll(() => hash(page)).toBe("");
  await settle(page);
  await expect(page.locator("#toast")).toHaveText("");
});
