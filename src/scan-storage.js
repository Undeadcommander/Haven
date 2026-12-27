import { newId } from "./new-id.js";
import { validAssetId } from "./scan-data.js";
import { validState } from "./store.js";

let database;
function open() {
  if (!database)
    database = new Promise((resolve, reject) => {
      const req = indexedDB.open("haven-room-scans", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("assets");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () =>
        reject(
          Error(
            "Scan storage is unavailable. Allow browser storage and try again.",
          ),
        );
    }).catch((error) => {
      database = null;
      throw error;
    });
  return database;
}
async function transaction(mode, operation) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("assets", mode);
    let request;
    tx.oncomplete = () => resolve(request?.result);
    tx.onerror = tx.onabort = () =>
      reject(
        Error(
          "Could not save the scan. Browser storage may be full or unavailable.",
        ),
      );
    try {
      request = operation(tx.objectStore("assets"));
    } catch (error) {
      tx.abort();
      reject(error);
    }
  });
}
let activeScope = null;
export const setAssetScope = (scope) => {
  activeScope = scope;
};
export const getAssetScope = () => activeScope;
const key = (id, scope) => {
  if (!validAssetId(id)) throw Error("A scan file ID is invalid. Choose a backup with valid scan file IDs.");
  return scope ? `${scope}:${id}` : id;
};
// Array keys cannot collide with the string keys used for scan files.
const ownerKey = (id, scope) => ["backup-owner", key(id, scope)];
const STAGING_LIFETIME = 60 * 60 * 1000;
const stagingOwner = (owner = newId()) => ({ owner, expiresAt: Date.now() + STAGING_LIFETIME });
export async function getAsset(id, scope = activeScope) {
  let blob = await transaction("readonly", (s) => s.get(key(id, scope)));
  return blob;
}
export const putAsset = (id, blob, scope = activeScope, { staged = false } = {}) =>
  transaction("readwrite", (s) => {
    if (staged) s.put(stagingOwner(), ownerKey(id, scope));
    else s.delete(ownerKey(id, scope));
    return s.put(blob, key(id, scope));
  });
export const commitAssets = (ids, scope = activeScope) => ids.length
  ? transaction("readwrite", (store) => {
      for (const id of ids) store.delete(ownerKey(id, scope));
    }) : Promise.resolve();

// Re-evaluate retention in each cursor callback: metadata can change while a
// transaction is queued. Staging leases also protect imports in other tabs.
export async function reconcileAssets(retainedIds, scope = activeScope) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("assets", "readwrite"), store = tx.objectStore("assets");
    let nextExpiry = Infinity;
    tx.oncomplete = () => resolve(nextExpiry);
    tx.onerror = tx.onabort = () => reject(Error("Scan cleanup will be retried when storage is available."));
    const request = store.openKeyCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      let retained;
      try { retained = retainedIds(); }
      catch { tx.abort(); return; }
      if (!retained) return;
      const assetKey = cursor.key;
      const prefix = scope ? `${scope}:` : "";
      const belongs = typeof assetKey === "string" &&
        (scope ? assetKey.startsWith(prefix) : !assetKey.includes(":"));
      if (!belongs || retained.has(assetKey.slice(prefix.length))) {
        cursor.continue();
        return;
      }
      const owner = store.get(["backup-owner", assetKey]);
      owner.onsuccess = () => {
        // Storage events are asynchronous. A different tab may already have
        // committed a portable ID before this tab learns about its inventory.
        const persisted = persistedAssetIds(scope);
        if (!persisted) return;
        if (persisted.has(assetKey.slice(prefix.length))) {
          cursor.continue();
          return;
        }
        const expiry = owner.result?.expiresAt || 0;
        if (expiry > Date.now()) nextExpiry = Math.min(nextExpiry, expiry);
        else {
          store.delete(assetKey);
          store.delete(["backup-owner", assetKey]);
        }
        cursor.continue();
      };
    };
  });
}
export const deleteAsset = (id, scope = activeScope) =>
  transaction("readwrite", (s) => {
    s.delete(ownerKey(id, scope));
    return s.delete(key(id, scope));
  });
export const deleteAssets = (ids, scope = activeScope) => ids.length
  ? transaction("readwrite", (store) => {
      for (const id of ids) {
        store.delete(ownerKey(id, scope));
        store.delete(key(id, scope));
      }
    })
  : Promise.resolve();

// The caller commits inventory metadata only after every copy has succeeded.
export async function copyAssets(assets, fromScope, toScope) {
  const created = [];
  const rollback = () => deleteAssets(created, toScope);
  try {
    for (const [oldId, newId] of assets) {
      const blob = await getAsset(oldId, fromScope);
      if (!blob) throw Error("A device scan is missing. Restore its backup before copying.");
      await putAsset(newId, blob, toScope, { staged: true });
      created.push(newId);
    }
    return { rollback, commit: () => commitAssets(created, toScope) };
  } catch (error) {
    try { await rollback(); }
    catch { throw Error(`${error.message} Copied files could not be cleaned up; browser storage is unavailable.`); }
    throw error;
  }
}
export const deleteAccountAssets = (uid) => {
  if (!uid) throw Error("An account is required to remove account scans.");
  return transaction("readwrite", (store) => {
    const cursor = store.openKeyCursor();
    cursor.onsuccess = () => {
      const entry = cursor.result;
      if (!entry) return;
      if ((typeof entry.key === "string" && entry.key.startsWith(`${uid}:`)) ||
          (Array.isArray(entry.key) && entry.key[0] === "backup-owner" &&
            entry.key[1].startsWith(`${uid}:`)))
        store.delete(entry.key);
      entry.continue();
    };
  });
};
const toDataURL = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
export const MAX_BACKUP_BYTES = 250_000_000;
function decodeAsset(data) {
  if (!data || !/^data:[\w/+.-]*;base64,[A-Za-z0-9+/]*={0,2}$/.test(data))
    throw Error("A scan file is missing or invalid in this backup.");
  const start = data.indexOf(",") + 1;
  const length = data.length - start;
  const padding = data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0;
  if (length % 4 === 1 || (padding && length % 4 !== 0))
    throw Error("A scan file is missing or invalid in this backup.");
  const size = Math.floor(length * 3 / 4) - padding;
  if (size > 30_000_000)
    throw Error("A scan in this backup exceeds the 30 MB limit.");
  const bytes = new Uint8Array(size);
  // Decode complete base64 groups into one destination buffer. Avoid a
  // full-size binary string and Uint8Array.from's intermediate number array.
  const chunkSize = 32_768;
  let offset = 0;
  for (let i = start; i < data.length; i += chunkSize) {
    const chunk = atob(data.slice(i, i + chunkSize));
    for (let j = 0; j < chunk.length; j++) bytes[offset++] = chunk.charCodeAt(j);
  }
  return new Blob([bytes]);
}
export async function createBackupBlob(inventory, scope = activeScope) {
  // Blob parts allow each asset's base64/JSON strings to be collected before
  // encoding the next file. Never stringify the full backup a second time.
  const parts = [new Blob([
    '{"format":"haven-backup","version":2,"inventory":',
    JSON.stringify(inventory), ',"assets":[',
  ])];
  let size = parts[0].size + 2;
  const seen = new Set();
  const checkSize = (bytes) => {
    if (bytes > MAX_BACKUP_BYTES)
      throw Error("This backup exceeds the 250 MB restore limit. Remove some scans after keeping separate copies of their original files.");
  };
  checkSize(size);
  for (const scan of inventory.scans || []) {
    if (seen.has(scan.assetId)) continue;
    const blob = await getAsset(scan.assetId, scope);
    if (!blob)
      throw Error(
        `The scan “${scan.name}” is missing. Re-import it or remove it before exporting a full backup.`,
      );
    // Base64 alone already establishes this lower bound before allocating it.
    checkSize(size + 4 * Math.ceil(blob.size / 3));
    const part = new Blob([
      seen.size ? "," : "",
      JSON.stringify({ id: scan.assetId, data: await toDataURL(blob) }),
    ]);
    size += part.size;
    checkSize(size);
    parts.push(part);
    seen.add(scan.assetId);
  }
  parts.push("]}");
  return new Blob(parts, { type: "application/json" });
}
// Compare in bounded chunks, keeping the readwrite transaction alive so the
// comparison and insert are atomic with respect to other tabs and restores.
async function sameBytes(a, b) {
  if (!(a instanceof Blob) || a.size !== b.size) return false;
  const chunk = 1_048_576;
  for (let offset = 0; offset < a.size; offset += chunk) {
    const [left, right] = await Promise.all([
      a.slice(offset, offset + chunk).arrayBuffer(),
      b.slice(offset, offset + chunk).arrayBuffer(),
    ]);
    const x = new Uint8Array(left), y = new Uint8Array(right);
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  }
  return true;
}
async function stageAsset(id, blob, scope, owner) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("assets", "readwrite"), store = tx.objectStore("assets");
    let created = false, failure;
    tx.oncomplete = () => resolve(created);
    tx.onabort = tx.onerror = () => reject(failure || Error("Could not save the scan. Browser storage may be full or unavailable."));
    const request = store.get(key(id, scope));
    request.onsuccess = () => {
      const existing = request.result;
      if (existing === undefined) {
        store.add(blob, key(id, scope));
        store.put(stagingOwner(owner), ownerKey(id, scope));
        created = true;
        return;
      }
      let comparison;
      const keepAlive = () => {
        if (comparison) {
          if (comparison.error || !comparison.matches) {
            failure = comparison.error || Error("A scan file ID already exists with different content. Restore cannot overwrite it.");
            tx.abort();
          } else {
            // A later restore depends on this file; disarm earlier rollback,
            // but keep a lease until either restore commits or it expires.
            store.put(stagingOwner(null), ownerKey(id, scope));
          }
          return;
        }
        const next = store.get(ownerKey(id, scope));
        next.onsuccess = keepAlive;
      };
      keepAlive();
      sameBytes(existing, blob).then((matches) => {
        comparison = { matches };
      }).catch((error) => { comparison = { error }; });
    };
  });
}
const retainedSnapshots = new Map();
function persistedAssetIds(scope) {
  try {
    const raw = localStorage.getItem(scope ? `haven-account:${scope}` : "haven-inventory");
    const recovery = scope ? localStorage.getItem(`haven-recovery:${scope}`) : null;
    const cached = retainedSnapshots.get(scope);
    if (cached && cached.raw === raw && cached.recovery === recovery) return cached.retained;
    const record = raw ? JSON.parse(raw) : null;
    const inventory = scope ? record?.inventory : record;
    if (raw && !validState(inventory)) return null;
    const retained = new Set((inventory?.scans || []).map((scan) => scan.assetId));
    if (scope) {
      // Pending edits and recovery copies can still restore the account version.
      if (record?.dirty) {
        if (!Array.isArray(record.baseAssets)) return null;
        for (const id of record.baseAssets) retained.add(id);
      }
      if (recovery) {
        const saved = JSON.parse(recovery);
        if (!validState(saved)) return null;
        for (const scan of saved.scans || []) retained.add(scan.assetId);
      }
    }
    retainedSnapshots.set(scope, { raw, recovery, retained });
    return retained;
  } catch {
    // Keep the staging lease if committed references cannot be checked safely.
    return null;
  }
}
async function rollbackStaged(created, scope, owner) {
  if (!created.length) return;
  await transaction("readwrite", (store) => {
    for (const id of created) {
      const request = store.get(ownerKey(id, scope));
      request.onsuccess = () => {
        if (request.result?.owner === owner) {
          // Another tab or a cloud update may have adopted this portable ID.
          // Read persisted metadata when the queued deletion actually runs.
          const retained = persistedAssetIds(scope);
          if (!retained) return;
          if (retained.has(id)) {
            store.delete(ownerKey(id, scope));
            return;
          }
          store.delete(key(id, scope));
          store.delete(ownerKey(id, scope));
        }
      };
    }
  });
}
export async function stageBackup(backup, scope = activeScope) {
  const inventory = structuredClone(backup.inventory),
    created = [];
  for (const scan of inventory.scans || []) key(scan.assetId, scope);
  const assets = new Map();
  for (const asset of backup.assets) {
    if (!asset || typeof asset.id !== "string" || typeof asset.data !== "string")
      throw Error("A scan file is missing or invalid in this backup.");
    key(asset.id, scope);
    if (assets.has(asset.id) && assets.get(asset.id) !== asset.data)
      throw Error("This backup contains conflicting copies of a scan file.");
    assets.set(asset.id, asset.data);
  }
  const owner = newId();
  const rollback = () => rollbackStaged(created, scope, owner);
  try {
    const formatsByAsset = new Map();
    for (const scan of inventory.scans || []) {
      if (!formatsByAsset.has(scan.assetId)) formatsByAsset.set(scan.assetId, new Set());
      formatsByAsset.get(scan.assetId).add(scan.format);
    }
    const validate = formatsByAsset.size
      ? (await import("./scan-model.js")).validateScanAsset : null;
    for (const [assetId, formats] of formatsByAsset) {
      const blob = decodeAsset(assets.get(assetId));
      // Use the same parser and geometry checks as normal scan import, before
      // any inventory can be replaced. Shared files still need validation for
      // each distinct format, but not for every reference to that format. Only
      // keep one decoded file in flight instead of caching every decoded blob.
      for (const format of formats) await validate(blob, format);
      if (await stageAsset(assetId, blob, scope, owner)) created.push(assetId);
    }
    return {
      inventory,
      rollback,
      commit: () => commitAssets(created, scope),
    };
  } catch (error) {
    await rollback();
    throw error;
  }
}
