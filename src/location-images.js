import { roomScene } from "./room-scenes.js";
import { itemScene } from "./item-scenes.js";
import { MAX_PHOTO_LENGTH, readPhoto, encodePhoto, photoEditorFields, bindPhotoEditor } from "./photo-editor.js";

export const imageChoices = [
  ["living", "Living room"], ["bedroom", "Bedroom"], ["kitchen", "Kitchen"],
  ["office", "Office"], ["garage", "Garage"], ["bathroom", "Bathroom"],
  ["box", "Box"], ["drawers", "Drawers"],
  ["shelf", "Shelves"], ["wardrobe", "Wardrobe"], ["basket", "Basket"],
  ["cabinet", "Cabinet"], ["fridge", "Fridge"], ["suitcase", "Suitcase"],
];

export const itemImageChoices = [
  ["keys", "Keys"], ["book", "Book"], ["phone", "Phone"], ["laptop", "Laptop"],
  ["headphones", "Headphones"], ["camera", "Camera"], ["tools", "Tools"],
  ["clothing", "Clothing"], ["shoes", "Shoes"], ["documents", "Documents"],
  ["mug", "Mug"], ["cables", "Cables"], ["medicine", "Medicine"], ["toys", "Toys"],
  ["food", "Food"], ["stationery", "Stationery"], ["bedding", "Bedding"],
];

// The first version of Haven refuses a whole inventory with an image that it does
// not know. Artwork added since is saved as `art`, which it leaves alone. Any new
// artwork belongs in this list, too.
const newerArt = new Set(["basket", "cabinet", "fridge", "suitcase", "medicine", "toys", "food", "stationery", "bedding"]);
export const savedImage = (value) => newerArt.has(value) ? { art: value } : { image: value };
export const imageOf = ({ image, art }) => newerArt.has(art) ? art : image;

export function validLocationImage(value) {
  return validImage(value, imageChoices);
}

export function validItemImage(value) {
  return validImage(value, itemImageChoices);
}

function validImage(value, choices) {
  return value === undefined || value === null || choices.some(([id]) => id === value)
    || (typeof value === "string" && value.length <= MAX_PHOTO_LENGTH
      && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(value));
}

export function itemImage(value) {
  if (!validItemImage(value) || !value) return "";
  if (value.startsWith("data:")) return locationImage(value);
  return itemScene(value);
}

export function locationImage(value) {
  if (!validLocationImage(value) || !value) return "";
  if (value.startsWith("data:")) return `<img class="location-photo" src="${value}" alt="" draggable="false">`;
  return roomScene(value);
}

export async function prepareLocationPhoto(file) {
  return encodePhoto(await readPhoto(file));
}

export function imageFields(kind) {
  const containerPresets = new Set(["box", "drawers", "shelf", "wardrobe", "basket", "cabinet", "fridge", "suitcase"]);
  const choices = kind === "item" ? itemImageChoices : imageChoices.filter(([id]) => kind ? !containerPresets.has(id) : containerPresets.has(id));
  const renderImage = kind === "item" ? itemImage : locationImage;
  const defaultChoice = kind === true ? "" : `<label class="image-option"><input type="radio" name="image-choice" value="default"><span>Default</span></label>`;
  return `<fieldset class="location-image-picker" ${kind === "item" ? "" : "data-crop-enabled"}><legend>Image</legend>
    <div data-image-choices><div class="location-image-preview" data-image-preview></div>
    <button type="button" class="text-button photo-adjust" data-photo-adjust hidden>Adjust photo</button>
    <div class="image-options">${defaultChoice}${choices.map(([id, name]) => `<label class="image-option"><input type="radio" name="image-choice" value="${id}">${renderImage(id)}<span>${name}</span></label>`).join("")}<label class="image-option" data-custom-choice hidden><input type="radio" name="image-choice" value="custom"><span>Your photo</span></label></div>
    <label>Upload your own image<input type="file" data-image-upload accept="image/jpeg,image/png,image/webp" aria-describedby="image-help"></label>
    <p id="image-help" class="modal-description">JPG, PNG, or WebP, up to 10 MB. ${kind === "item" ? "Photos are resized to save space." : "Drag the crop handles after choosing your photo."}</p></div>
    ${kind === "item" ? "" : photoEditorFields()}<p data-image-status role="status"></p></fieldset>`;
}

export function bindImagePicker(dialog, initial, fallback, renderImage = locationImage, defaultSelection = null) {
  let selected = initial ?? defaultSelection, custom = initial?.startsWith("data:") ? initial : null;
  let pending = false, disposed = false, cropSession = null, cropOriginal = null, customSource = null;
  const picker = dialog.querySelector(".location-image-picker");
  const preview = picker.querySelector("[data-image-preview]");
  const status = picker.querySelector("[data-image-status]");
  const submit = dialog.querySelector('[type="submit"]');
  const editor = picker.querySelector("[data-photo-editor]");
  // Says beside the grey Save button what it is waiting for.
  const note = document.createElement("p");
  note.className = "actions-note";
  note.textContent = "Choose Use photo to finish your photo first.";
  note.hidden = true;
  submit.parentElement.prepend(note);
  const adjust = picker.querySelector("[data-photo-adjust]");
  const choices = picker.querySelector("[data-image-choices]");
  const colorPicker = dialog.querySelector(".color-picker");
  const colors = [...dialog.querySelectorAll('input[name="color"]')];
  const refreshColor = () => {
    picker.classList.remove(...colors.map((input) => input.value));
    picker.classList.add(colors.find((input) => input.checked)?.value || "sage");
  };
  colors.forEach((input) => input.addEventListener("change", refreshColor));
  refreshColor();
  const refresh = () => {
    preview.innerHTML = renderImage(selected) || fallback;
    const option = picker.querySelector("[data-custom-choice]");
    option.hidden = !custom;
    if (custom && dialog.hasAttribute("data-entry")) {
      const thumb = option.querySelector("img") || document.createElement("img");
      thumb.className = "entry-thumb";
      thumb.alt = "";
      if (thumb.src !== custom) thumb.src = custom;
      if (!thumb.isConnected) option.prepend(thumb);
    }
    const isPhoto = !!selected?.startsWith("data:");
    adjust.hidden = !editor || !isPhoto;
    if (colorPicker) {
      colorPicker.disabled = isPhoto || pending;
      colorPicker.querySelector("[data-photo-color-note]").hidden = !colorPicker.disabled;
    }
    const choice = selected === custom && custom ? "custom" : selected || "default";
    picker.querySelectorAll('[name="image-choice"]').forEach((input) => { input.checked = input.value === choice; });
    submit.disabled = pending;
    note.hidden = !cropSession;
    picker.dispatchEvent(new Event("pickerchange"));
  };
  const active = () => !disposed && picker.isConnected && dialog.open;
  const finishCrop = () => {
    cropSession?.dispose();
    cropSession = null;
    cropOriginal = null;
    pending = false;
    editor.hidden = true;
    choices.hidden = false;
    refresh();
  };
  const startCrop = (image, framing, original = null) => {
    choices.hidden = true;
    editor.hidden = false;
    cropSession = bindPhotoEditor(editor, image, framing);
    cropOriginal = original;
    picker.disabled = false;
    status.textContent = "Adjust your photo, then choose Use photo.";
    refresh();
    editor.querySelector("[data-photo-selection]").focus();
    editor.querySelector("[data-photo-apply]").scrollIntoView({ block: "nearest" });
  };
  if (editor) {
    editor.querySelector("[data-photo-apply]").onclick = () => {
      try {
        const image = cropOriginal && cropSession.unchanged()
          ? cropOriginal : encodePhoto(cropSession.image, cropSession.crop());
        customSource = { image: cropSession.image, framing: cropSession.framing() };
        selected = custom = image;
        finishCrop();
        status.textContent = "Photo ready. Save to apply your changes.";
        adjust.focus({ preventScroll: true });
      } catch (error) {
        status.textContent = error.message;
      }
    };
    editor.querySelector("[data-photo-cancel]").onclick = () => {
      finishCrop();
      status.textContent = "Crop canceled. Your image is unchanged.";
      (adjust.hidden ? picker.querySelector("[data-image-upload]") : adjust).focus({ preventScroll: true });
    };
    adjust.onclick = async () => {
      pending = true;
      picker.disabled = true;
      status.textContent = "Preparing your photo...";
      refresh();
      try {
        const image = customSource?.image || await readPhoto(custom);
        if (active()) startCrop(image, customSource?.framing || {
          x: 0, y: 0, width: image.naturalWidth, height: image.naturalHeight,
        }, custom);
      } catch (error) {
        if (active()) {
          pending = false;
          status.textContent = error.message;
        }
      } finally {
        picker.disabled = false;
        if (active()) refresh();
      }
    };
  }
  picker.querySelectorAll('[name="image-choice"]').forEach((input) => {
    input.onchange = () => {
      selected = input.value === "default" ? null : input.value === "custom" ? custom : input.value;
      status.textContent = "";
      refresh();
    };
  });
  picker.querySelector("[data-image-upload]").onchange = async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    pending = true;
    picker.disabled = true;
    status.textContent = "Preparing your photo...";
    refresh();
    try {
      const image = await readPhoto(file);
      if (!active()) return;
      if (editor) startCrop(image);
      else {
        selected = custom = encodePhoto(image);
        pending = false;
        status.textContent = "Photo ready. Save to apply your changes.";
      }
    } catch (error) {
      if (active()) {
        pending = false;
        status.textContent = error.message;
      }
    } finally {
      picker.disabled = false;
      event.target.value = "";
      if (active()) refresh();
    }
  };
  picker.closest("form").addEventListener("dispose", () => {
    disposed = true;
    cropSession?.dispose();
    cropSession = cropOriginal = customSource = null;
  }, { once: true });
  refresh();
  return () => {
    if (pending) throw Error("Finish or cancel your photo crop before saving.");
    return selected;
  };
}
