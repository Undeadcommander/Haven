import { test } from "node:test";
import assert from "node:assert/strict";
import { forgetInventoryWrites, withInventoryWriteLock } from "../src/inventory-write-lock.js";

function globals(t, values) {
  for (const [name, value] of Object.entries(values)) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    t.after(() => {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    });
  }
}

// Model the IndexedDB transaction lifecycle, including store-wide exclusion,
// active request events, commit and abort. No browser or in-tab mutex is used.
function indexedDBModel({ manualCommit = false, openError, blocked = false, transactionError, readError } = {}) {
  const transactions = [], waiting = [];
  let active, closed = 0, opened = 0;
  function advance() {
    if (active || !waiting.length) return;
    active = waiting.shift();
    const transaction = active;
    queueMicrotask(() => {
      transaction.active = true;
      if (readError) {
        transaction.error = readError;
        transaction.abort();
        return;
      }
      transaction.request.onsuccess();
      if (!manualCommit && transaction.active) queueMicrotask(() => transaction.commit());
    });
  }
  const database = {
    createObjectStore(name) { assert.equal(name, "locks"); },
    close() { closed++; },
    transaction(name, mode) {
      assert.equal(name, "locks");
      assert.equal(mode, "readwrite", "readonly would not exclude competing tabs");
      if (transactionError) throw transactionError;
      const transaction = {
        active: false,
        objectStore(store) {
          assert.equal(store, name);
          return { get(key) { transaction.key = key; return transaction.request = {}; } };
        },
        commit() {
          assert.equal(active, transaction);
          transaction.active = false;
          active = null;
          transaction.oncomplete();
          advance();
        },
        abort() {
          assert.equal(active, transaction);
          transaction.active = false;
          active = null;
          queueMicrotask(() => { transaction.onabort(); advance(); });
        },
      };
      transactions.push(transaction);
      waiting.push(transaction);
      advance();
      return transaction;
    },
  };
  return {
    transactions,
    get closed() { return closed; },
    get opened() { return opened; },
    get active() { return active; },
    open(name, version) {
      opened++;
      assert.equal(name, "haven-inventory-write-locks");
      assert.equal(version, 1);
      const request = { result: database, error: openError };
      queueMicrotask(() => {
        if (openError) request.onerror();
        else if (blocked) { request.onblocked(); queueMicrotask(() => request.onsuccess()); }
        else { request.onupgradeneeded(); request.onsuccess(); }
      });
      return request;
    },
  };
}

test("Node queues synchronous callbacks by full storage key and survives callback failure", async () => {
  const order = [];
  let competing;
  const first = withInventoryWriteLock("haven-account:alice", () => {
    order.push("first");
    competing = withInventoryWriteLock("haven-account:alice", () => order.push("second"));
    assert.deepEqual(order, ["first"]);
    throw Error("Quota");
  });
  await assert.rejects(first, /Quota/);
  await competing;
  assert.deepEqual(order, ["first", "second"]);
  assert.equal(await withInventoryWriteLock("haven-inventory", () => 42), 42);
});

test("Web Locks use an exclusive lock named from the entire localStorage key", async (t) => {
  const requests = [];
  globals(t, { window: {}, navigator: { locks: {
    request(name, options, callback) {
      return new Promise((resolve, reject) => requests.push({ name, options, run() {
        try { resolve(callback()); } catch (error) { reject(error); }
      } }));
    },
  } } });
  let called = 0;
  const alice = withInventoryWriteLock("haven-account:alice", () => ++called);
  const bob = withInventoryWriteLock("haven-account:bob", () => ++called);
  const guest = withInventoryWriteLock("haven-inventory", () => ++called);
  assert.equal(called, 0);
  assert.deepEqual(requests.map(({ name }) => name), [
    "haven-inventory-write:haven-account:alice", "haven-inventory-write:haven-account:bob",
    "haven-inventory-write:haven-inventory",
  ]);
  for (const request of requests) {
    assert.deepEqual(request.options, { mode: "exclusive" });
    request.run();
  }
  assert.deepEqual(await Promise.all([alice, bob, guest]), [1, 2, 3]);
});

test("IndexedDB excludes independent tab modules until the readwrite transaction commits", async (t) => {
  const database = indexedDBModel({ manualCommit: true });
  globals(t, { window: {}, navigator: {}, indexedDB: database });
  const tabOne = await import("../src/inventory-write-lock.js?tab-one");
  const tabTwo = await import("../src/inventory-write-lock.js?tab-two");
  let checked, entered;
  const checking = new Promise((resolve) => { checked = resolve; });
  const entering = new Promise((resolve) => { entered = resolve; });
  const order = [];
  const first = tabOne.withInventoryWriteLock("haven-inventory", () => {
    assert.equal(database.active.active, true);
    order.push("first check/write");
    checked();
    return "saved";
  });
  const second = tabTwo.withInventoryWriteLock("haven-inventory", () => {
    assert.equal(database.active.active, true);
    order.push("second check/write");
    entered();
  });
  let firstSettled = false;
  first.then(() => { firstSettled = true; });
  await checking;
  assert.deepEqual(order, ["first check/write"]);
  assert.equal(firstSettled, false, "lock promise waits for transaction completion");
  assert.deepEqual(database.transactions.map((transaction) => transaction.key), ["haven-inventory", "haven-inventory"]);
  database.transactions[0].commit();
  assert.equal(await first, "saved");
  await entering;
  database.transactions[1].commit();
  await second;
  assert.deepEqual(order, ["first check/write", "second check/write"]);
  assert.equal(database.closed, 2);
});

test("IndexedDB abort releases the mutex and propagates the original write error", async (t) => {
  const database = indexedDBModel();
  globals(t, { window: {}, navigator: {}, indexedDB: database });
  const error = Error("Quota exceeded");
  const failed = withInventoryWriteLock("haven-account:alice", () => { throw error; });
  const next = withInventoryWriteLock("haven-account:alice", () => "next save");
  await assert.rejects(failed, (caught) => caught === error);
  assert.equal(await next, "next save");
  assert.equal(database.closed, 2);
});

for (const failure of ["open", "blocked", "transaction", "read"]) {
  test(`browser IndexedDB ${failure} failure never runs an unsafe in-process fallback`, async (t) => {
    const error = Error(`${failure} failed`);
    const database = indexedDBModel({
      openError: failure === "open" ? error : undefined,
      blocked: failure === "blocked",
      transactionError: failure === "transaction" ? error : undefined,
      readError: failure === "read" ? error : undefined,
    });
    globals(t, { window: {}, navigator: {}, indexedDB: database });
    let called = false;
    await assert.rejects(withInventoryWriteLock("haven-inventory", () => { called = true; }),
      failure === "blocked" ? /blocked/ : (caught) => caught === error);
    assert.equal(called, false);
  });
}

test("a rejected Web Lock request fails closed without switching backends", async (t) => {
  const database = indexedDBModel(), error = Error("Web Locks denied");
  globals(t, { window: {}, indexedDB: database, navigator: { locks: {
    request: async () => { throw error; },
  } } });
  await assert.rejects(withInventoryWriteLock("haven-inventory", () => assert.fail("unsafe write")),
    (caught) => caught === error);
  assert.equal(database.opened, 0);
});

for (const surface of ["window", "self"]) {
  test(`${surface} contexts without Web Locks and IndexedDB fail closed`, async (t) => {
    globals(t, { [surface]: {}, navigator: {}, indexedDB: undefined });
    await assert.rejects(withInventoryWriteLock("haven-inventory", () => assert.fail("unsafe write")),
      /Web Locks or IndexedDB/);
  });
}

test("lock callbacks cannot return asynchronous work", async () => {
  await assert.rejects(withInventoryWriteLock("haven-inventory", () => Promise.resolve()), /must be synchronous/);
  assert.equal(await withInventoryWriteLock("haven-inventory", () => "released"), "released");
});

// Two tabs' views of storage: the lock and database are shared, while each
// localStorage is a copy that receives the other tab's writes later.
function sharedMarkers(entries = {}) {
  const data = new Map(Object.entries(entries));
  return { data, open() {
    const request = {};
    queueMicrotask(() => {
      request.result = { close() {}, createObjectStore() {}, transaction() {
        const transaction = { objectStore: () => ({
          get: (key) => finish({ result: data.get(key) }),
          put: (value, key) => { data.set(key, value); return finish({ result: key }); },
          delete: (key) => { data.delete(key); return finish({}); },
        }) };
        let ended = false;
        const finish = (operation) => {
          queueMicrotask(() => {
            operation.onsuccess?.();
            queueMicrotask(() => { if (!ended) { ended = true; transaction.oncomplete?.(); } });
          });
          return operation;
        };
        transaction.abort = () => { ended = true; queueMicrotask(() => transaction.onabort?.()); };
        return transaction;
      } };
      request.onsuccess();
    });
    return request;
  } };
}
function storage(entries = {}) {
  const data = new Map(Object.entries(entries));
  return { data, getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value); }, removeItem: (key) => { data.delete(key); } };
}
const webLocks = { locks: { request: async (name, options, callback) => callback() } };
const stamp = "haven-write-stamp:haven-inventory";

for (const [backend, navigator] of [["Web Locks", webLocks], ["IndexedDB", {}]]) {
  test(`${backend}: a tab waits for the previous holder's write to reach its localStorage`, async (t) => {
    const localStorage = storage({ "haven-inventory": "old", [stamp]: "1" });
    globals(t, { window: {}, navigator, localStorage, indexedDB: sharedMarkers({ "haven-inventory": "2" }) });
    setTimeout(() => { localStorage.data.set("haven-inventory", "new"); localStorage.data.set(stamp, "2"); }, 60);
    let seen;
    await assert.rejects(withInventoryWriteLock("haven-inventory", () => {
      seen = localStorage.getItem("haven-inventory");
      if (seen !== "old") throw Error("changed in another tab");
      localStorage.setItem("haven-inventory", "lost update");
    }), /changed in another tab/);
    assert.equal(seen, "new");
    assert.equal(localStorage.getItem("haven-inventory"), "new");
  });

  test(`${backend}: a save is refused while another tab's newer write has not arrived`, async (t) => {
    const newer = `${Date.now()}-2`, localStorage = storage({ "haven-inventory": "old", [stamp]: "1" });
    const indexedDB = sharedMarkers({ "haven-inventory": newer });
    globals(t, { window: {}, navigator, localStorage, indexedDB });
    for (let attempt = 0; attempt < 2; attempt++)
      await assert.rejects(withInventoryWriteLock("haven-inventory", () => localStorage.setItem("haven-inventory", "lost update")),
        /Reload this tab/);
    assert.equal(localStorage.getItem("haven-inventory"), "old");
    assert.equal(indexedDB.data.get("haven-inventory"), newer);
  });

  test(`${backend}: a tab whose own later write lost its marker keeps saving`, async (t) => {
    const now = Date.now(), localStorage = storage({ "haven-inventory": "old", [stamp]: `${now}-3` });
    globals(t, { window: {}, navigator, localStorage, indexedDB: sharedMarkers({ "haven-inventory": `${now - 1}-2` }) });
    await withInventoryWriteLock("haven-inventory", () => localStorage.setItem("haven-inventory", "new"));
    assert.equal(localStorage.getItem("haven-inventory"), "new");
  });

  test(`${backend}: a write stamps both stores, and a read stamps neither`, async (t) => {
    const localStorage = storage({ "haven-inventory": "old" }), indexedDB = sharedMarkers();
    globals(t, { window: {}, navigator, localStorage, indexedDB });
    assert.equal(await withInventoryWriteLock("haven-inventory", () => localStorage.getItem("haven-inventory")), "old");
    assert.equal(indexedDB.data.size, 0);
    await withInventoryWriteLock("haven-inventory", () => localStorage.setItem("haven-inventory", "new"));
    assert.ok(localStorage.getItem(stamp));
    assert.equal(indexedDB.data.get("haven-inventory"), localStorage.getItem(stamp));
    await forgetInventoryWrites("haven-inventory");
    assert.equal(localStorage.getItem(stamp), null);
    assert.equal(indexedDB.data.size, 0);
  });

  test(`${backend}: a marker that nothing can match delays one save, not every save`, async (t) => {
    const localStorage = storage({ "haven-inventory": "old" }), indexedDB = sharedMarkers({ "haven-inventory": "lost" });
    globals(t, { window: {}, navigator, localStorage, indexedDB });
    let started = Date.now();
    await withInventoryWriteLock("haven-inventory", () => {});
    assert.ok(Date.now() - started >= 1900);
    started = Date.now();
    await withInventoryWriteLock("haven-inventory", () => localStorage.setItem("haven-inventory", "new"));
    assert.ok(Date.now() - started < 500);
    assert.equal(indexedDB.data.get("haven-inventory"), localStorage.getItem(stamp));
  });
}

test("Web Locks: a database that does not answer refuses one save, then no longer blocks saving", async (t) => {
  const localStorage = storage({ "haven-inventory": "old" });
  globals(t, { window: {}, navigator: webLocks, localStorage, indexedDB: { open: () => ({}) } });
  const save = () => withInventoryWriteLock("haven-inventory", () => localStorage.setItem("haven-inventory", "new"));
  await assert.rejects(save(), /try again/);
  assert.equal(localStorage.getItem("haven-inventory"), "old");
  await save();
  assert.equal(localStorage.getItem("haven-inventory"), "new");
  // A working database restores the check.
  globalThis.indexedDB = sharedMarkers();
  await save();
  globalThis.indexedDB = { open: () => ({}) };
  await assert.rejects(save(), /try again/);
});

test("IndexedDB: a write that fails afterwards still saves its marker", async (t) => {
  const localStorage = storage({ "haven-inventory": "old", [stamp]: "1" }), indexedDB = sharedMarkers({ "haven-inventory": "1" });
  globals(t, { window: {}, navigator: {}, localStorage, indexedDB });
  await assert.rejects(withInventoryWriteLock("haven-inventory", () => {
    localStorage.setItem("haven-inventory", "newer");
    throw Error("After write");
  }), /After write/);
  await assert.rejects(withInventoryWriteLock("haven-inventory", () => {
    localStorage.setItem("haven-inventory", "newest");
    throw null;
  }), (error) => error === null);
  assert.notEqual(localStorage.getItem(stamp), "1");
  assert.equal(indexedDB.data.get("haven-inventory"), localStorage.getItem(stamp));
});

test("Web Locks still save when the marker database is unavailable, and a failed write is still stamped", async (t) => {
  const localStorage = storage({ "haven-inventory": "old" });
  globals(t, { window: {}, navigator: webLocks, localStorage, indexedDB: indexedDBModel({ openError: Error("Blocked") }) });
  await withInventoryWriteLock("haven-inventory", () => localStorage.setItem("haven-inventory", "new"));
  assert.equal(localStorage.getItem("haven-inventory"), "new");
  const indexedDB = sharedMarkers();
  globalThis.indexedDB = indexedDB;
  localStorage.data.delete(stamp);
  await assert.rejects(withInventoryWriteLock("haven-inventory", () => {
    localStorage.setItem("haven-inventory", "newer");
    throw Error("After write");
  }), /After write/);
  assert.equal(indexedDB.data.get("haven-inventory"), localStorage.getItem(stamp));
});

for (const slow of ["opening", "saving"]) test(`Web Locks: a marker given up on while ${slow} never replaces a newer one`, async (t) => {
  const localStorage = storage({ "haven-inventory": "old" }), indexedDB = sharedMarkers();
  let opened = 0, writes = 0, aborted = false, late;
  const lateDone = new Promise((resolve) => { late = resolve; });
  // Reads answer at once; the first write is stuck until the lock has moved on.
  const stuck = { open() {
    const request = {};
    queueMicrotask(() => {
      const transaction = { objectStore: () => ({
        get: () => { const read = {}; queueMicrotask(() => transaction.oncomplete()); return read; },
        put: (value, key) => { writes++; lateDone.then(() => { if (!aborted) indexedDB.data.set(key, value); }); return {}; },
      }), abort() { aborted = true; } };
      request.result = { close() {}, transaction: () => transaction };
      if (slow === "opening" && opened++ > 0) lateDone.then(() => request.onsuccess());
      else request.onsuccess();
    });
    return request;
  } };
  globals(t, { window: {}, navigator: webLocks, localStorage, indexedDB: stuck });
  await withInventoryWriteLock("haven-inventory", () => localStorage.setItem("haven-inventory", "new"));
  assert.equal(localStorage.getItem("haven-inventory"), "new");
  indexedDB.data.set("haven-inventory", "another tab's newer marker");
  late();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(indexedDB.data.get("haven-inventory"), "another tab's newer marker");
  assert.equal(writes, slow === "saving" ? 1 : 0);
});
