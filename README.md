<div align="center">

# Haven

**Know where everything is.**

A home inventory for every room, shelf, drawer and box, and exactly what's inside.

Free · No account needed · Phone and computer

### [Open Haven →](https://undeadcommander.github.io/Haven/)

[Get started](#get-started) · [Privacy](#privacy) · [Help](#help)

<img width="880" src="docs/screenshots/search.png" alt="Haven on a computer: searching for passport highlights the Office and lists Passport and Birth certificates, both in Desk / Top drawer">

</div>

## Get started

1. Open **[Haven](https://undeadcommander.github.io/Haven/)**. Your home starts with a living
   room, garage and bathroom. Rename them or add your own.
2. Open a room and add containers: a closet, a shelf, a drawer, a box. Containers can go
   inside other containers, as deep as you like.
3. Add items and put them where they live. Add a note if it helps, like "in the blue folder".

That's it. Next time you can't find something, search for it.

## Find anything in seconds

Search by name, notes or location. The rooms that match light up and list what they found. Pick a result and Haven opens the exact drawer or box with
the item highlighted, along with the full path to it: *Office / Desk / Top drawer*.

<p align="center">
  <img width="240" src="docs/screenshots/phone-search.png" alt="Searching for passport on a phone, with two results and the path to each">
  &nbsp;
  <img width="240" src="docs/screenshots/phone-found.png" alt="The top drawer on a phone, with the passport highlighted above the birth certificates and a spare car key">
  &nbsp;
  <img width="240" src="docs/screenshots/phone-room.png" alt="The garage on a phone, with its containers and the items inside each one">
</p>

## Make it yours

- **Pictures:** pick a drawing for each room, container or item, or upload your own photo.
- **Colors** for rooms, containers and items, so the red toolbox looks red.
- **Four themes:** Daylight and Harbor are light, Evergreen and Graphite are dark. Choose one
  from the palette button at the top of the page.
- **Arrange your rooms:** drag a room to any spot, or drag its corner to make it bigger or
  smaller. On a phone, drag the dotted handle. **Reset layout** lets Haven arrange them again.

## Things move. Haven keeps up.

- **On a computer,** drag an item or container onto another container or a room. Drag over
  **Spaces** to reach anywhere in your home.
- **On a phone,** use the gear button on any card, or **Move** in the **⋯** menu inside a container.
- **Moving a container moves everything in it.** The toolbox goes to the shed with all its
  tools still inside.
- **Import existing item** (under **Add item**) pulls something you already logged into the
  room you're looking at.

## More than one home

Keep a separate inventory for a cabin, an office, a storage unit or a parent's place. Use the
house picker at the top to switch, search your houses, or **Add house**. Each house has its own
rooms and search results.

<p align="center">
  <img width="300" src="docs/screenshots/phone-houses.png" alt="The house picker on a phone, listing My home and Lake cabin, with Add house, Rename house and Delete house buttons">
</p>

## See it in 3D (experimental)

Open a room or container and choose **3D**. Then right-click (or tap **Place marker**
on a touch screen) to pin items and containers right where they sit.

- **Import scan:** GLB or OBJ files up to 30 MB, made with another 3D scanning app. One scan
  per room or container.
- **Scan with camera:** captures depth on a phone and browser that support AR depth sensing
  (WebXR). Many phones and browsers don't support it yet. If yours doesn't, import a scan
  instead.

Moving an item somewhere else clears its pin on the old scan, since it isn't there anymore.

## Privacy

- **Without an account,** your inventory stays in this browser on this device.
- **Sign in with Google** to use Haven on more than one device. Your inventory, including your
  photos, is stored in Haven's cloud database (Google Firebase) so it can sync. It isn't
  end-to-end encrypted.
- **3D scan files never leave the device** where you added them, even when you're signed in.
  Use a backup to move them.
- **Backups:** **Export a backup** saves everything, including houses and scans, to a file
  you keep. **Restore a backup** brings it back. It replaces what's there, so Haven asks first.
- **Delete your account** at any time from the account menu. It removes your Haven account
  and its synced inventory. Your Google account, backup files you saved, and copies on other
  devices aren't deleted.
- No ads and no analytics.

## Help

### Do I need an account?

No. Without one, everything stays in the browser you're using. Sign in only if you want your
inventory on more than one device. If you've already been using Haven without an account,
choose **Copy device inventory to account** after signing in.

### What happens if I clear my browser data?

Without an account, clearing your browser's data for this site deletes your inventory.
**Export a backup** now and then so you can restore it.

### How do I move to a new phone or computer?

If you're signed in, sign in on the new device and your inventory is there, photos included.
3D scans don't sync, so for those, **Export a backup** on the old device and **Restore a backup** on the new
one. Without an account, a backup moves everything.

### Why can't I scan with my camera?

Camera scanning needs a phone and browser with AR depth sensing, which many don't have yet.
You can still make a scan with another app and import it as a GLB or OBJ file.

### Haven says "Saved data could not be loaded"

Don't clear your browser data. Haven pauses editing so nothing gets overwritten. Reload the
page first. If that doesn't help, **Export a backup** still saves a raw copy of
your inventory (without 3D scans). Keep that file and [open an issue](https://github.com/Undeadcommander/Haven/issues).

### Something else?

[Open an issue](https://github.com/Undeadcommander/Haven/issues) and tell us what happened.
