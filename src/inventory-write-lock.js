const queues = new Map();
const databaseName = "haven-inventory-write-locks";
const storeName = "locks";
// Browsers may grant the lock before this tab's localStorage shows the previous
// holder's write. Each write therefore leaves a random stamp beside the value
// and in IndexedDB, which all tabs read consistently. A tab whose stamp differs
// is still behind and waits for its localStorage to catch up.
const catchUpLimit = 2000, markerLimit = 3000;
const timedOut = Symbol("timed out");
let databaseHung = false;
const stampKey = (storageKey) => `haven-write-stamp:${storageKey}`;
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function readLocal(key) {
  try { return globalThis.localStorage?.getItem(key) ?? null; } catch { return null; }
}
const isBehind = (storageKey, marker) => marker !== undefined && readLocal(stampKey(storageKey)) !== marker;
// After waiting in vain: cleared storage, a crash or an unsaved marker can leave
// one that never matches. This tab's copy is still current if the page opened
// after that write, or holds a later one. Otherwise saving could undo the write.
function requireCurrent(storageKey, marker) {
  const written = parseFloat(marker);
  if (written > performance.timeOrigin && written <= Date.now() &&
      !(parseFloat(readLocal(stampKey(storageKey))) > written))
    throw Error("This inventory changed in another tab, and the change has not arrived here yet. Reload this tab before editing further.");
}

// Runs the callback and stamps the value if it changed, even if it then failed.
function invokeAndStamp(storageKey, callback) {
  const before = readLocal(storageKey), write = {};
  try {
    write.result = invoke(callback);
  } catch (error) {
    write.failed = true;
    write.error = error;
  }
  if (readLocal(storageKey) !== before) {
    const stamp = `${Date.now()}-${Math.random()}`;
    try {
      globalThis.localStorage.setItem(stampKey(storageKey), stamp);
      write.stamp = stamp;
    } catch {}
  }
  return write;
}

function invoke(callback) {
  const result = callback();
  if (result && typeof result.then === "function")
    throw new TypeError("Inventory write lock callbacks must be synchronous.");
  return result;
}

// Best effort beside Web Locks, which already exclude other tabs: a blocked or
// missing database must not stop a save. One that does not answer in time says so,
// and is called off: finishing after the lock has moved on could undo a newer marker.
function marker(storageKey, mode, action) {
  if (!globalThis.indexedDB) return Promise.resolve();
  let over = false, transaction;
  const work = new Promise((resolve) => {
    try {
      const request = globalThis.indexedDB.open(databaseName, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(storeName);
      request.onerror = request.onblocked = () => { over = true; resolve(); };
      request.onsuccess = () => {
        const database = request.result;
        if (over) { database.close(); return; }
        try {
          transaction = database.transaction(storeName, mode);
          const operation = action(transaction.objectStore(storeName));
          transaction.oncomplete = () => { database.close(); resolve(operation.result); };
          transaction.onabort = () => { database.close(); resolve(); };
        } catch {
          database.close();
          resolve();
        }
      };
    } catch { resolve(); }
  });
  return Promise.race([work, delay(markerLimit).then(() => {
    over = true;
    // Throws if it has already finished.
    try { transaction?.abort(); } catch {}
    return timedOut;
  })]);
}
const readMarker = (storageKey) => marker(storageKey, "readonly", (store) => store.get(storageKey));
const saveMarker = (storageKey, stamp) => marker(storageKey, "readwrite", (store) =>
  stamp === null ? store.delete(storageKey) : store.put(stamp, storageKey));

async function catchUp(storageKey) {
  const latest = await readMarker(storageKey), deadline = Date.now() + catchUpLimit;
  if (latest === timedOut) {
    // A newer write may exist, so refuse. Twice in a row means the database is
    // broken rather than busy, and must not block saving for good.
    const broken = databaseHung;
    databaseHung = true;
    if (broken) return;
    throw Error("Browser storage is busy, so this could not be saved safely. Please try again.");
  }
  databaseHung = false;
  while (isBehind(storageKey, latest)) {
    if (Date.now() >= deadline) {
      requireCurrent(storageKey, latest);
      await saveMarker(storageKey, readLocal(stampKey(storageKey)));
      return;
    }
    await delay(10);
  }
}

// Removes the stamps of an inventory whose stored value has been deleted.
export async function forgetInventoryWrites(storageKey) {
  try { globalThis.localStorage.removeItem(stampKey(storageKey)); } catch {}
  await saveMarker(storageKey, null);
}

function indexedDBLock(storageKey, callback, deadline = Date.now() + catchUpLimit) {
  return new Promise((resolve, reject) => {
    const request = globalThis.indexedDB.open(databaseName, 1);
    let settled = false;
    const fail = (error) => { settled = true; reject(error); };
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onerror = () => fail(request.error);
    request.onblocked = () => fail(new Error("Inventory write lock database is blocked."));
    request.onsuccess = () => {
      const database = request.result;
      if (settled) { database.close(); return; }
      let transaction, result, callbackError, failed = false, behind = false;
      try {
        // Readwrite transactions on this store exclude other tabs until commit.
        // Run the localStorage check/write synchronously inside a request event,
        // while the transaction is active. Never await work inside this mutex.
        transaction = database.transaction(storeName, "readwrite");
        transaction.oncomplete = () => {
          database.close();
          if (failed) reject(callbackError);
          else resolve(behind ? delay(10).then(() => indexedDBLock(storageKey, callback, deadline)) : result);
        };
        transaction.onabort = transaction.onerror = () => {
          database.close();
          fail(failed ? callbackError : transaction.error || new Error("Inventory write lock transaction failed."));
        };
        const read = transaction.objectStore(storeName).get(storageKey);
        read.onsuccess = () => {
          behind = isBehind(storageKey, read.result);
          if (behind && Date.now() < deadline) return;
          const expired = behind;
          behind = false;
          const write = invokeAndStamp(storageKey, () => {
            if (expired) requireCurrent(storageKey, read.result);
            return callback();
          });
          if (write.failed) {
            failed = true;
            callbackError = write.error;
            // A value written before the failure still needs its marker saved.
            if (!write.stamp) { transaction.abort(); return; }
          }
          result = write.result;
          const store = transaction.objectStore(storeName);
          if (write.stamp) store.put(write.stamp, storageKey);
          else if (expired) {
            const stamp = readLocal(stampKey(storageKey));
            if (stamp === null) store.delete(storageKey);
            else store.put(stamp, storageKey);
          }
        };
      } catch (error) {
        database.close();
        fail(error);
      }
    };
  });
}

// Every writer of a localStorage inventory key must use this helper. The callback
// must synchronously compare, mutate and write; network I/O belongs outside it.
export async function withInventoryWriteLock(storageKey, callback) {
  if (typeof storageKey !== "string" || !storageKey || typeof callback !== "function")
    throw new TypeError("An inventory storage key and callback are required.");
  if (typeof window !== "undefined" || typeof self !== "undefined") {
    if (globalThis.navigator?.locks?.request)
      return globalThis.navigator.locks.request(`haven-inventory-write:${storageKey}`,
        { mode: "exclusive" }, async () => {
          await catchUp(storageKey);
          const write = invokeAndStamp(storageKey, callback);
          if (write.stamp) await saveMarker(storageKey, write.stamp);
          if (write.failed) throw write.error;
          return write.result;
        });
    if (!globalThis.indexedDB)
      throw new Error("Safe inventory writes require Web Locks or IndexedDB. Storage is unavailable.");
    return indexedDBLock(storageKey, callback);
  }
  if (!globalThis.process?.versions?.node)
    throw new Error("Safe inventory writes require Web Locks or IndexedDB.");
  // Node unit tests have no competing browser contexts.
  const previous = queues.get(storageKey) || Promise.resolve();
  const task = previous.then(() => invoke(callback));
  const tail = task.catch(() => {});
  queues.set(storageKey, tail);
  try { return await task; }
  finally { if (queues.get(storageKey) === tail) queues.delete(storageKey); }
}
