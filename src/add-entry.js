import { icon, esc } from "./ui.js";

const phone = matchMedia("(max-width:760px)");

function element(tag, className, html = "") {
  const node = document.createElement(tag);
  node.className = className;
  node.innerHTML = html;
  return node;
}

function button(className, html) {
  const control = element("button", className, html);
  control.type = "button";
  return control;
}

// The select remains the single source of truth and is also the tablet control.
function locations(index, select, openPane) {
  const places = element(
    "section",
    "entry-places",
    `<h3>Location <small>${index.order.length} places</small></h3>
    <div class="place-filter">${icon("search")}<input type="search" autocomplete="off" placeholder="Search rooms and containers" aria-label="Find a location"></div>
    <div class="place-list"></div><p class="empty-places" role="status" hidden>No locations found.</p>`,
  );
  const choice = button(
    "place-choice",
    `${icon("pin")}<span class="destination"><small></small><bdi></bdi></span>${icon("chevron")}`,
  );
  const filter = places.querySelector("input"),
    results = places.querySelector(".place-list");
  const rows = new Map(),
    depths = new Map();
  let selected;
  for (const place of index.order) {
    const parent = place.parentId,
      depth = parent === null ? 0 : Math.min(3, depths.get(parent) + 1);
    depths.set(place.id, depth);
    const path = index.path(place.id);
    const row = button(
      "place-row",
      `${icon(depth ? "folder" : "home")}<span>${esc(place.name)}${depth ? `<small>${esc(index.path(parent))}</small>` : ""}</span>${icon("check")}`,
    );
    row.style.setProperty("--level", depth);
    row.title = path;
    row.setAttribute("aria-label", path);
    row.setAttribute("aria-pressed", "false");
    row.dataset.place = place.id;
    results.append(row);
    rows.set(place.id, row);
  }
  const showSelection = () => {
    if (selected?.offsetHeight)
      results.scrollTop = selected.offsetTop - (results.clientHeight - selected.offsetHeight) / 2;
  };
  const update = () => {
    const place = index.byId.get(select.value);
    if (!place) return;
    selected?.setAttribute("aria-pressed", "false");
    selected = rows.get(select.value);
    selected.setAttribute("aria-pressed", "true");
    choice.querySelector("bdi").textContent = place.name;
    choice.querySelector("small").textContent = place.parentId === null ? "Location" : index.path(place.parentId);
  };
  filter.oninput = () => {
    const term = filter.value.trim().toLowerCase();
    let found = false;
    for (const row of rows.values()) {
      row.hidden = !row.title.toLowerCase().includes(term);
      if (!row.hidden) found = true;
    }
    results.classList.toggle("filtered", Boolean(term));
    places.querySelector(".empty-places").hidden = found;
    results.scrollTop = 0;
  };
  filter.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      results.querySelector("button:not([hidden])")?.click();
    }
  };
  results.onclick = (event) => {
    const row = event.target.closest("button");
    if (!row || select.disabled) return;
    select.value = row.dataset.place;
    select.dispatchEvent(new Event("change", { bubbles: true }));
    if (phone.matches) openPane("");
  };
  choice.onclick = () => {
    filter.value = "";
    filter.oninput();
    openPane("place");
    showSelection();
  };
  select.addEventListener("change", update);
  update();
  return { places, choice, showSelection };
}

// Reuse the bound controls so validation, photo cropping and saving work the
// same way in both layouts. A resize never replaces a field or its draft.
export function layoutEntry(dialog, kind, index, houseName, parent, repeat = false) {
  const form = dialog.querySelector("form"),
    q = (selector) => form.querySelector(selector);
  const head = q(".modal-heading"),
    title = q("h2"),
    heading = title.textContent;
  const foot = q(".modal-actions"),
    submit = q("[type=submit]"),
    move = q(".import-existing");
  const name = q("[name=inventoryLabel]"),
    select = q("select"),
    notes = q("textarea"),
    colors = q(".color-picker");
  const picker = q(".location-image-picker"),
    preview = q("[data-image-preview]"),
    choices = q("[data-image-choices]");
  const upload = q("[data-image-upload]"),
    adjust = q("[data-photo-adjust]"),
    help = q("#image-help");
  const body = element("div", "entry-body"),
    fields = element("div", "entry-fields"),
    art = element("div", "entry-art");
  const sample = element("div", "entry-sample"),
    copy = element("div", "sample-copy", "<strong></strong><span></span>");
  const editPicture = button("edit-picture", icon("edit"));
  editPicture.setAttribute("aria-label", "Choose artwork or photo");
  sample.append(preview, copy, editPicture);
  dialog.dataset.entry = kind;
  const back = button("phone-back", icon("back") + "Back"),
    done = button("primary phone-done", "Done");
  head.prepend(back);
  title.tabIndex = -1;
  if (move) {
    move.setAttribute("aria-label", move.textContent);
    move.className = "import-existing text-button";
    move.innerHTML = `${icon("move")}Import<span> existing ${kind}</span>`;
    head.lastElementChild.before(move);
  }
  if (kind === "item") {
    const again = element(
      "label",
      "entry-again",
      `<input type="checkbox" name="add-next">Add another<i class="again-mark">${icon("check")}</i>`,
    );
    again.firstElementChild.checked = repeat;
    foot.prepend(again);
  }
  submit.textContent = "Save " + kind;
  foot.append(done);
  const nameLabel = name.closest("label"),
    note = notes.closest("label");
  nameLabel.className = "entry-name";
  note.className = "entry-notes";
  if (kind !== "item") note.querySelector("span").textContent = "Optional";
  fields.append(nameLabel);
  let places;
  if (select) {
    dialog.dataset.places = "";
    const location = select.closest("label");
    location.className = "entry-location";
    places = locations(index, select, openPane);
    fields.append(location, places.choice, places.places);
  } else if (parent) {
    fields.append(element("div", "entry-fixed", icon("folder") + "<span>" + esc(index.path(parent)) + "</span>"));
  }
  const colorName = element("span", "selected-color");
  colors.querySelector("legend").append(colorName);
  colors.querySelector("[data-photo-color-note]").textContent = "Photo colors stay as uploaded.";
  for (const swatch of colors.querySelectorAll("label")) {
    swatch.title = swatch.textContent.trim();
    swatch.append(element("i", "color-check", icon("check")));
  }
  fields.append(note, colors);
  const tools = element("div", "phone-tools");
  const noteButton = button("phone-note", icon("edit") + "<span>Description</span>");
  const artButton = button("phone-art", '<i class="dot"></i>Artwork');
  tools.append(noteButton, artButton);
  const label = element("div", "entry-art-head", "<strong>Artwork</strong>");
  const uploader = element(
    "label",
    "entry-upload secondary",
    `<span class="upload-text">${icon("upload")}Upload photo</span>`,
  );
  upload.parentElement.replaceWith(uploader);
  upload.setAttribute("aria-label", "Upload photo");
  uploader.append(upload);
  help.textContent = "JPG, PNG or WebP · 10 MB max";
  const custom = choices.querySelector("[data-custom-choice]");
  label.append(custom, help, adjust, uploader);
  choices.prepend(label);
  const caption = element("p", "art-caption");
  choices.append(caption);
  choices
    .querySelector("[value=default]")
    ?.after(element("i", "entry-default", icon(kind === "container" ? "folder" : "box")));
  for (const option of choices.querySelectorAll(".image-options label")) {
    option.title = option.textContent.trim();
    option.append(element("i", "art-check", icon("check")));
  }
  art.append(picker);
  body.append(fields, sample, tools, art);
  foot.before(body);
  const refresh = () => {
    const color = q("[name=color]:checked").value;
    sample.className = "entry-sample " + color;
    colorName.textContent = color;
    artButton.firstElementChild.className = "dot " + color;
    copy.firstElementChild.textContent = name.value.trim() || "New " + kind;
    copy.lastElementChild.textContent = select
      ? index.path(select.value)
      : parent
        ? index.path(parent)
        : houseName;
    copy.title = copy.firstElementChild.textContent + " · " + copy.lastElementChild.textContent;
    noteButton.lastElementChild.textContent = notes.value.trim() || "Description";
    caption.textContent =
      q("[name=image-choice]:checked")?.closest("label").querySelector("span").textContent || "Default";
  };

  let origin, slide;
  function openPane(pane) {
    const from = dialog.getBoundingClientRect().height;
    slide?.cancel();
    if (pane) {
      origin = document.activeElement;
      dialog.dataset.pane = pane;
    } else delete dialog.dataset.pane;
    title.textContent = { art: "Appearance", notes: "Description", place: "Location" }[pane] || heading;
    body.scrollTop = 0;
    if (pane === "notes") notes.focus();
    else if (pane) title.focus({ preventScroll: true });
    else if (origin?.isConnected) origin.focus({ preventScroll: true });
    if (!phone.matches || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timing = { duration: 280, easing: "cubic-bezier(.22,.71,.24,1)" };
    slide = dialog.animate([{ height: from + "px" }, { height: dialog.offsetHeight + "px" }], timing);
    body.animate(
      [
        { opacity: 0.25, translate: "0 7px" },
        { opacity: 1, translate: "0 0" },
      ],
      timing,
    );
  }
  editPicture.onclick = artButton.onclick = () => openPane("art");
  noteButton.onclick = () => openPane("notes");
  done.onclick = back.onclick = () => openPane("");
  form.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && dialog.dataset.pane) {
      event.preventDefault();
      if (!submit.disabled) openPane("");
    }
  });
  form.addEventListener(
    "submit",
    (event) => {
      if (dialog.dataset.pane) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (!submit.disabled) openPane("");
      }
    },
    true,
  );
  name.addEventListener("invalid", () => {
    if (dialog.dataset.pane) openPane("");
  });
  form.addEventListener("change", refresh);
  name.addEventListener("input", refresh);
  notes.addEventListener("input", refresh);
  picker.addEventListener("pickerchange", () => {
    done.disabled = back.disabled = submit.disabled;
    if (phone.matches && submit.disabled && !dialog.dataset.pane) openPane("art");
    refresh();
  });
  // Listen only for this editor's lifetime, including when render() replaces it.
  const resize = () => {
    if (!phone.matches && dialog.dataset.pane) openPane("");
    if (phone.matches && choices.hidden && dialog.dataset.pane !== "art") openPane("art");
    places?.showSelection();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(body);
  form.addEventListener("dispose", () => observer.disconnect(), { once: true });
  refresh();
  places?.showSelection();
  if (phone.matches && !repeat) title.focus({ preventScroll: true });
  else name.focus({ preventScroll: true });
}
