// Procedural pixel-art scene — width-responsive.
//
// The scene is drawn in "art pixels" at an INTEGER scale (so pixels stay crisp,
// never blurred or stretched). Vertically it fits the panel exactly; horizontally
// it spans the FULL width — the sky and ground fill edge to edge and every element
// is positioned as a fraction of the available width, so there are no empty side
// margins at any window size. Each element keeps its own animation/audio-reactive
// state.

const ART_H = 74;      // vertical art units
const GROUND_Y = 55;   // horizon line (art units from top)

const C = {
  sky:       "#1e1e1e",
  hill:      "#2b2a8e",
  ground:    "#26246f",
  groundLit: "#2b2984",
  grass:     "#34319c",
  pebble:    "#312d8e",
  path:      "#6f63c4",
  pathStone: "#8377d1",
  cream:     "#f2e6c8",
  wall:      "#efe0bf",
  creamShade:"#d9c8a0",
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
  cloudHi:   "#f9f0dc",
  cloudSh:   "#d8ccac",
  fence:     "#8b7ce0",
  flowerA:   "#e79ac6",
  flowerB:   "#b98cf0",
  flowerC:   "#f2d98a",
  leaf:      "#6d5cc9",
  leafDk:    "#5a4bb8",
  skin:      "#e8b98a",
  dog:       "#f2e6c8",
  dogEar:    "#d9c8a0",
  bird:      "#b6a8f0",
  birdFar:   "#211d6e",
  rope:      "#2a2673",
};

// Stable pseudo-random in [0,1) for scatter that doesn't jitter between frames.
const hash = (i) => {
  const s = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

export class PixelScene {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.ctx.imageSmoothingEnabled = false;
    this.scale = 3;
    this.cols = 100;   // number of art columns across the full width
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
    // Scale to fit the height (keeps element size sensible); width is filled by
    // spanning as many art columns as needed.
    this.scale = Math.max(1, Math.min(6, Math.floor(this.H / ART_H)));
    this.cols = Math.max(80, Math.floor(this.W / this.scale));
    if (this._lastEnv) this.render(this._lastEnv);
  }

  _px(x, y, w, h, color) {
    const s = this.scale;
    this.ctx.fillStyle = color;
    this.ctx.fillRect(this.ox + Math.round(x) * s, this.oy + Math.round(y) * s, Math.max(1, w) * s, Math.max(1, h) * s);
  }

  _disc(cx, cy, r, color) {
    for (let dy = -r; dy <= r; dy++) {
      const span = Math.floor(Math.sqrt(r * r - dy * dy));
      this._px(cx - span, cy + dy, span * 2 + 1, 1, color);
    }
  }

  render(env) {
    this._lastEnv = env;
    const ctx = this.ctx;
    const s = this.scale;
    ctx.clearRect(0, 0, this.W, this.H);
    ctx.fillStyle = C.sky;
    ctx.fillRect(0, 0, this.W, this.H);

    const shakeX = Math.round((env.shake || 0) * 2);
    const shakeY = Math.round((env.shake || 0) * 1.4);
    this.ox = shakeX * s;
    this.oy = (this.H - ART_H * s) + shakeY * s; // anchor art to the bottom

    this._hills(env);
    this._ground(env);
    this._sun(env);
    this._clouds(env);
    this._flyingBirds(env);
    this._distantTree(env);
    this._house(env);
    this._smoke(env);
    this._fence(env);
    this._clothesline(env);
    this._bench(env);
    this._tree(env);
    this._person(env);
    this._dog(env);
    this._groundFlowers(env);
    this._butterflies(env);
  }

  // ---- backdrop -----------------------------------------------------------
  _hills() {
    // Soft mounds peeking over the horizon.
    const C_ = this.cols;
    this._disc(Math.round(C_ * 0.22), GROUND_Y + 6, 12, C.hill);
    this._disc(Math.round(C_ * 0.58), GROUND_Y + 8, 16, C.hill);
    this._disc(Math.round(C_ * 0.90), GROUND_Y + 7, 13, C.hill);
  }

  _ground() {
    const C_ = this.cols;
    this._px(0, GROUND_Y, C_, ART_H - GROUND_Y, C.ground);
    this._px(0, GROUND_Y, C_, 1, C.groundLit);
    // Grass tufts — stable scatter.
    for (let i = 0; i < Math.floor(C_ / 6); i++) {
      const x = Math.floor(hash(i) * C_);
      const y = GROUND_Y + 2 + Math.floor(hash(i + 99) * (ART_H - GROUND_Y - 4));
      this._px(x, y, 1, 2, C.grass);
      this._px(x + 2, y + 1, 1, 1, C.grass);
    }
    // Pebbles.
    for (let i = 0; i < Math.floor(C_ / 14); i++) {
      const x = Math.floor(hash(i + 500) * C_);
      const y = GROUND_Y + 4 + Math.floor(hash(i + 700) * (ART_H - GROUND_Y - 6));
      this._px(x, y, 2, 1, C.pebble);
    }
  }

  _sun(env) {
    const cx = Math.round(this.cols * 0.5), cy = 12;
    const r = 5 + (env.sunPulse || 0) * 2.2;
    if (env.amp > 0.02) this._disc(cx, cy, r + 2 + env.amp * 3, "rgba(247,220,143,0.18)");
    this._disc(cx, cy, r, C.sun);
    this._disc(cx, cy, r - 2, C.sunCore);
    // Rotating rays: alternating long/short spokes drift slowly.
    const spin = env.t * 4;
    for (let k = 0; k < 8; k++) {
      const a = ((k * 45 + spin) * Math.PI) / 180;
      const len = (k % 2 === 0 ? 8 : 6.5) + (env.sunPulse || 0) * 3;
      this._px(cx + Math.cos(a) * len, cy + Math.sin(a) * len, 1, 1, C.sun);
      this._px(cx + Math.cos(a) * (len + 1.6), cy + Math.sin(a) * (len + 1.6), 1, 1, "rgba(247,220,143,0.5)");
    }
  }

  _cloud(x, y, sh) {
    // Three-tone puffy cloud: highlight cap, body, shaded base.
    this._px(x, y + 2, 12, 3, sh ? C.cloudSh : C.cloud);
    this._px(x + 1, y + 4, 10, 1, C.cloudSh);
    this._px(x + 2, y, 8, 3, C.cloud);
    this._px(x + 4, y - 2, 5, 3, C.cloud);
    this._px(x + 5, y - 3, 3, 1, C.cloudHi);
    this._px(x + 3, y - 1, 2, 1, C.cloudHi);
  }

  _clouds(env) {
    const C_ = this.cols;
    const span = C_ + 40;
    const drift = env.t * 3;
    const wrap = (v) => ((v % span) + span) % span - 20;
    this._cloud(wrap(C_ * 0.08 + drift), 8, false);
    this._cloud(wrap(C_ * 0.30 + drift * 0.8), 6, true);
    this._cloud(wrap(C_ * 0.55 + drift * 1.2), 14, false);
    this._cloud(wrap(C_ * 0.74 + drift * 0.6), 10, true);
    this._cloud(wrap(C_ * 0.92 + drift * 0.9), 7, false);
  }

  _flyingBirds(env) {
    // A small flock gliding across the sky, wrapping around.
    const C_ = this.cols;
    const span = C_ + 30;
    for (let i = 0; i < 3; i++) {
      const speed = 5 + i * 1.3;
      const x = ((env.t * speed + i * span * 0.37) % span) - 15;
      const y = 7 + i * 4 + Math.sin(env.t * 1.4 + i * 2) * 1.5;
      const flapUp = Math.sin(env.t * 9 + i * 1.7) > 0;
      if (flapUp) {
        this._px(x, y - 1, 1, 1, C.birdFar);
        this._px(x + 1, y, 1, 1, C.birdFar);
        this._px(x + 2, y - 1, 1, 1, C.birdFar);
      } else {
        this._px(x, y, 1, 1, C.birdFar);
        this._px(x + 1, y, 1, 1, C.birdFar);
        this._px(x + 2, y, 1, 1, C.birdFar);
      }
    }
  }

  // ---- mid-ground ---------------------------------------------------------
  _distantTree(env) {
    // Small tree behind the long fence run.
    const tx = Math.round(this.cols * 0.65);
    const sway = Math.sin(env.t * 0.8 + 2) * 0.6 + (env.kick || 0) * 1.5;
    this._px(tx, 46, 2, 9, C.purpleDk);
    this._disc(tx + 1 + sway, 42, 5, C.leaf);
    this._disc(tx + 1 + sway, 39, 3, C.purpleLt);
  }

  _house(env) {
    const x = Math.round(this.cols * 0.08), base = GROUND_Y, w = 40, h = 22;
    // Path from the door, with stepping stones.
    this._px(x + w / 2 - 5, base, 10, ART_H - base, C.path);
    this._px(x + w / 2 - 3, base, 6, ART_H - base, C.groundLit);
    for (let i = 0; i < 5; i++) {
      const py = base + 2 + i * 3;
      if (py > ART_H - 2) break;
      this._px(x + w / 2 - 2 + (i % 2) * 3, py, 2, 1, C.pathStone);
    }
    // Wall with shaded right edge.
    this._px(x, base - h, w, h, C.wall);
    this._px(x, base - h, w, 1, C.cream);
    this._px(x + w - 2, base - h + 1, 2, h - 1, C.creamShade);
    this._px(x, base - 1, w, 1, C.creamShade);
    // Roof — stepped, with shingle stripes.
    for (let i = 0; i < 11; i++) {
      const color = i < 2 ? C.roof : (i % 2 === 0 ? C.roofDark : C.roofMid);
      this._px(x - 4 + i * 2, base - h - i, w + 8 - i * 4, 1, color);
    }
    this._px(x + w / 2 - 12, base - h - 10, 24, 1, C.roof);
    // Chimney with cap.
    this._px(x + w - 8, base - h - 14, 4, 6, C.roofDark);
    this._px(x + w - 9, base - h - 15, 6, 1, C.roofMid);
    // Windows: glow, crossbars, sills, top frame highlight.
    const g = 0.18 + (env.windowGlow || 0);
    const winGlow = g > 0.45;
    const win = winGlow ? C.windowOn : C.windowOff;
    for (const wx of [x + 5, x + w - 12]) {
      if (winGlow) this._px(wx - 1, base - h + 5, 9, 9, "rgba(255,217,138,0.28)");
      this._px(wx - 1, base - h + 5, 9, 1, C.creamShade);        // lintel
      this._px(wx, base - h + 6, 7, 7, win);
      this._px(wx + 3, base - h + 6, 1, 7, C.wall);              // crossbar V
      this._px(wx, base - h + 9, 7, 1, C.wall);                  // crossbar H
      if (!winGlow) this._px(wx, base - h + 6, 2, 1, "#5a5fb5"); // glass glint
      this._px(wx - 1, base - h + 13, 9, 1, C.creamShade);       // sill
      // Flower box under the sill.
      this._px(wx, base - h + 14, 7, 2, C.roofDark);
      this._px(wx + 1, base - h + 13, 1, 1, C.flowerA);
      this._px(wx + 3, base - h + 13, 1, 1, C.flowerC);
      this._px(wx + 5, base - h + 13, 1, 1, C.flowerB);
    }
    // Door with inset panel, knob and step.
    this._px(x + w / 2 - 3, base - 11, 6, 11, C.door);
    this._px(x + w / 2 - 2, base - 10, 4, 4, C.doorDark);
    this._px(x + w / 2 - 2, base - 5, 4, 4, C.doorDark);
    this._px(x + w / 2 + 1, base - 6, 1, 1, C.sun);
    this._px(x + w / 2 - 4, base, 8, 1, C.creamShade);
    // Bushes.
    const wig = Math.sin(env.t * 2 + 1) * 0.6 + (env.hat || 0) * 1.5;
    this._bush(x - 6, base - 6, wig);
    this._bush(x + w + 1, base - 6, -wig);
    // Mailbox beside the path.
    const mx = x + w / 2 + 8;
    this._px(mx + 1, base + 4, 1, 1, "rgba(0,0,0,0.16)");   // shadow
    this._px(mx + 1, base - 1, 1, 6, C.roofDark);           // post
    this._px(mx, base - 4, 4, 3, C.purpleLt);               // box
    this._px(mx, base - 4, 4, 1, C.cream);                  // lid
    this._px(mx + 4, base - 4, 1, 2, C.flowerA);            // flag
  }

  _smoke(env) {
    // Puffs rising from the chimney, drifting with a gentle S-curve.
    const x = Math.round(this.cols * 0.08), base = GROUND_Y, w = 40, h = 22;
    const cx = x + w - 6, cy = base - h - 15;
    for (let k = 0; k < 3; k++) {
      const cyc = ((env.t * 0.22) + k / 3) % 1;
      const px = cx + cyc * 7 + Math.sin(cyc * 9 + k) * 1.6;
      const py = cy - cyc * 14;
      const size = 1 + Math.floor(cyc * 2.6);
      const a = 0.42 * (1 - cyc);
      this._px(px, py, size, size, `rgba(232,226,244,${a.toFixed(3)})`);
    }
  }

  _bush(x, y, wig) {
    this._disc(x + 3, y, 4, C.leaf);
    this._disc(x + 6, y + 1, 3, C.purpleDk);
    this._px(x + 2, y + 3, 5, 1, C.leafDk);      // under-shadow
    this._px(x + 2 + wig, y - 3, 1, 1, C.flowerA);
    this._px(x + 5, y - 4 + wig, 1, 1, C.flowerC);
    this._px(x + 7 + wig, y - 3, 1, 1, C.flowerB);
  }

  _fence() {
    const C_ = this.cols;
    this._fenceRun(Math.round(C_ * 0.19), Math.round(C_ * 0.32));
    this._fenceRun(Math.round(C_ * 0.47), Math.round(C_ * 0.80));
  }

  _fenceRun(sx, ex) {
    const y = 48;
    const len = ex - sx;
    this._px(sx, y + 4, len, 1, C.fence);
    this._px(sx, y + 7, len, 1, C.fence);
    this._px(sx, y + 8, len, 1, "rgba(0,0,0,0.14)");   // rail shadow
    for (let px = sx; px < ex; px += 4) {
      this._px(px, y, 2, 10, C.fence);
      this._px(px, y - 1, 2, 1, C.purpleLt);           // pointed cap
      this._px(px, y, 1, 10, C.purpleLt);              // lit edge
    }
  }

  _clothesline(env) {
    const y = 30;
    const x0 = Math.round(this.cols * 0.36), x1 = x0 + 42;
    // Posts with crossbars.
    this._px(x0, y, 1, 22, C.purpleDk);
    this._px(x0 - 2, y, 5, 1, C.purpleDk);
    this._px(x1, y, 1, 22, C.purpleDk);
    this._px(x1 - 2, y, 5, 1, C.purpleDk);
    const sag = 3 + Math.sin(env.t * 0.8) * 0.5 + (env.amp || 0) * 1.5;
    this._px(x0, y + sag, x1 - x0, 1, C.rope);
    const sw = Math.sin(env.t * 1.6) * 0.7 + (env.hat || 0) * 1.2;
    this._garment(x0 + 8 + sw, y + sag, C.cream);
    this._garment(x0 + 18 - sw, y + sag, C.purpleLt);
    this._garment(x0 + 28 + sw, y + sag, C.flowerA);
    // Clothespins.
    for (const gx of [x0 + 8 + sw, x0 + 18 - sw, x0 + 28 + sw]) {
      this._px(gx + 1, y + sag - 1, 1, 1, C.creamShade);
      this._px(gx + 4, y + sag - 1, 1, 1, C.creamShade);
    }
    this._perchedBird(env, x0 + 2);
  }

  _garment(x, y, color) {
    this._px(x, y, 6, 1, color);
    this._px(x + 1, y + 1, 4, 6, color);
    this._px(x, y + 2, 1, 2, color);
    this._px(x + 5, y + 2, 1, 2, color);
    this._px(x + 1, y + 6, 4, 1, "rgba(0,0,0,0.10)");  // hem shadow
  }

  _bench() {
    const x = Math.round(this.cols * 0.92), y = 49;
    // Contact shadow.
    this._px(x, y + 7, 12, 1, "rgba(0,0,0,0.16)");
    // Backrest with two slats.
    this._px(x, y - 4, 12, 1, C.purpleLt);
    this._px(x, y - 2, 12, 1, C.purpleDk);
    // Seat.
    this._px(x, y, 12, 1, C.purpleLt);
    this._px(x, y + 1, 12, 1, C.purpleDk);
    // Legs + uprights (feet reach the ground plane).
    this._px(x + 1, y + 2, 1, 5, C.purpleDk);
    this._px(x + 10, y + 2, 1, 5, C.purpleDk);
    this._px(x, y - 4, 1, 4, C.purpleDk);
    this._px(x + 11, y - 4, 1, 4, C.purpleDk);
  }

  _tree(env) {
    const sway = Math.sin(env.t * 0.9) * 1 + (env.kick || 0) * 3;
    const bx = Math.round(this.cols * 0.84);
    // Canopy shadow pooling on the grass.
    this._px(bx - 9, 56, 22, 1, "rgba(0,0,0,0.14)");
    this._px(bx - 6, 57, 16, 1, "rgba(0,0,0,0.08)");
    // Trunk with root flare and bark line.
    this._px(bx - 1, 53, 6, 2, C.roofDark);
    this._px(bx, 34, 4, 21, C.roofDark);
    this._px(bx + 1, 34, 2, 21, C.purpleDk);
    this._px(bx + 2, 38, 1, 12, C.roofDark);
    const fx = bx + 2 + sway;
    // Foliage: dark under-layer, mid, highlight cap.
    this._disc(fx, 23, 13, C.leafDk);
    this._disc(fx, 22, 12, C.leaf);
    this._disc(fx - 7, 26, 8, C.leaf);
    this._disc(fx + 7, 26, 8, C.leaf);
    this._disc(fx, 18, 9, C.purpleLt);
    this._disc(fx - 3, 16, 4, "#b0a4f4");
    // Tiny blossom dots in the canopy.
    for (let i = 0; i < 6; i++) {
      const ax = fx - 9 + Math.floor(hash(i + 40) * 18);
      const ay = 16 + Math.floor(hash(i + 60) * 12);
      this._px(ax, ay, 1, 1, i % 2 ? C.flowerA : C.flowerC);
    }
    // Falling leaves drifting to the ground.
    for (let k = 0; k < 3; k++) {
      const cyc = ((env.t * 0.12) + k / 3) % 1;
      const lx = fx - 6 + k * 6 + Math.sin(cyc * 12 + k * 2) * 3;
      const ly = 26 + cyc * 30;
      if (ly < GROUND_Y + 4) this._px(lx, ly, 1, 1, k % 2 ? C.purpleLt : C.flowerA);
    }
    // Swing.
    const sw = Math.sin(env.t * 1.1 + 1) * 1.5 + (env.kick || 0) * 1.5;
    const sxTop = bx - 6;
    this._px(sxTop, 30, 1, 10, C.rope);
    this._px(sxTop + sw, 40, 6, 1, C.cream);
    this._px(sxTop + sw, 41, 6, 1, C.creamShade);
    this._px(sxTop + sw, 33, 1, 7, C.rope);
    this._px(sxTop + 5 + sw, 33, 1, 7, C.rope);
  }

  // ---- creatures ----------------------------------------------------------
  _person(env) {
    const base = this.cols * 0.19;
    const speed = 0.35 + (env.energy || 0) * 1.2;
    const phase = env.t * speed;
    const x = base + Math.sin(phase) * 10;
    const step = Math.sin(phase * 6) * (0.5 + (env.energy || 0));
    const bob = Math.abs(Math.sin(phase * 6)) * 0.5;
    const dir = Math.cos(phase) >= 0 ? 1 : -1;
    // Feet planted on the ground plane; body bobs above them.
    const feetY = 56;
    const y = feetY - 2 - bob;          // hip line
    // Contact shadow anchors him to the ground.
    this._px(x - 1, feetY + 1, 6, 1, "rgba(0,0,0,0.18)");
    // Legs stride from the hip down to the ground.
    this._px(x, y, 1, feetY - y + step, C.purpleDk);
    this._px(x + 3, y, 1, feetY - y - step, C.purpleDk);
    // Feet.
    this._px(x + (dir > 0 ? 0 : -1), feetY + step, 2, 1, C.roofDark);
    this._px(x + (dir > 0 ? 3 : 2), feetY - step, 2, 1, C.roofDark);
    // Torso with collar.
    this._px(x, y - 5, 4, 5, C.purple);
    this._px(x, y - 5, 4, 1, C.purpleLt);
    // Head, hair, face pixel.
    this._px(x + 1, y - 8, 3, 3, C.skin);
    this._px(x + 1, y - 9, 3, 1, C.roofDark);
    this._px(x + 1, y - 8, 1, 1, C.roofDark);      // hair fringe
    this._px(x + (dir > 0 ? 3 : 1), y - 7, 1, 1, "#2a2455");
    // Both arms, swinging opposite each other.
    this._px(x + (dir > 0 ? 4 : -1), y - 4 + step * 0.6, 1, 3, C.purple);
    this._px(x + (dir > 0 ? -1 : 4), y - 4 - step * 0.6, 1, 3, C.purple);
    // Hands.
    this._px(x + (dir > 0 ? 4 : -1), y - 1 + step * 0.6, 1, 1, C.skin);
    this._px(x + (dir > 0 ? -1 : 4), y - 1 - step * 0.6, 1, 1, C.skin);
  }

  _dog(env) {
    const energy = env.energy || 0;
    const speed = 0.5 + energy * 2.4;
    const phase = env.t * speed;
    const t = (Math.sin(phase) + 1) / 2;
    const x0 = this.cols * 0.52, x1 = this.cols * 0.72;
    const x = x0 + t * (x1 - x0);
    const dir = Math.cos(phase) >= 0 ? 1 : -1;
    const y = 51;
    const bob = Math.abs(Math.sin(phase * 8)) * (0.6 + energy);
    const yy = y - bob;
    // Contact shadow.
    this._px(x, y + 5, 9, 1, "rgba(0,0,0,0.18)");
    // Body with belly shade + collar.
    this._px(x, yy, 8, 3, C.dog);
    this._px(x + 1, yy + 2, 6, 1, C.dogEar);
    this._px(x + (dir > 0 ? 6 : 1), yy, 1, 3, C.flowerA);      // collar
    // Head, snout, eye, floppy ear.
    this._px(x + (dir > 0 ? 7 : 0), yy - 2, 3, 3, C.dog);
    this._px(x + (dir > 0 ? 10 : -1), yy - 1, 1, 1, C.dogEar); // snout
    this._px(x + (dir > 0 ? 9 : 0), yy - 1, 1, 1, "#1a1740");  // eye
    const earFlop = Math.sin(phase * 8) * 0.8;
    this._px(x + (dir > 0 ? 6 : 2), yy - 3 + earFlop, 2, 1, C.dogEar);
    // Wagging tail.
    const tail = Math.sin(phase * 10) * 1.5;
    this._px(x + (dir > 0 ? -2 : 8), yy - 1 + tail, 2, 1, C.dog);
    // Galloping legs (front + back pairs).
    const l = Math.sin(phase * 12) * 1.5;
    this._px(x + 1, yy + 3, 1, 2 + l, C.dogEar);
    this._px(x + 2, yy + 3, 1, 2 - l * 0.6, C.dogEar);
    this._px(x + 5, yy + 3, 1, 2 + l * 0.6, C.dogEar);
    this._px(x + 6, yy + 3, 1, 2 - l, C.dogEar);
    // The ball it chases (with its own shadow).
    const ballX = x + (dir > 0 ? 14 : -6);
    const ballBounce = Math.abs(Math.sin(phase * 6)) * 2 * (0.4 + energy);
    this._px(ballX, 56, 2, 1, "rgba(0,0,0,0.15)");
    this._px(ballX, 54 - ballBounce, 2, 2, C.flowerC);
  }

  _perchedBird(env, atX) {
    if (this._hopT == null) { this._hopT = 0; this._hopY = 0; }
    this._hopT -= 1 / 60;
    if (this._hopT <= 0) { this._hopT = 0.8 + Math.random() * 2.4; this._hopY = this._hopY === 0 ? -3 : 0; }
    const bob = Math.sin(env.t * 4) * 0.5;
    // Feet (y+2) rest on the clothesline post crossbar at y=30.
    const x = atX, y = 27.5 + this._hopY + bob * 0.5;
    this._px(x, y, 3, 2, C.bird);
    this._px(x + 2, y - 1, 2, 2, C.bird);
    this._px(x + 3, y - 1, 1, 1, "#2a2455");        // eye
    this._px(x + 4, y, 1, 1, C.flowerC);            // beak
    this._px(x - 1, y + 1, 1, 1, C.purpleLt);       // tail
    this._px(x + 1, y + 2, 1, 1, C.purpleDk);       // feet
  }

  _groundFlowers(env) {
    const C_ = this.cols;
    const n = Math.max(8, Math.floor(C_ / 26));
    const cols = [C.flowerA, C.flowerB, C.flowerC];
    for (let i = 0; i < n; i++) {
      const x = Math.round(((i + 0.5) / n) * C_) + ((i % 3) - 1) * 3;
      const y = 63 + ((i * 7) % 5);
      const wig = Math.sin(env.t * 3 + i) * 0.6 + (env.hat || 0) * 1.8;
      const col = cols[i % 3];
      this._px(x, y, 1, 3, C.leaf);
      this._px(x - 1, y + 1, 1, 1, C.leafDk);       // side leaf
      this._px(x - 1 + wig, y - 1, 3, 1, col);
      this._px(x + wig, y - 2, 1, 1, col);
      this._px(x + wig, y - 1, 1, 1, C.sunCore);    // flower centre
    }
  }

  _butterflies(env) {
    // Two butterflies looping around the flower beds.
    const anchors = [[this.cols * 0.28, 58], [this.cols * 0.62, 59]];
    for (let i = 0; i < anchors.length; i++) {
      const [ax, ay] = anchors[i];
      const x = ax + Math.sin(env.t * 1.3 + i * 3) * 7;
      const y = ay - 7 + Math.sin(env.t * 2.7 + i * 2) * 3 + Math.cos(env.t * 1.9 + i) * 2;
      const col = i % 2 ? C.flowerC : C.flowerA;
      const flap = Math.sin(env.t * 12 + i * 5) > 0;
      if (flap) {
        this._px(x - 1, y, 1, 1, col);
        this._px(x + 1, y, 1, 1, col);
      } else {
        this._px(x - 1, y - 1, 1, 1, col);
        this._px(x + 1, y - 1, 1, 1, col);
      }
      this._px(x, y, 1, 1, C.rope); // body
    }
  }
}
