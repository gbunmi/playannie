// Instrument browser: a strip of pixel-art thumbnails, a large preview of the
// selected instrument, and prev/next navigation with the instrument name.
// Instruments are plain data, so adding more later is a one-line change.

// Each instrument's art is a list of black pixel rects on a 16x12 grid; the
// light panel shows through as negative space (like the reference guitar).
// An instrument may supply `img` (a pixel-art image path); `art` is the fallback
// pixel glyph used until/if the image loads.
const GUITAR_GLYPH = [[1, 5, 2, 2], [1, 4, 1, 1], [1, 7, 1, 1], [3, 5, 6, 2],
                      [9, 3, 5, 6], [8, 4, 1, 4], [14, 4, 1, 4], [10, 2, 3, 1], [10, 9, 3, 1]];
const KEYS_GLYPH = [[1, 4, 1, 5], [14, 4, 1, 5], [1, 8, 14, 1],
                    [3, 4, 1, 3], [5, 4, 1, 3], [8, 4, 1, 3], [10, 4, 1, 3], [12, 4, 1, 3]];
const SAX_GLYPH = [[6, 1, 3, 1], [7, 2, 2, 3], [6, 5, 3, 4], [6, 9, 5, 1],
                   [10, 6, 2, 3], [11, 4, 1, 3], [5, 3, 1, 1], [5, 6, 1, 1], [5, 8, 1, 1]];
const XYLO_GLYPH = [[2, 3, 1, 7], [4, 4, 1, 6], [6, 5, 1, 5], [8, 4, 1, 6],
                    [10, 5, 1, 5], [12, 4, 1, 6], [13, 3, 1, 7], [1, 10, 14, 1]];

export const INSTRUMENTS = [
  { id: "grand-piano",     name: "grand piano",     img: "./assets/Grand Piano.png",     art: KEYS_GLYPH },
  { id: "electric-guitar", name: "electric guitar", img: "./assets/Guitar.png",          art: GUITAR_GLYPH },
  { id: "acoustic-guitar", name: "acoustic guitar", img: "./assets/Acoustic Guitar.png", art: GUITAR_GLYPH },
  { id: "electric-piano",  name: "electric piano",  img: "./assets/Electric Piano.png",  art: KEYS_GLYPH },
  { id: "saxophone",       name: "saxophone",       img: "./assets/Saxophone.png",       art: SAX_GLYPH },
  { id: "xylophone",       name: "xylophone",       img: "./assets/Xylophone.png",       art: XYLO_GLYPH },
];

const INK = "#1a1b22";
const SLOTS = 6; // thumbnail slots shown, like the reference

function svg(art, extraClass = "") {
  const rects = art
    .map((r) => `<rect x="${r[0]}" y="${r[1]}" width="${r[2]}" height="${r[3]}" fill="${INK}"/>`)
    .join("");
  return `<svg class="${extraClass}" viewBox="0 0 16 12" preserveAspectRatio="xMidYMid meet" shape-rendering="crispEdges">${rects}</svg>`;
}

// Image if provided, otherwise the pixel glyph.
function visual(inst) {
  if (inst.img) return `<img class="inst-img" src="${inst.img}" alt="${inst.name}">`;
  return svg(inst.art);
}

export class InstrumentBrowser {
  constructor(root, { onSelect } = {}) {
    this.root = root;
    this.onSelect = onSelect || (() => {});
    this.items = INSTRUMENTS;
    this.index = 0;
    this._build();
    this.select(0);
  }

  _build() {
    const thumbs = Array.from({ length: SLOTS }, (_, i) => {
      const inst = this.items[i];
      return `<button class="inst-thumb${inst ? "" : " is-empty"}" data-i="${i}" ${inst ? "" : "disabled"}>${inst ? visual(inst) : ""}</button>`;
    }).join("");

    this.root.innerHTML = `
      <div class="inst-strip">${thumbs}</div>
      <div class="inst-preview" data-el="preview"></div>
      <div class="inst-nav">
        <button class="inst-arrow" data-act="prev" aria-label="Previous">&lsaquo;</button>
        <span class="inst-name" data-el="name"></span>
        <button class="inst-arrow" data-act="next" aria-label="Next">&rsaquo;</button>
      </div>
    `;

    this.previewEl = this.root.querySelector('[data-el="preview"]');
    this.nameEl = this.root.querySelector('[data-el="name"]');

    this.root.querySelectorAll(".inst-thumb").forEach((b) => {
      const inst = this.items[Number(b.dataset.i)];
      if (inst) this._imgFallback(b.querySelector("img"), inst);
      b.onclick = () => this.select(Number(b.dataset.i));
    });
    this.root.querySelector('[data-act="prev"]').onclick = () => this.step(-1);
    this.root.querySelector('[data-act="next"]').onclick = () => this.step(1);
  }

  // If an instrument image fails to load, swap in the pixel glyph.
  _imgFallback(img, inst) {
    if (!img) return;
    img.addEventListener("error", () => {
      const span = document.createElement("span");
      span.innerHTML = svg(inst.art);
      img.replaceWith(span.firstChild);
    });
  }

  step(dir) {
    this.select((this.index + dir + this.items.length) % this.items.length);
  }

  select(i) {
    if (!this.items[i]) return;
    this.index = i;
    const inst = this.items[i];
    this.previewEl.innerHTML = visual(inst);
    this._imgFallback(this.previewEl.querySelector("img"), inst);
    this.nameEl.textContent = `${String(i + 1).padStart(2, "0")} — ${inst.name}`;
    this.root.querySelectorAll(".inst-thumb").forEach((b) =>
      b.classList.toggle("is-active", Number(b.dataset.i) === i));
    this.onSelect(inst);
  }
}
