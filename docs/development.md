# Haven: developer notes

Technical details that used to live in the README. For contributor commands and project
gotchas, see [AGENTS.md](../AGENTS.md). Firebase setup is in
[firebase/SETUP.md](../firebase/SETUP.md). Older audit and review reports are in
[docs/audits/](audits/).

## Storage

Guest inventory and scan-marker metadata are stored in this browser's localStorage
(`haven-inventory`); binary scan files are stored in IndexedDB on the site's origin. Each
signed-in account has its own local cache, recovery copy and scan files. Storage failures are
reported, and changes are not silently accepted.

If guest inventory cannot be loaded, ordinary edits are blocked rather than replacing the
saved value with sample data. Export saves the original raw metadata as a
`haven-raw-recovery-*.json` file; it is not a full scan backup and may need repair before
restoring. Reload retries loading, and an explicit, confirmed restore can replace the
unreadable value.

## Houses

- Each house has its own rooms, nested containers, items, search results and scan markers.
  Older inventories without houses are migrated into **My home**.
- The last selected house is remembered on this device, separately for guest mode and each
  account. Switching houses does not change inventory or trigger a cloud save.
- House names must be unique (ignoring case) and 1–80 characters. There is no fixed
  house-count limit; browser storage and account sync size limits still apply.
- Browser history remembers house context, and existing room links select the house that
  owns the room.
- Deleting a house requires at least one other house. Rooms can be moved together to another
  house, or rooms, containers and items can get separate destinations. **Delete everything**
  requires a second confirmation and removes the house's rooms, items, scans and pins.
- Copying device inventory into an account adds separate houses without mixing their contents
  into existing houses.

## Moving and importing

- **Import existing item / container** moves the original entry into the current space.
  Entries already directly in the destination are hidden, as are rooms and containers that
  would create a nesting loop.
- Container destinations exclude the container itself and everything inside it.
- Mouse drag targets: board columns and the containers nested in them, room tiles, the room
  pills, breadcrumb ancestors, and rows in the **Spaces** tree. Dragging an item or container
  over **Spaces** in the dock opens the tree. Escape or dropping elsewhere cancels. The gear settings provide
  the same moves for keyboard and touch users.
- Moving a container moves all its items, nested containers and their scans. Pins in scans
  outside the moved container are cleared, because they describe its old position; pins in
  its own scans are preserved. Moving an item clears that item's scan pins.
- Item colors are saved with the inventory and included in backups and account sync; older
  inventories without item colors remain supported.

## 3D scans

The 3D viewer uses Three.js, loaded only when a scan is opened. Room scanning needs no external
scanning service. Fonts are bundled with the app, never loaded from another site.

**Import limits** (validated in `src/scan-limits.js` and `src/scan-model.js` before buffers
reach Three.js):

- Self-contained GLB (embedded textures, no Draco/KTX2 compression) or OBJ geometry. OBJ
  material sidecar files are not imported.
- Static meshes only: morph targets are rejected before loading to avoid unbounded render
  allocations.
- Maximum file size 30 MB; maximum geometry two million vertex entries, including repeated
  indices and instances.
- GLB preflight also limits declared decoded buffers and accessor data to 128 MB combined,
  scene nodes to 10,000, and child nesting to 128 levels.
- One scan is stored per location.

**Camera capture** requests an immersive WebXR AR session with `depth-sensing` (CPU) and
`dom-overlay`. It requires HTTPS, camera permission, and a browser and device that expose
those features. Capture collects an untextured point cloud with 3 cm sampling and a
200,000-point cap. It is experimental depth capture, not photogrammetry or textured mesh
reconstruction; tracking drift and device depth quality affect accuracy.

**Markers:** removing a marker never deletes its inventory target. Replacing a scan clears
that scan's old markers after the new file saves successfully.

## Backups

- Full JSON backups include all houses, scan files and markers. Old inventory-only and
  single-home backups still restore.
- Restore validates scan contents with the same parser the viewer uses, then stages files
  under new IDs before replacing inventory. A failed restore removes staged files and preserves
  the active inventory.
- Export assembles the backup in Blob parts to reduce temporary copies. Export and restore
  share a 250 MB limit; restore still parses the complete JSON file in memory.

## Accounts and sync

- Google sign-in syncs inventory (including item and location photos) and scan markers
  through Firestore. Scan files stay on the originating device.
- Guest data is copied only through the explicit **Copy device inventory to account** action.
  If a copy fails before its inventory is saved, its staged scan files are removed.
- Account status reports pending, saving, saved, failed and conflicting changes.
- **Account deletion** requires a fresh Google verification and removes the Haven
  authentication account, all Firestore inventory chunks (including older snapshots), the
  profile, and that account's local cache, recovery copy and scan files on this browser. The
  Google account, separate guest inventory, other accounts, downloaded backups and local copies
  on other devices are not deleted.

## Audits

Run `npm run audit:house-deletion` for repeatable house-deletion performance and memory checks.
Add `-- --depth=160` for the deep nesting stress fixture, or `-- --retention` for a focused
dialog-retention probe. Reports are written to `test-results/audit/house-deletion.md` and
`house-deletion-retention.md`, alongside raw JSON samples. These checks use isolated synthetic
inventory and mocked or disabled account services.

Other audits: `npm run audit:baseline`, `audit:bugs`, `audit:performance`, `audit:ram`,
`audit:leaks`.
