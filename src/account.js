import config from "./firebase-config.json";
import { AccountSync, accountKey, mergeGuestInventory } from "./account-sync.js";
import { forgetInventoryWrites, withInventoryWriteLock } from "./inventory-write-lock.js";
import { openAccountDeletion } from "./account-deletion.js";
import { deletionKey } from "./delete-account-data.js";
import { initialState, validState } from "./store.js";
import {
  copyAssets,
  setAssetScope,
  createBackupBlob,
  deleteAccountAssets,
  reconcileAssets,
} from "./scan-storage.js";
const configured = !!(
  config.apiKey &&
  config.authDomain &&
  config.projectId &&
  config.appId &&
  config.enabled !== false
);
const escape = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
// With no saved sign-in, this device's inventory can be edited before Firebase,
// a large download, has arrived to confirm that nobody is signed in. Firebase
// keeps its user under its own prefix, but moves it away for a moment as it
// starts, so Haven also leaves a note of its own.
const signedInKey = "haven-signed-in";
function hasSavedSignIn() {
  try {
    return Object.keys(localStorage).some((key) => key === signedInKey || key.startsWith("firebase:authUser:"));
  } catch { return true; }
}
function rememberSignIn(signedIn) {
  try {
    if (signedIn) localStorage.setItem(signedInKey, "yes");
    else localStorage.removeItem(signedInKey);
  } catch {}
}
// Reading `localStorage` itself fails where the browser blocks it. The page must
// still open then, and say that nothing can be saved.
function deviceStorage() {
  try { return localStorage; } catch {
    const refuse = () => { throw Error("Browser storage is unavailable."); };
    return { getItem: () => null, setItem: refuse, removeItem: refuse };
  }
}
export function setupAccount(api) {
  let user = null,
    service = null,
    ready = !configured || !hasSavedSignIn(),
    problem = "",
    dialog = null,
    deletionFlow = null,
    authEpoch = 0,
    copyingGuest = false,
    authKnown = false,
    // True until Firebase answers or turns out to be unavailable.
    checkingSignIn = configured,
    // Until the first sign-in check settles, loading an inventory is not a switch.
    starting = configured;
  let guestValue = api.guestSnapshot;
  if (guestValue === undefined) {
    try { guestValue = localStorage.getItem("haven-inventory"); } catch {}
  }
  // A saved session can display its cache as soon as the owner is known.
  // Without a cache, wait for sync to confirm the inventory or report a problem.
  let inventoryLoaded;
  const firstInventory = new Promise((resolve) => { inventoryLoaded = resolve; });
  if (ready) inventoryLoaded();
  const sync = new AccountSync({
    storage: deviceStorage(),
    remote: {},
    replace: (inventory, uid, { provisional = false } = {}) => {
      setAssetScope(uid);
      api.replace(inventory, { keepPage: starting });
      if (!provisional) inventoryLoaded();
    },
    notify: update,
  });
  const guest = (remember = false) => {
    const raw = localStorage.getItem("haven-inventory");
    const parsed = raw ? JSON.parse(raw) : initialState();
    if (!validState(parsed))
      throw Error(
        "Device inventory cannot be read. Restore a backup before copying.",
      );
    if (remember) guestValue = raw;
    return parsed;
  };
  let cleanupTimer;
  function scheduleAssetCleanup(delay = 50) {
    clearTimeout(cleanupTimer);
    cleanupTimer = setTimeout(async () => {
      const uid = user?.uid || null, epoch = authEpoch;
      try {
        const nextExpiry = await reconcileAssets(() => {
          if (!ready || epoch !== authEpoch || uid !== (user?.uid || null)) return null;
          const retained = uid ? sync.retainedAssetIds : new Set((guest().scans || []).map((scan) => scan.assetId));
          if (!retained) return null;
          const recovery = uid && localStorage.getItem(`haven-recovery:${uid}`);
          if (recovery) {
            const inventory = JSON.parse(recovery);
            if (!validState(inventory)) return null;
            for (const scan of inventory.scans || []) retained.add(scan.assetId);
          }
          return retained;
        }, uid);
        if (Number.isFinite(nextExpiry)) scheduleAssetCleanup(Math.max(1000, nextExpiry - Date.now()));
      } catch {
        scheduleAssetCleanup(30_000);
      }
    }, delay);
  }
  // A failed connection stays on show until everything has reached the account.
  let syncFailed = false;
  function update() {
    if (!user || sync.status === "synced") syncFailed = false;
    else if (sync.status === "error") syncFailed = true;
    const unsynced = !!user && syncFailed && ["pending", "saving", "connecting"].includes(sync.status);
    scheduleAssetCleanup();
    if (sync.status === "stale" && ready) authEpoch++;
    if (["deleting", "stale"].includes(sync.status)) ready = false;
    const settled = ["synced", "pending", "conflict", "error", "deleting", "stale"].includes(sync.status);
    if (user && settled) starting = false;
    if (user ? settled : !checkingSignIn && ready) inventoryLoaded();
    document.querySelectorAll("[data-account]").forEach((b) => {
      b.hidden = !!user;
    });
    document.querySelectorAll("[data-account-avatar]").forEach((button) => {
      button.hidden = !user;
      button.closest(".header-right")?.classList.toggle("account-signed-in", !!user);
      let photoUrl = "";
      try {
        const url = new URL(user?.photoURL);
        if (url.protocol === "https:") photoUrl = url.href;
      } catch {}
      if ((button.dataset.photo || "") === photoUrl) return;
      button.dataset.photo = photoUrl;
      button.textContent = "H";
      if (photoUrl) {
        const image = document.createElement("img");
        image.alt = "";
        image.referrerPolicy = "no-referrer";
        image.onerror = () => {
          if (image.parentNode === button) button.textContent = "H";
        };
        image.src = photoUrl;
        button.replaceChildren(image);
      }
    });
    document
      .querySelectorAll("[data-save-status]")
      .forEach(
        (el) =>
          (el.textContent = user
            ? sync.message || "Account connected"
            : "Saved on this device"),
      );
    document.querySelectorAll("[data-account-status]").forEach((el) => {
      el.hidden = !user && !problem;
      el.className = `account-status ${sync.status}${problem || unsynced ? " problem" : ""}`;
      el.textContent =
        problem ||
        (user
          ? `${user.displayName || "Your account"} · ${sync.message || "Connected"}`
          : "");
      if (user && (unsynced || problem || ["conflict", "error", "stale", "deleting"].includes(sync.status))) {
        const review = document.createElement("button");
        review.className = "secondary";
        review.textContent = sync.status === "conflict" ? "Review versions" : "Open account";
        review.onclick = openDialog;
        el.append(review);
      }
    });
    if (dialog?.open) paintDialog();
  }
  // Whether the first sign-in answer is "nobody", with nothing to load or close.
  function isStillGuest(next) {
    try {
      return !next && !authKnown && !api.storageIssue?.() && localStorage.getItem("haven-inventory") === guestValue;
    } catch { return false; }
  }
  async function authChanged(next) {
    checkingSignIn = false;
    rememberSignIn(next);
    if (isStillGuest(next)) {
      authKnown = true;
      starting = false;
      ready = true;
      update();
      return;
    }
    const epoch = ++authEpoch;
    if (authKnown) starting = false;
    authKnown = true;
    ready = false;
    problem = "";
    dialog?.close();
    document.querySelector(".scan-dialog")?.close();
    user = next;
    if (user) {
      const uid = user.uid;
      await sync.select(uid);
      if (epoch !== authEpoch) return;
      setAssetScope(uid);
    } else {
      await sync.select(null);
      if (epoch !== authEpoch) return;
      setAssetScope(null);
      try {
        api.replace(guest(true), { keepPage: starting });
      } catch (error) {
        problem = error.message;
        api.replace(initialState(), { storageIssue: "Saved data could not be loaded. Editing is paused to protect it. Export the raw saved data, reload to retry, or restore a backup." });
      }
      starting = false;
    }
    if (epoch !== authEpoch) return;
    ready = !["deleting", "stale"].includes(sync.status);
    update();
  }
  const initialize = configured
    ? (async () => {
        try {
          const { createFirebaseService } =
            await import("./firebase-service.js");
          service = await createFirebaseService(config);
          sync.remote = service;
          service.watchAuth(authChanged);
        } catch {
          ready = true;
          checkingSignIn = false;
          problem =
            "Account connection is unavailable. You can continue using this device.";
          update();
        }
      })()
    : Promise.resolve();
  function paintDialog() {
    if (!dialog?.open) return;
    if (!user) {
      dialog.innerHTML = `<div class="modal-heading"><div><h2>Welcome to Haven</h2></div><button class="icon-button" data-account-close aria-label="Close account">✕</button></div><p class="modal-description">Sign up or sign in with Google to access your rooms, items, containers, and markers on your other devices.</p><button class="google-signin" data-google ${!configured || !ready || !service ? "disabled" : ""}><span aria-hidden="true">G</span> Continue with Google</button><p class="account-message" role="status">${escape(!configured ? "Account sign-in is not available yet. You can keep using this device and export backups." : problem || (!ready || !service ? "Connecting…" : "Your device inventory stays separate. Scan files stay on this device; rooms, items, and markers sync."))}</p><button class="text-button" data-account-close>Continue on this device</button>`;
      dialog.querySelector("[data-google]").onclick = async () => {
        problem = "";
        const b = dialog.querySelector("[data-google]");
        b.disabled = true;
        try {
          await service.login();
        } catch (error) {
          problem = error.message;
          update();
        }
      };
    } else {
      dialog.innerHTML = `<div class="modal-heading"><div><h2>${escape(user.displayName || "Your account")}</h2></div><button class="icon-button" data-account-close aria-label="Close account">✕</button></div><p class="account-email">${escape(user.email || "")}</p><p class="account-message ${sync.status}" role="status">${escape(problem || sync.message || "Connected")}</p>${sync.status === "conflict" ? '<div class="conflict-options"><p>Both versions are safe. Choosing one replaces the other account version. A recovery copy of this device’s inventory will be kept here.</p><button class="secondary" data-use-cloud>Use account version</button><button class="secondary" data-use-local>Use this device’s version</button></div>' : '<button class="secondary" data-retry>Sync now</button>'}<div class="account-actions"><button class="secondary" data-copy-guest>Copy device inventory to account</button><button class="text-button" data-recovery>Export recovery copy</button><button class="text-button" data-signout>Sign out</button></div><p class="scan-muted">Rooms, items, and markers sync privately with your Google account. Large scan files stay on this device. Signing out returns to your guest inventory.</p>`;
      dialog
        .querySelector("[data-retry]")
        ?.addEventListener("click", () => sync.retry());
      for (const [selector, choice] of [
        ["data-use-cloud", "cloud"],
        ["data-use-local", "local"],
      ])
        dialog
          .querySelector(`[${selector}]`)
          ?.addEventListener("click", async () => {
            if (
              !confirm(
                "Use this version for your account? A local recovery copy will be kept.",
              )
            )
              return;
            try {
              await sync.resolve(choice);
            } catch (error) {
              problem = error.message;
              update();
            }
          });
      dialog.querySelector("[data-signout]").onclick = async () => {
        if (
          sync.record?.dirty &&
          !confirm(
            "Some changes have not synced. They will stay on this device for this account. Sign out anyway?",
          )
        )
          return;
        try {
          await service.logout();
        } catch {
          problem = "Could not sign out. Please try again.";
          update();
        }
      };
      dialog.querySelector("[data-copy-guest]").onclick = async () => {
        if (copyingGuest) return;
        if (sync.status === "connecting" || sync.status === "conflict") {
          problem =
            "Finish loading or resolve the account conflict before copying.";
          update();
          return;
        }
        if (
          !confirm(
            "Copy this device’s guest rooms, items, and scans into your account? Existing account data stays. Repeating this creates another copy.",
          )
        )
          return;
        const uid = user.uid, epoch = authEpoch, base = sync.record.inventory;
        let staged, committed = false;
        copyingGuest = true;
        dialog.querySelector("[data-copy-guest]").disabled = true;
        try {
          const source = guest(),
            merged = mergeGuestInventory(base, source);
          staged = await copyAssets(merged.assets, null, uid);
          if (user?.uid !== uid || authEpoch !== epoch)
            throw Error("The account changed. Please try again.");
          if (sync.record.inventory !== base)
            throw Error("Your inventory changed during the copy. Please try again.");
          await sync.saveLocal(merged.inventory, {
            isCurrent: () => user?.uid === uid && authEpoch === epoch && sync.record.inventory === base,
            onCommitted: () => {
              committed = true;
              if (user?.uid === uid && authEpoch === epoch)
                api.replace(merged.inventory, { houseId: merged.houseId });
            },
          });
          if (user?.uid !== uid || authEpoch !== epoch) {
            if (staged.commit) await staged.commit().catch(() => {});
            return;
          }
          // Publish the saved view before asynchronous lease cleanup. Session
          // changes or newer edits during cleanup must keep their own view.
          if (staged.commit) await staged.commit().catch(() => {});
          if (user?.uid !== uid || authEpoch !== epoch) return;
          problem = "";
          update();
        } catch (error) {
          let message = error.message;
          if (staged && committed && staged.commit) await staged.commit().catch(() => {});
          if (staged && !committed) {
            try { await staged.rollback(); }
            catch { message += " Copied files could not be cleaned up; browser storage is unavailable."; }
          }
          if (user?.uid === uid) problem = message;
        } finally {
          copyingGuest = false;
          update();
        }
      };
      dialog.querySelector("[data-copy-guest]").disabled = copyingGuest;
      dialog.querySelector("[data-recovery]").onclick = async () => {
        try {
          const raw = localStorage.getItem(`haven-recovery:${user.uid}`);
          if (!raw) throw Error("There is no recovery copy on this device.");
          const backup = await createBackupBlob(JSON.parse(raw), user.uid);
          const url = URL.createObjectURL(backup);
          const a = document.createElement("a");
          a.href = url;
          a.download = "haven-recovery.json";
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch (error) {
          problem = error.message;
          update();
        }
      };
      const deleteButton = document.createElement("button");
      deleteButton.className = "text-button deletion-danger";
      deleteButton.textContent = "Delete account";
      deleteButton.onclick = beginDeletion;
      dialog.querySelector(".account-actions").append(deleteButton);
      if (sync.status === "deleting") {
        dialog.querySelectorAll("[data-retry], [data-copy-guest], [data-use-cloud], [data-use-local]").forEach((button) => { button.disabled = true; });
      }
    }
    dialog
      .querySelectorAll("[data-account-close]")
      .forEach((b) => (b.onclick = () => dialog.close()));
  }
  function beginDeletion() {
    if (!user || deletionFlow) return;
    const uid = user.uid;
    dialog?.close();
    deletionFlow = openAccountDeletion({
      email: user.email || "Your Haven account",
      cancelled: () => {
        deletionFlow = null;
        if (user?.uid === uid) openDialog();
      },
      completed: () => {
        deletionFlow = null;
        problem = "Your Haven account and its data have been deleted. You are using your separate guest inventory.";
        update();
      },
      remove: async () => {
        try {
          if (user?.uid !== uid) throw Error("The signed-in account changed. Cancel and start again.");
          // Open Google directly from the final click, before awaiting any other work.
          await service.reauthenticate(uid);
          if (user?.uid !== uid) throw Error("The signed-in account changed. Cancel and start again.");
          localStorage.setItem(deletionKey(uid), "pending");
          ready = false;
          await sync.pauseForDeletion();
          await deleteAccountAssets(uid);
          await service.deleteAccount(uid);
          localStorage.removeItem(accountKey(uid));
          localStorage.removeItem(`haven-recovery:${uid}`);
          localStorage.removeItem(deletionKey(uid));
          await forgetInventoryWrites(accountKey(uid));
        } catch (error) {
          if (localStorage.getItem(deletionKey(uid))) {
            problem = "Deletion did not finish. Some data may already be removed. Sync stays paused; retry Delete account to finish.";
            update();
            throw Error(`${problem} ${error.message}`);
          }
          throw error;
        }
      },
    });
  }
  function openDialog() {
    if (dialog?.open) return;
    dialog = document.createElement("dialog");
    dialog.className = "account-dialog";
    dialog.setAttribute("aria-label", "Haven account");
    document.body.append(dialog);
    const closingDialog = dialog;
    dialog.addEventListener(
      "close",
      () => {
        closingDialog.remove();
        if (dialog === closingDialog) dialog = null;
      },
      { once: true },
    );
    dialog.showModal();
    paintDialog();
  }
  window.addEventListener("online", () => {
    if (user) sync.retry();
  });
  window.addEventListener("beforeunload", (e) => {
    if (user && sync.record?.dirty) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
  return {
    bind() {
      document
        .querySelectorAll("[data-account], [data-account-avatar]")
        .forEach((b) => (b.onclick = openDialog));
      update();
    },
    open: openDialog,
    get authEpoch() {
      return authEpoch;
    },
    get uid() {
      return user?.uid || null;
    },
    get ready() {
      return ready;
    },
    get sync() {
      return sync;
    },
    initialize,
    firstInventory,
    cleanupAssets: scheduleAssetCleanup,
    async save(inventory, { replaceUnreadable = false, isCurrent = () => true, onCommitted = () => {} } = {}) {
      const uid = user?.uid || null, epoch = authEpoch;
      const requireCurrent = () => {
        if (authEpoch !== epoch || (user?.uid || null) !== uid || !isCurrent())
          throw new DOMException("The account, inventory, or view changed before this save finished.", "AbortError");
        if (sync.status === "deleting")
          throw Error("Account deletion is unfinished. Open Account → Delete account to finish.");
        // Someone may have signed in from another tab since this page opened.
        if (!ready || (checkingSignIn && hasSavedSignIn())) throw Error("Your account is still loading. Please try again in a moment.");
        if (!user && api.storageIssue?.() && !replaceUnreadable)
          throw Error("Editing is paused to protect unreadable saved data. Export raw recovery data, reload, or explicitly restore a backup first.");
      };
      requireCurrent();
      if (user) await sync.saveLocal(inventory, { isCurrent: () => { requireCurrent(); return true; }, onCommitted });
      else {
        const value = JSON.stringify(inventory);
        await withInventoryWriteLock("haven-inventory", () => {
          requireCurrent();
          if (localStorage.getItem("haven-inventory") !== guestValue)
            throw Error("This device inventory changed in another tab. Reload this tab before editing further.");
          localStorage.setItem("haven-inventory", value);
          guestValue = value;
          // A restored backup takes the place of data that could not be read.
          if (replaceUnreadable) problem = "";
          onCommitted();
        });
      }
      if (authEpoch === epoch && (user?.uid || null) === uid) scheduleAssetCleanup();
    },
    externalChange(key, change) {
      if (user && key === null) {
        authEpoch++;
        problem = "This account changed in another tab. Reload this tab before editing further.";
        ready = false;
        sync.pauseForExternalChange();
        return;
      }
      if (user && key === accountKey(user.uid) && sync.reconcileCache(change)) return;
      if (user && (key === deletionKey(user.uid) || key === `haven-account:${user.uid}`)) authEpoch++;
      if (user) {
        if (key === deletionKey(user.uid) && localStorage.getItem(key)) {
          ready = false;
          sync.pauseForDeletion();
          return;
        }
        if (key === `haven-account:${user.uid}`) {
          problem =
            "This account changed in another tab. Reload this tab before editing further.";
          ready = false;
          sync.pauseForExternalChange();
        }
        return;
      }
      if (key === "haven-inventory" || key === null) {
        api.replace(guest(true));
        scheduleAssetCleanup();
      }
    },
  };
}
