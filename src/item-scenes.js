// Item pictures: one bold object each, in solid shades, so they still read at list size.
const r = (x, y, w, h, fill, rx = 0) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" class="${fill}"/>`;
const p = (d, fill) => `<path d="${d}" class="${fill}"/>`;
const l = (d, color, width = 2.5) => `<path d="${d}" class="ln ${color}" style="stroke-width:${width}"/>`;
const c = (x, y, radius, fill) => `<circle cx="${x}" cy="${y}" r="${radius}" class="${fill}"/>`;
const turn = (angle, x, y, content) => `<g transform="rotate(${angle} ${x} ${y})">${content}</g>`;
const key = (angle, fill) => turn(angle, 24, 11, r(21.5, 24, 5, 21, fill, 1.5) + r(25, 34, 6, 3.5, fill, 1) + r(25, 40, 5, 3.5, fill, 1) + c(24, 20, 8, fill) + c(24, 16.5, 2.6, "wall"));

const items = {
  keys: key(32, "main") + key(-24, "pop") + l("M24 3a6 6 0 1 1-.1 0z", "metal", 3),
  book: r(9, 5, 31, 38, "deep", 4) + r(12, 35, 28, 6, "lit", 1.5) + r(9, 5, 31, 31, "main", 4) + r(9, 5, 6, 34, "deep", 3) + r(20, 12, 14, 9, "lit", 1.5) + p("M29 34h6v11l-3-3-3 3z", "pop"),
  phone: r(12, 3, 24, 42, "deep", 5) + r(15, 8, 18, 30, "lit", 1.5) + r(17.5, 11, 13, 8, "main", 1.5) + r(17.5, 22, 5.5, 5.5, "pop", 1.5) + r(25, 22, 5.5, 5.5, "mid", 1.5) + r(17.5, 30, 5.5, 5.5, "mid", 1.5) + r(25, 30, 5.5, 5.5, "main", 1.5) + l("M22 41.5h4", "lit", 2),
  laptop: r(8, 8, 32, 25, "deep", 3.5) + r(11, 11, 26, 19, "lit", 1.5) + r(14, 14, 9, 7, "main", 1) + l("M26.5 15.5h7M26.5 20h5M15 25.5h9", "mid", 2) + c(32, 25.5, 2, "pop") + p("M7 33h34l5 6q0 3-3 3H5q-3 0-3-3z", "main") + r(19, 37, 10, 2.5, "deep", 1),
  headphones: l("M9 28v-5a15 15 0 0 1 30 0v5", "metal", 4.5) + r(11, 26, 6, 17, "pop", 2.5) + r(31, 26, 6, 17, "pop", 2.5) + r(4, 25, 10, 19, "main", 4.5) + r(34, 25, 10, 19, "main", 4.5),
  camera: p("M15 13l3-6h12l3 6z", "deep") + r(8, 9, 7, 5, "pop", 1.5) + r(3, 12, 42, 29, "main", 5) + r(3, 18, 42, 5, "deep") + c(24, 27, 11, "lit") + c(24, 27, 8, "deep") + c(24, 27, 4.5, "mid") + c(21.5, 24.5, 1.8, "lit") + r(36, 14.5, 6, 3, "lit", 1),
  tools: turn(45, 24, 24, r(21, 16, 6, 29, "pop", 2.5) + r(12, 4, 20, 11, "metal", 2) + p("M32 5l7 4v3l-7 2z", "metal") + r(21.5, 14, 5, 4, "metal")) + turn(-45, 24, 24, r(20.5, 19, 7, 26, "main", 3.5) + p("M15 4l5 3v6h8V7l5-3q4 11-4 17H19q-8-6-4-17z", "main") + c(24, 40, 1.8, "wall")),
  clothing: p("M16 5L4 12l5 12 5-2.5V43h20V21.5l5 2.5 5-12-12-7q-8 7-16 0z", "main") + l("M16 5.5q8 8 16 0", "deep", 3) + r(14, 26, 20, 4, "lit") + r(14, 30, 20, 4, "pop"),
  shoes: p("M4 14q5 3 10-1 3-2 5 1l7 10q3 3 10 4 8 1 8 9H4z", "main") + p("M4 14q5 3 10-1l2 12q0 5-5 5H4z", "deep") + l("M16 22l6-3.5M20 27l6-3.5", "lit", 2.5) + p("M27 37q2-8 9-10 8 1 8 9v1z", "pop") + r(3, 35, 42, 6, "lit", 3),
  documents: turn(8, 24, 24, r(13, 5, 28, 36, "main", 2.5)) + p("M9 5h19l9 9v27q0 2-2 2H9q-2 0-2-2V7q0-2 2-2z", "lit") + p("M28 5l9 9h-9z", "mid") + l("M13 15h10M13 22h17M13 29h17", "mid", 2.5) + c(28.5, 36, 4, "pop"),
  mug: l("M34 20h4a6 6 0 0 1 0 13h-4", "metal", 4) + p("M7 15h28v22q0 7-7 7H14q-7 0-7-7z", "main") + r(7, 24, 28, 8, "pop") + r(6, 13, 30, 5, "lit", 2.5) + l("M15 9q-3-3 0-6M24 9q-3-3 0-6", "mid", 2.5),
  cables: l("M12 22v9a9 9 0 0 0 18 0V20a5 5 0 0 1 5-5", "main", 4) + r(8, 3, 2.5, 8, "mid", 0.5) + r(13.5, 3, 2.5, 8, "mid", 0.5) + r(6, 9, 12, 15, "metal", 3) + r(31, 9, 13, 12, "pop", 3) + r(42, 11.5, 4, 7, "lit", 1),
  medicine: r(12, 4, 18, 8, "deep", 2.5) + r(8, 11, 26, 33, "main", 5) + r(8, 19, 26, 17, "lit") + r(18.5, 21.5, 5, 12, "pop", 1) + r(15, 25, 12, 5, "pop", 1) + turn(-40, 37, 38, r(28, 33.5, 18, 9, "lit", 4.5) + p("M37 33.5h4.5a4.5 4.5 0 0 1 0 9H37z", "pop")),
  toys: c(11, 11, 7, "main") + c(37, 11, 7, "main") + c(11, 11, 3.5, "mid") + c(37, 11, 3.5, "mid") + r(6, 7, 36, 31, "main", 15) + r(15, 21, 18, 13, "lit", 6.5) + c(16, 18, 2.4, "deep") + c(32, 18, 2.4, "deep") + p("M21 23h6q0 4-3 4t-3-4z", "deep") + p("M24 40l-11-5v11zM24 40l11-5v11z", "pop") + c(24, 40.5, 3, "deep"),
  food: p("M9 21l3-7 5 3 4-8 5 7 6-6 2 8 5-2 0 5z", "pop") + r(28, 3, 7, 20, "lit", 3) + c(16, 16, 6, "mid") + r(6, 19, 36, 26, "main", 3) + p("M6 22q0-3 3-3h30q3 0 3 3v4H6z", "deep") + p("M24 41q-8-4-7-9 3-4 7-1 4-3 7 1 1 5-7 9z", "lit"),
  stationery: turn(-10, 16, 16, r(11, 7, 7, 22, "pop") + p("M11 7l3.5-6L18 7z", "lit")) + r(21.5, 4, 6, 24, "main", 1.5) + r(21.5, 4, 6, 5, "metal", 1.5) + turn(12, 34, 16, r(30, 6, 8, 24, "lit", 1) + l("M30.5 11h3M30.5 15.5h4M30.5 20h3", "mid", 1.6)) + p("M9 21h30l-3 21q-.5 3-3.5 3h-17q-3 0-3.5-3z", "main") + p("M9 21h30l-.9 6H9.9z", "deep") + r(17, 32, 14, 7, "lit", 1.5),
  bedding: r(5, 34, 38, 10, "deep", 4.5) + r(5, 25, 38, 11, "main", 4.5) + l("M12 30.5h15", "mid", 2.5) + r(5, 18, 38, 9, "pop", 4) + p("M9 5q15-3 30 0 4 0 4 4-1.5 3 0 7 0 4-4 4-15 2-30 0-4 0-4-4 1.5-4 0-7 0-4 4-4z", "lit") + l("M13 9q3 2 3 5M35 9q-3 2-3 5", "mid", 2),
};

export function itemScene(value) {
  if (!Object.hasOwn(items, value)) return "";
  return `<svg class="item-art flat-art" viewBox="0 0 48 48" fill="none" aria-hidden="true" stroke-linecap="round" stroke-linejoin="round">${items[value]}</svg>`;
}
