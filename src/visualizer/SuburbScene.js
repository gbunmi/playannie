// Suburb scene — a second visualizer for Annie, in the exact same 2-bit pixel
// style as PixelScene (same palette, same dark background, same integer-scaled
// "art pixel" rendering). A calm side-on suburban street with four little houses
// and a minivan that drives left→right and loops forever with no visible reset.
//
// Structure is deliberately split:
//   • PALETTE / LAYOUT  — colours + vertical band constants
//   • sprite methods     — houses, trees, poles, fences, clouds, the van…
//   • render(env)        — composition + time-driven animation (van, clouds, sway)
//
// The existing visualizer (PixelScene) is untouched; this is a drop-in sibling
// with the identical interface: constructor(canvas), resize(), render(env).

const ART_H = 74;

// Shared palette — the same colours used across Annie's world.
const C = {
  sky:       "#1e1e1e",
  ground:    "#26246f",
  grass:     "#34319c",
  grassLit:  "#3b39ad",
  grassDk:   "#2b2984",
  road:      "#211d6e",
  roadLine:  "#d9c8a0",
  curb:      "#6f63c4",
  walk:      "#5b57ad",
  walkLine:  "#4a4699",
  cream:     "#f2e6c8",
  wall:      "#efe0bf",
  wallShade: "#d9c8a0",
  roof:      "#5647a8",
  roofDark:  "#3f3596",
  roofMid:   "#483d9f",
  windowOff: "#3b3f95",
  windowOn:  "#ffd98a",
  door:      "#4a3f9a",
  doorDark:  "#3e348b",
  purple:    "#7c6bd8",
  purpleDk:  "#5b4bb0",
  purpleLt:  "#9b8cec",
  sun:       "#f7dc8f",
  sunCore:   "#ffe9a8",
  cloud:     "#f0e4c8",
  cloudSh:   "#d8ccac",
  fence:     "#8b7ce0",
  fenceLt:   "#9b8cec",
  leaf:      "#6d5cc9",
  leafDk:    "#5a4bb8",
  pole:      "#3e348b",
  van:       "#5b4bb0",
  vanHi:     "#9b8cec",
  vanWin:    "#211d6e",
  vanTire:   "#191640",
  taillight: "#e79ac6",
};

// Vertical layout (art units, 0 = top).
const L = {
  houseBase: 46,   // where walls meet the lawn
  lawnBot:   50,
  walkTop:   50,
  walkBot:   54,
  roadTop:   54,
  roadMid:   60,
  roadBot:   67,
  fgTop:     67,
};

// Stable pseudo-random for non-jittering scatter (grass flecks, tree spots).
const hash = (i) => {
  const s = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

export class SuburbScene {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.ctx.imageSmoothingEnabled = false;
    this.scale = 3;
    this.cols = 100;
    this.ox = 0;
    this.oy = 0;
    this.W = 0;
    this.H = 0;
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.W = r.width; this.H = r.height;
    this.canvas.width = Math.round(r.width * dpr);
    this.canvas.height = Math.round(r.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.ctx.imageSmoothingEnabled = false;
    this.scale = Math.max(1, Math.min(6, Math.floor(this.H / ART_H)));
    this.cols = Math.max(80, Math.floor(this.W / this.scale));
    if (this._lastEnv) this.render(this._lastEnv);
  }

  // --- pixel primitives (identical convention to PixelScene) ---------------
  _px(x, y, w, h, color) {
    const s = this.scale;
    this.ctx.fillStyle = color;
    this.ctx.fillRect(this.ox + Math.round(x) * s, this.oy + Math.round(y) * s,
      Math.max(1, w) * s, Math.max(1, h) * s);
  }

  _disc(cx, cy, r, color) {
    for (let dy = -r; dy <= r; dy++) {
      const span = Math.floor(Math.sqrt(r * r - dy * dy));
      this._px(cx - span, cy + dy, span * 2 + 1, 1, color);
    }
  }

  // --- composition ---------------------------------------------------------
  render(env) {
    this._lastEnv = env;
    const ctx = this.ctx;
    const s = this.scale;
    ctx.clearRect(0, 0, this.W, this.H);
    ctx.fillStyle = C.sky;
    ctx.fillRect(0, 0, this.W, this.H);

    this.ox = 0;
    this.oy = this.H - ART_H * s; // anchor art to the bottom

    this._sun(env);
    this._clouds(env);
    this._groundBands(env);
    this._distantTrees(env);
    this._poles(env);
    this._houses(env);
    this._fences(env);
    this._bushes(env);
    this._minivan(env);
  }

  // --- sky -----------------------------------------------------------------
  _sun(env) {
    const cx = Math.round(this.cols * 0.30), cy = 12;
    this._disc(cx, cy, 4, C.sun);
    this._disc(cx, cy, 2, C.sunCore);
    for (const a of [0, 90, 180, 270, 45, 135, 225, 315]) {
      const rad = (a * Math.PI) / 180;
      this._px(cx + Math.cos(rad) * 7, cy + Math.sin(rad) * 7, 1, 1, C.sun);
    }
  }

  _cloud(x, y) {
    this._px(x, y + 1, 10, 2, C.cloudSh);
    this._px(x + 1, y, 8, 2, C.cloud);
    this._px(x + 3, y - 1, 4, 1, C.cloud);
  }

  _clouds(env) {
    const C_ = this.cols;
    const span = C_ + 30;
    const drift = env.t * 1.4;                 // very slow
    const wrap = (v) => ((v % span) + span) % span - 15;
    this._cloud(wrap(C_ * 0.10 + drift), 8);
    this._cloud(wrap(C_ * 0.45 + drift * 0.8), 6);
    this._cloud(wrap(C_ * 0.72 + drift * 1.1), 11);
    this._cloud(wrap(C_ * 0.90 + drift * 0.6), 7);
  }

  // --- ground planes (lawn, sidewalk, road, foreground) --------------------
  _groundBands(env) {
    const C_ = this.cols;
    // Back lawn (houses stand on this).
    this._px(0, L.houseBase, C_, L.lawnBot - L.houseBase, C.grass);
    this._px(0, L.houseBase, C_, 1, C.grassLit);
    // Sidewalk with seams.
    this._px(0, L.walkTop, C_, L.walkBot - L.walkTop, C.walk);
    this._px(0, L.walkTop, C_, 1, C.curb);
    for (let x = 0; x < C_; x += 10) this._px(x, L.walkTop, 1, L.walkBot - L.walkTop, C.walkLine);
    // Curb edge.
    this._px(0, L.walkBot, C_, 1, C.curb);
    // Road.
    this._px(0, L.roadTop, C_, L.roadBot - L.roadTop, C.road);
    this._px(0, L.roadTop, C_, 1, C.grassDk);
    // Lane edge lines.
    this._px(0, L.roadTop + 1, C_, 1, "rgba(217,200,168,0.25)");
    this._px(0, L.roadBot - 1, C_, 1, "rgba(217,200,168,0.25)");
    // Dashed centre line.
    for (let x = 0; x < C_; x += 8) this._px(x, L.roadMid, 4, 1, C.roadLine);
    // Foreground grass with flecks.
    this._px(0, L.fgTop, C_, ART_H - L.fgTop, C.grass);
    this._px(0, L.fgTop, C_, 1, C.grassLit);
    for (let i = 0; i < Math.floor(C_ / 3); i++) {
      const x = Math.floor(hash(i) * C_);
      const y = L.fgTop + 2 + Math.floor(hash(i + 51) * (ART_H - L.fgTop - 3));
      this._px(x, y, 1, 2, hash(i + 9) > 0.5 ? C.grassLit : C.grassDk);
    }
  }

  // --- distant trees -------------------------------------------------------
  _tree(x, baseY, r, sway) {
    this._px(x, baseY - 8, 2, 8, C.roofDark);            // trunk
    this._disc(x + 1 + sway, baseY - 8 - r, r, C.leafDk);
    this._disc(x + 1 + sway, baseY - 9 - r, r - 1, C.leaf);
    for (let i = 0; i < 4; i++) {
      const ax = x - r + Math.floor(hash(i + x) * r * 2);
      const ay = baseY - 10 - r + Math.floor(hash(i + x + 7) * r);
      this._px(ax + sway, ay, 1, 1, C.leafDk);
    }
  }

  _distantTrees(env) {
    const C_ = this.cols;
    const sway = Math.round(Math.sin(env.t * 0.6));      // 0/±1 px
    const sway2 = Math.round(Math.sin(env.t * 0.6 + 1.6));
    this._tree(Math.round(C_ * 0.02), L.houseBase, 9, sway);   // big left-edge tree
    this._tree(Math.round(C_ * 0.98), L.houseBase, 9, sway2);  // big right-edge tree
    this._tree(Math.round(C_ * 0.50), L.houseBase - 2, 5, sway2);
    this._tree(Math.round(C_ * 0.27), L.houseBase - 2, 4, sway);
  }

  // --- utility poles -------------------------------------------------------
  _pole(x) {
    const topY = 22;
    this._px(x, topY, 1, L.houseBase - 4 - topY, C.pole);   // mast
    this._px(x - 3, topY + 3, 7, 1, C.pole);                // upper crossarm
    this._px(x - 2, topY + 7, 5, 1, C.pole);                // lower crossarm
    this._px(x - 3, topY + 2, 1, 1, C.pole);                // insulators
    this._px(x + 3, topY + 2, 1, 1, C.pole);
  }

  _poles(env) {
    const C_ = this.cols;
    this._pole(Math.round(C_ * 0.36));
    this._pole(Math.round(C_ * 0.63));
  }

  // --- houses --------------------------------------------------------------
  _house(x, opts) {
    const base = L.houseBase;
    const w = opts.w, wallH = opts.wallH;
    const top = base - wallH;

    // Wall.
    this._px(x, top, w, wallH, C.wall);
    this._px(x, top, w, 1, C.cream);
    this._px(x + w - 1, top, 1, wallH, C.wallShade);
    this._px(x, base - 1, w, 1, C.wallShade);

    // Roof — low overhanging, striped shingles.
    const rows = opts.roofRows;
    for (let i = 0; i < rows; i++) {
      const inset = i * 2;
      const col = i === 0 ? C.roof : (i % 2 === 0 ? C.roofDark : C.roofMid);
      this._px(x - 3 + inset, top - 1 - i, w + 6 - inset * 2, 1, col);
    }
    this._px(x + (w >> 1) - 3, top - rows, 6, 1, C.roof); // ridge cap

    // Chimney.
    if (opts.chimney) {
      const cx = x + opts.chimneyX;
      this._px(cx, top - rows - 3, 2, 5, C.roofDark);
      this._px(cx - 1, top - rows - 4, 4, 1, C.roofMid);
    }

    // Windows (some lit, warm — Annie is night-time).
    const winY = top + 5;
    for (let k = 0; k < opts.windows.length; k++) {
      const wx = x + opts.windows[k];
      const lit = opts.lit && opts.lit.includes(k);
      if (lit) this._px(wx - 1, winY - 1, 7, 7, "rgba(255,217,138,0.20)");
      this._px(wx, winY, 5, 5, lit ? C.windowOn : C.windowOff);
      this._px(wx + 2, winY, 1, 5, C.wall);       // muntin V
      this._px(wx, winY + 2, 5, 1, C.wall);       // muntin H
      this._px(wx - 1, winY + 5, 7, 1, C.wallShade); // sill
      if (opts.awnings) {                          // striped awning
        this._px(wx - 1, winY - 1, 7, 1, C.roof);
        this._px(wx - 1, winY, 7, 1, C.roofMid);
      }
    }

    // Door.
    const dx = x + opts.doorX;
    this._px(dx, base - 9, 4, 9, C.door);
    this._px(dx + 1, base - 8, 2, 4, C.doorDark);
    this._px(dx + 3, base - 5, 1, 1, C.sun);       // knob
    this._px(dx - 2, base, 8, 1, C.wallShade);     // step

    // Portico (columns + pediment) for the fancy house.
    if (opts.portico) {
      const px = dx - 2, py = base - 12;
      this._px(px, py, 8, 1, C.wall);              // pediment base
      this._px(px + 1, py - 1, 6, 1, C.wallShade);
      this._px(px + 3, py - 2, 2, 1, C.wall);      // gable peak
      this._px(px, py + 1, 1, 12, C.wallShade);    // left column
      this._px(px + 7, py + 1, 1, 12, C.wallShade);// right column
    }
  }

  _houses(env) {
    const C_ = this.cols;
    this._house(Math.round(C_ * 0.06), {
      w: 26, wallH: 15, roofRows: 6, chimney: true, chimneyX: 18,
      windows: [4, 17], lit: [0], doorX: 10, awnings: false,
    });
    this._house(Math.round(C_ * 0.31), {
      w: 24, wallH: 14, roofRows: 5, chimney: false,
      windows: [4, 15], lit: [1], doorX: 9, awnings: true,
    });
    this._house(Math.round(C_ * 0.55), {
      w: 28, wallH: 16, roofRows: 6, chimney: true, chimneyX: 6,
      windows: [3, 20], lit: [0, 1], doorX: 12, portico: true,
    });
    this._house(Math.round(C_ * 0.80), {
      w: 26, wallH: 14, roofRows: 5, chimney: false,
      windows: [4, 17], lit: [], doorX: 21, awnings: true,
    });
  }

  // --- fences & bushes -----------------------------------------------------
  _fenceRun(sx, ex) {
    const y = L.houseBase - 6;
    this._px(sx, y + 2, ex - sx, 1, C.fence);
    this._px(sx, y + 4, ex - sx, 1, C.fence);
    for (let px = sx; px < ex; px += 3) {
      this._px(px, y, 2, 6, C.fence);
      this._px(px, y, 1, 6, C.fenceLt);
    }
  }

  _fences(env) {
    const C_ = this.cols;
    this._fenceRun(Math.round(C_ * 0.005), Math.round(C_ * 0.05));
    this._fenceRun(Math.round(C_ * 0.20), Math.round(C_ * 0.30));
    this._fenceRun(Math.round(C_ * 0.70), Math.round(C_ * 0.79));
    this._fenceRun(Math.round(C_ * 0.95), Math.round(C_ * 0.995));
  }

  _bush(x) {
    const y = L.houseBase - 1;
    this._disc(x + 2, y - 2, 3, C.leafDk);
    this._disc(x + 5, y - 1, 2, C.leaf);
    this._disc(x - 1, y - 1, 2, C.leaf);
    this._px(x - 2, y + 1, 8, 1, C.grassDk);
  }

  _bushes(env) {
    const C_ = this.cols;
    for (const f of [0.10, 0.19, 0.35, 0.44, 0.59, 0.68, 0.84, 0.92]) {
      this._bush(Math.round(C_ * f));
    }
  }

  // --- the minivan (the only major animated element) -----------------------
  _wheel(cx, cy, state) {
    this._disc(cx, cy, 2, C.vanTire);
    this._px(cx, cy, 1, 1, C.vanHi);          // hub
    // Two spokes rotating through orientations → rolling illusion.
    if (state % 2 === 0) {                     // +
      this._px(cx, cy - 2, 1, 1, C.vanHi); this._px(cx, cy + 2, 1, 1, C.vanHi);
      this._px(cx - 2, cy, 1, 1, C.vanHi); this._px(cx + 2, cy, 1, 1, C.vanHi);
    } else {                                   // ⤬
      this._px(cx - 1, cy - 1, 1, 1, C.vanHi); this._px(cx + 1, cy + 1, 1, 1, C.vanHi);
      this._px(cx + 1, cy - 1, 1, 1, C.vanHi); this._px(cx - 1, cy + 1, 1, 1, C.vanHi);
    }
  }

  _minivan(env) {
    const SPEED = 15;                          // art px / second — calm cruise
    const C_ = this.cols;
    const period = C_ + 60;
    const dist = env.t * SPEED;
    const x = Math.round(((dist % period) + period) % period) - 30; // seamless wrap
    const spin = Math.floor(dist * 0.7) % 2;

    const roofY = 55;                          // no bounce — drives level
    const wheelY = 64;

    // Body.
    this._px(x + 6, roofY, 14, 1, C.van);              // roof
    this._px(x + 4, roofY + 1, 18, 1, C.van);          // roof front slope
    // Window band.
    this._px(x + 4, roofY + 2, 18, 2, C.vanWin);
    this._px(x + 9, roofY + 2, 1, 2, C.van);           // B-pillar
    this._px(x + 15, roofY + 2, 1, 2, C.van);          // C-pillar
    this._px(x + 21, roofY + 2, 1, 1, C.van);          // front A-pillar top
    // Beltline highlight + lower body.
    this._px(x + 2, roofY + 4, 22, 1, C.vanHi);
    this._px(x + 1, roofY + 5, 24, 3, C.van);
    this._px(x + 1, roofY + 7, 24, 1, C.purpleDk);     // rocker shade
    // Door seam + handles.
    this._px(x + 13, roofY + 5, 1, 3, C.purpleDk);
    this._px(x + 8, roofY + 5, 2, 1, C.vanHi);
    // Lights.
    this._px(x + 25, roofY + 5, 1, 1, C.sunCore);      // headlight (front/right)
    this._px(x, roofY + 5, 1, 1, C.taillight);         // taillight (rear/left)
    // Wheel arches carved to road.
    this._px(x + 4, roofY + 8, 5, 1, C.road);
    this._px(x + 16, roofY + 8, 5, 1, C.road);

    // Wheels.
    this._wheel(x + 6, wheelY, spin);
    this._wheel(x + 19, wheelY, spin);
  }
}
