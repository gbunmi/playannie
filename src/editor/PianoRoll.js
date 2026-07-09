import {
  MIN_MIDI, MAX_MIDI, PITCH_COUNT, KEYBOARD_W, TIMELINE_H, LAYOUT,
  BEATS_PER_BAR, PPQ, isBlackKey, midiToName,
} from "../config.js";
import { makeNote } from "./Notes.js";
import { Timeline } from "./Timeline.js";

const EDGE = 6;            // px hit-zone for resize handles
const DRAG_THRESHOLD = 3;  // px before a press becomes a drag
const SNAP = 1 / PPQ;      // grid snap in beats (16th notes)
const VELOCITY_H = 56;     // height of the velocity lane at the bottom
const STEM_HIT = 6;        // px hit-zone around a velocity stem

const snap = (b) => Math.round(b / SNAP) * SNAP;

// The piano roll editor. Everything is drawn on a single canvas for performance
// and pixel alignment; rendering is virtualized to the visible window so the
// editor stays smooth with thousands of notes. Logic (model mutation) is kept
// separate from rendering (draw* methods are pure functions of state).
export class PianoRoll {
  constructor(canvas, opts) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.store = opts.store;
    this.selection = opts.selection;
    this.colors = opts.colors;
    this.onPreview = opts.onPreview || (() => {});
    this.onSeek = opts.onSeek || (() => {});
    this.getPlayhead = opts.getPlayhead || (() => 0);
    this.timeline = new Timeline(this.colors);

    this.ppb = LAYOUT.ppb;
    this.rowH = LAYOUT.rowH;
    this.scrollX = 0;
    this.scrollY = 0;

    this.width = 0;
    this.height = 0;
    this.dpr = 1;

    this.hoverId = null;
    this.hoverPitch = null;       // pitch row under the cursor (for the hover highlight)
    this.previewPitch = null;
    this.playing = false;

    this.drag = null;               // active interaction descriptor
    this._pointers = new Map();     // pointerId -> {x,y} for pinch
    this._pinchBase = null;

    this._frame = null;
    this._dirty = true;

    this._bindEvents();
  }

  // ---- viewport math ----------------------------------------------------
  get gridW() { return this.width - KEYBOARD_W; }
  get gridH() { return this.height - TIMELINE_H - VELOCITY_H; }
  get laneTop() { return this.height - VELOCITY_H; }
  get contentBeats() {
    let far = BEATS_PER_BAR * 8;
    for (const n of this.store.all()) far = Math.max(far, n.start + n.duration);
    return far + BEATS_PER_BAR * 4;
  }
  get maxScrollX() { return Math.max(0, this.contentBeats * this.ppb - this.gridW); }
  get maxScrollY() { return Math.max(0, PITCH_COUNT * this.rowH - this.gridH); }

  beatToX(b) { return KEYBOARD_W + b * this.ppb - this.scrollX; }
  xToBeat(x) { return (x - KEYBOARD_W + this.scrollX) / this.ppb; }
  pitchToY(m) { return TIMELINE_H + (MAX_MIDI - m) * this.rowH - this.scrollY; }
  yToPitch(y) { return MAX_MIDI - Math.floor((y - TIMELINE_H + this.scrollY) / this.rowH); }

  _view() {
    return {
      width: this.width, height: this.height, ppb: this.ppb, rowH: this.rowH,
      scrollX: this.scrollX, scrollY: this.scrollY,
      beatToX: (b) => this.beatToX(b), xToBeat: (x) => this.xToBeat(x),
    };
  }

  // ---- lifecycle --------------------------------------------------------
  resize() {
    const r = this.canvas.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return; // not laid out yet
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = r.width;
    this.height = r.height;
    this.canvas.width = Math.round(r.width * this.dpr);
    this.canvas.height = Math.round(r.height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this._clampScroll();
    // Redraw synchronously: setting canvas.width above cleared the bitmap, so
    // rendering on the next frame would briefly show a blank region on resize.
    this.render();
  }

  // Center the view vertically on a target pitch (defaults to E4).
  centerVertically(midi = 64) {
    this.scrollY = (MAX_MIDI - midi) * this.rowH - this.gridH / 2;
    this._clampScroll();
    this.invalidate();
  }

  setPlaying(p) { this.playing = p; this.invalidate(); }

  invalidate() {
    this._dirty = true;
    if (this._frame == null) this._frame = requestAnimationFrame(() => this._loop());
  }

  _loop() {
    this._frame = null;
    this._followPlayhead();
    this.render();
    // Keep animating while transport runs (smooth playhead) or a drag is live.
    if (this.playing || this.drag) this.invalidate();
    else this._dirty = false;
  }

  // Auto-scroll: page the view when the playhead runs off the visible grid.
  _followPlayhead() {
    if (!this.playing || this.drag) return;
    const ph = this.getPlayhead();
    const phX = this.beatToX(ph);
    if (phX > this.width - 6 || phX < KEYBOARD_W) {
      const margin = Math.min(this.gridW * 0.08, 48);
      this.scrollX = ph * this.ppb - margin;
      this._clampScroll();
    }
  }

  _clampScroll() {
    this.scrollX = Math.max(0, Math.min(this.scrollX, this.maxScrollX));
    this.scrollY = Math.max(0, Math.min(this.scrollY, this.maxScrollY));
  }

  // ---- rendering --------------------------------------------------------
  render() {
    const ctx = this.ctx;
    const c = this.colors;
    ctx.clearRect(0, 0, this.width, this.height);

    this._drawRows(ctx, c);
    this._drawHoverRow(ctx, c);
    this._drawGridLines(ctx, c);
    this._drawNotes(ctx, c);
    this._drawVelocityLane(ctx, c);
    this._drawKeyboard(ctx, c);
    this.timeline.draw(ctx, this._view(), this.getPlayhead());
    if (this.drag && this.drag.mode === "box") this._drawSelectionBox(ctx, c);
  }

  _visiblePitchRange() {
    const top = Math.max(MIN_MIDI, this.yToPitch(this.laneTop));
    const bot = Math.min(MAX_MIDI, this.yToPitch(TIMELINE_H));
    return [top, bot];
  }

  _drawRows(ctx, c) {
    ctx.fillStyle = c.bg1;
    ctx.fillRect(KEYBOARD_W, TIMELINE_H, this.gridW, this.gridH);
    const [lo, hi] = this._visiblePitchRange();
    for (let m = lo; m <= hi; m++) {
      const y = this.pitchToY(m);
      ctx.fillStyle = isBlackKey(m) ? c.rowBlack : c.rowWhite;
      ctx.fillRect(KEYBOARD_W, y, this.gridW, this.rowH);
      // Subtle octave separator on every C.
      if (m % 12 === 0) {
        ctx.strokeStyle = c.gridBar;
        ctx.beginPath();
        ctx.moveTo(KEYBOARD_W, Math.round(y) + 0.5);
        ctx.lineTo(this.width, Math.round(y) + 0.5);
        ctx.stroke();
      }
    }
  }

  _drawHoverRow(ctx) {
    if (this.hoverPitch == null || this.drag) return;
    const y = this.pitchToY(this.hoverPitch);
    const top = Math.max(TIMELINE_H, y);
    const bottom = Math.min(this.laneTop, y + this.rowH);
    if (bottom <= top) return;
    ctx.fillStyle = "rgba(0,0,0,0.05)"; // faint grey tint
    ctx.fillRect(KEYBOARD_W, top, this.gridW, bottom - top);
  }

  _drawGridLines(ctx, c) {
    const first = Math.max(0, Math.floor(this.xToBeat(KEYBOARD_W)));
    const last = Math.ceil(this.xToBeat(this.width));
    // Sub-beat lines only when zoomed in enough to be legible.
    const showSub = this.ppb > 46;

    for (let beat = first; beat <= last; beat++) {
      if (showSub) {
        for (let s = 1; s < PPQ; s++) {
          const x = this.beatToX(beat + s / PPQ);
          if (x < KEYBOARD_W) continue;
          ctx.strokeStyle = c.gridSub;
          ctx.beginPath();
          ctx.moveTo(Math.round(x) + 0.5, TIMELINE_H);
          ctx.lineTo(Math.round(x) + 0.5, this.laneTop);
          ctx.stroke();
        }
      }
      const x = this.beatToX(beat);
      if (x < KEYBOARD_W) continue;
      const isBar = beat % BEATS_PER_BAR === 0;
      ctx.strokeStyle = isBar ? c.gridBar : c.gridLine;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.round(x) + 0.5, TIMELINE_H);
      ctx.lineTo(Math.round(x) + 0.5, this.laneTop);
      ctx.stroke();
    }
  }

  _drawNotes(ctx, c) {
    const startBeat = this.xToBeat(KEYBOARD_W);
    const endBeat = this.xToBeat(this.width);
    const ph = this.getPlayhead();

    ctx.save();
    ctx.beginPath();
    ctx.rect(KEYBOARD_W, TIMELINE_H, this.gridW, this.gridH);
    ctx.clip();

    for (const n of this.store.inVisibleRange(startBeat, endBeat)) {
      const x = this.beatToX(n.start);
      const w = Math.max(2, n.duration * this.ppb);
      const y = this.pitchToY(n.pitch) + 1;
      const h = this.rowH - 2;
      if (y + h < TIMELINE_H || y > this.height) continue;

      const playingNow = this.playing && ph >= n.start && ph < n.start + n.duration;
      let fill = c.note, edge = c.noteEdge;
      if (n.selected) { fill = c.noteSel; edge = c.noteSelEdge; }
      else if (playingNow) { fill = c.noteHover; edge = c.noteSelEdge; }
      else if (n.id === this.hoverId) { fill = c.noteHover; }

      // Straight, square-edged note blocks; opacity tracks velocity.
      const px = Math.round(x), py = Math.round(y);
      const pw = Math.round(w), ph2 = Math.round(h);
      ctx.globalAlpha = 0.4 + 0.6 * n.velocity;
      ctx.fillStyle = fill;
      ctx.fillRect(px, py, pw, ph2);
      ctx.lineWidth = 1;
      ctx.strokeStyle = edge;
      ctx.strokeRect(px + 0.5, py + 0.5, pw - 1, ph2 - 1);
      ctx.globalAlpha = 1;

      // Velocity hint: a brighter cap on the left edge.
      if (pw > 6) {
        ctx.fillStyle = "rgba(255,255,255,0.14)";
        ctx.fillRect(px, py, Math.min(4, pw), ph2);
      }
    }
    ctx.restore();
  }

  // ---- velocity lane ------------------------------------------------------
  _drawVelocityLane(ctx, c) {
    const top = this.laneTop;
    ctx.fillStyle = c.bg2;
    ctx.fillRect(0, top, this.width, VELOCITY_H);
    ctx.strokeStyle = c.gridBar;
    ctx.beginPath();
    ctx.moveTo(0, Math.round(top) + 0.5);
    ctx.lineTo(this.width, Math.round(top) + 0.5);
    ctx.stroke();

    const startBeat = this.xToBeat(KEYBOARD_W);
    const endBeat = this.xToBeat(this.width);
    const usable = VELOCITY_H - 10;

    ctx.save();
    ctx.beginPath();
    ctx.rect(KEYBOARD_W, top, this.gridW, VELOCITY_H);
    ctx.clip();
    for (const n of this.store.inVisibleRange(startBeat, endBeat)) {
      const x = Math.round(this.beatToX(n.start));
      const h = Math.max(2, Math.round(n.velocity * usable));
      const y = top + VELOCITY_H - 4 - h;
      ctx.fillStyle = n.selected ? c.noteSel : c.note;
      ctx.globalAlpha = n.selected ? 1 : 0.75;
      ctx.fillRect(x, y, 3, h);        // stem
      ctx.fillRect(x - 1, y, 5, 3);    // cap
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  // Nearest velocity stem to an x position (for lane dragging).
  _velocityTargetAt(x) {
    const startBeat = this.xToBeat(KEYBOARD_W) ;
    const endBeat = this.xToBeat(this.width);
    let best = null, bestDist = STEM_HIT;
    for (const n of this.store.inVisibleRange(startBeat - 1, endBeat)) {
      const d = Math.abs(this.beatToX(n.start) + 1.5 - x);
      if (d < bestDist || (d === bestDist && n.selected)) { best = n; bestDist = d; }
    }
    return best;
  }

  _laneYToVelocity(y) {
    const usable = VELOCITY_H - 10;
    const v = (this.laneTop + VELOCITY_H - 4 - y) / usable;
    return Math.min(1, Math.max(0.02, v));
  }

  _drawKeyboard(ctx, c) {
    const [lo, hi] = this._visiblePitchRange();
    const ph = this.getPlayhead();

    // Which pitches are currently sounding (for key highlight during playback).
    const active = new Set();
    if (this.playing) {
      for (const n of this.store.inVisibleRange(ph, ph + 0.001)) {
        if (ph >= n.start && ph < n.start + n.duration) active.add(n.pitch);
      }
    }
    if (this.previewPitch != null) active.add(this.previewPitch);

    // White key surface across the whole gutter, so black keys overlay white
    // (no grey gutter showing beside them, which looked like a drop shadow).
    ctx.fillStyle = c.keyWhite;
    ctx.fillRect(0, TIMELINE_H, KEYBOARD_W, this.gridH);

    ctx.textBaseline = "middle";
    ctx.font = "600 9px " + c.font;

    const blackW = Math.round(KEYBOARD_W * 0.62);
    for (let m = lo; m <= hi; m++) {
      const y = this.pitchToY(m);
      const black = isBlackKey(m);
      const lit = active.has(m);
      if (black) {
        // Black tab sits on top of the white surface.
        ctx.fillStyle = lit ? c.keyBlackLit : c.keyBlack;
        ctx.fillRect(0, y, blackW, this.rowH);
      } else {
        if (lit) { ctx.fillStyle = c.keyWhiteLit; ctx.fillRect(0, y, KEYBOARD_W, this.rowH); }
        // Only the real white-key seams (B|C and E|F); every other pair is
        // already divided by a black key.
        const pc = ((m % 12) + 12) % 12;
        if (pc === 0 || pc === 5) {
          ctx.strokeStyle = "rgba(0,0,0,0.22)";
          ctx.beginPath();
          ctx.moveTo(0, Math.round(y + this.rowH) + 0.5);
          ctx.lineTo(KEYBOARD_W, Math.round(y + this.rowH) + 0.5);
          ctx.stroke();
        }
        // Label C notes.
        if (pc === 0 && this.rowH >= 11) {
          ctx.fillStyle = "#3a3f4b";
          ctx.fillText(midiToName(m), KEYBOARD_W - 22, y + this.rowH / 2);
        }
      }
    }
    // Highlight the key for the hovered row (faint grey).
    if (this.hoverPitch != null && !this.drag) {
      const hy = this.pitchToY(this.hoverPitch);
      if (hy >= TIMELINE_H && hy < this.laneTop) {
        ctx.fillStyle = "rgba(0,0,0,0.14)";
        ctx.fillRect(0, hy, isBlackKey(this.hoverPitch) ? blackW : KEYBOARD_W, this.rowH);
      }
    }
    // Right border of the keyboard.
    ctx.strokeStyle = "rgba(0,0,0,0.14)";
    ctx.beginPath();
    ctx.moveTo(KEYBOARD_W + 0.5, TIMELINE_H);
    ctx.lineTo(KEYBOARD_W + 0.5, this.height);
    ctx.stroke();
  }

  _drawSelectionBox(ctx, c) {
    const { x0, y0, x1, y1 } = this.drag;
    const x = Math.min(x0, x1), y = Math.min(y0, y1);
    const w = Math.abs(x1 - x0), h = Math.abs(y1 - y0);
    ctx.fillStyle = "rgba(99,230,163,0.12)";
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = c.selBox;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(x + 0.5, y + 0.5, w, h);
    ctx.setLineDash([]);
  }

  // ---- hit testing ------------------------------------------------------
  _noteAt(x, y) {
    let hit = null;
    for (const n of this.store.all()) {
      const nx = this.beatToX(n.start);
      const nw = Math.max(2, n.duration * this.ppb);
      const ny = this.pitchToY(n.pitch) + 1;
      const nh = this.rowH - 2;
      if (x >= nx && x <= nx + nw && y >= ny && y <= ny + nh) hit = n; // last = topmost
    }
    return hit;
  }

  _edgeZone(note, x) {
    const nx = this.beatToX(note.start);
    const nw = Math.max(2, note.duration * this.ppb);
    if (nw < 3 * EDGE) return null; // too small to grab an edge
    if (x <= nx + EDGE) return "l";
    if (x >= nx + nw - EDGE) return "r";
    return null;
  }

  _localPos(e) {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  // ---- events -----------------------------------------------------------
  _bindEvents() {
    const cv = this.canvas;
    cv.addEventListener("pointerdown", (e) => this._onDown(e));
    cv.addEventListener("pointermove", (e) => this._onMove(e));
    window.addEventListener("pointerup", (e) => this._onUp(e));
    cv.addEventListener("pointerleave", () => this._clearHover());
    cv.addEventListener("wheel", (e) => this._onWheel(e), { passive: false });
    cv.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  _clearHover() {
    if (this.hoverPitch !== null || this.hoverId !== null) {
      this.hoverPitch = null; this.hoverId = null; this.invalidate();
    }
  }

  _inGrid(x, y) { return x > KEYBOARD_W && y > TIMELINE_H && y < this.laneTop; }

  _onDown(e) {
    const { x, y } = this._localPos(e);

    // Right-click removes the note under the cursor.
    if (e.button === 2) {
      if (this._inGrid(x, y)) {
        const note = this._noteAt(x, y);
        if (note) { this.store.remove(note.id); this.selection.prune(); this.invalidate(); }
      }
      return;
    }
    if (e.button !== 0 && e.pointerType === "mouse") return; // ignore middle button

    this.canvas.setPointerCapture?.(e.pointerId);
    this._pointers.set(e.pointerId, { x, y });
    if (this._pointers.size === 2) { this._beginPinch(); return; }

    // Timeline -> seek.
    if (y < TIMELINE_H && x > KEYBOARD_W) {
      const beat = Math.max(0, snap(this.xToBeat(x)));
      this.onSeek(beat);
      this.drag = { mode: "seek" };
      this.invalidate();
      return;
    }
    // Keyboard -> preview.
    if (x < KEYBOARD_W && y > TIMELINE_H && y < this.laneTop) {
      const pitch = this.yToPitch(y);
      this.previewPitch = pitch;
      this.onPreview(pitch);
      this.drag = { mode: "key", pitch };
      this.invalidate();
      return;
    }
    // Velocity lane -> tweak stems.
    if (y >= this.laneTop && x > KEYBOARD_W) {
      const target = this._velocityTargetAt(x);
      if (target) {
        // Dragging a selected stem edits the whole selection; otherwise just it.
        const targets = target.selected && this.selection.size > 1
          ? this.selection.values() : [target];
        const v = this._laneYToVelocity(y);
        for (const n of targets) n.velocity = v;
        this.store.touched();
        this.drag = { mode: "velocity", targets };
        this.invalidate();
      }
      return;
    }
    if (x < KEYBOARD_W || y < TIMELINE_H) return;

    const note = this._noteAt(x, y);
    if (note) {
      const edge = this._edgeZone(note, x);
      // Selection handling.
      if (e.shiftKey) {
        this.selection.toggle(note.id);
      } else if (!note.selected) {
        this.selection.set([note.id]);
      }
      const origins = this.selection.values().map((n) => ({
        n, start: n.start, duration: n.duration, pitch: n.pitch,
      }));
      this.drag = {
        mode: edge ? "resize" : "move",
        edge, ref: note, startX: x, startY: y, moved: false, origins,
      };
    } else if (e.shiftKey) {
      // Shift + drag on empty -> box select.
      this.drag = { mode: "box", x0: x, y0: y, x1: x, y1: y, additive: true,
        base: new Set(this.selection.ids) };
    } else {
      // Empty click -> create a note; drag right sets its length.
      const pitch = this.yToPitch(y);
      const start = Math.max(0, snap(this.xToBeat(x)));
      const note = makeNote(pitch, start, 1);
      this.store.add(note);
      this.selection.set([note.id]);
      this.onPreview(pitch);
      this.drag = {
        mode: "resize", edge: "r", ref: note, startX: x, startY: y, moved: false,
        origins: [{ n: note, start: note.start, duration: note.duration, pitch: note.pitch }],
      };
    }
    this.invalidate();
  }

  _onMove(e) {
    const pos = this._localPos(e);
    if (this._pointers.has(e.pointerId)) this._pointers.set(e.pointerId, pos);
    if (this._pinchBase && this._pointers.size === 2) { this._updatePinch(); return; }

    const { x, y } = pos;

    if (!this.drag) { this._updateHover(x, y); return; }

    switch (this.drag.mode) {
      case "seek":
        this.onSeek(Math.max(0, snap(this.xToBeat(x)))); break;
      case "key": {
        const p = this.yToPitch(y);
        if (x < KEYBOARD_W && p !== this.drag.pitch && p >= MIN_MIDI && p <= MAX_MIDI) {
          this.drag.pitch = p; this.previewPitch = p; this.onPreview(p);
        }
        break;
      }
      case "move": this._doMove(x, y); break;
      case "resize": this._doResize(x); break;
      case "velocity": {
        const v = this._laneYToVelocity(y);
        for (const n of this.drag.targets) n.velocity = v;
        this.store.touched();
        break;
      }
      case "box":
        this.drag.x1 = x; this.drag.y1 = y; this._applyBox(); break;
    }
    this.invalidate();
  }

  _onUp(e) {
    this._pointers.delete(e.pointerId);
    if (this._pointers.size < 2) this._pinchBase = null;
    if (!this.drag) return;
    if (this.drag.mode === "key") this.previewPitch = null;
    if (this.drag.mode === "move" || this.drag.mode === "resize") this.store.touched();
    this.drag = null;
    this.invalidate();
  }

  _updateHover(x, y) {
    let cursor = "default";
    // Highlight the pitch row under the cursor whenever we're over the grid.
    const inGrid = this._inGrid(x, y);
    const hp = inGrid ? this.yToPitch(y) : null;
    if (hp !== this.hoverPitch) { this.hoverPitch = hp; this.invalidate(); }

    if (y >= this.laneTop && x > KEYBOARD_W) {
      cursor = this._velocityTargetAt(x) ? "ns-resize" : "default";
    }
    else if (x < KEYBOARD_W && y > TIMELINE_H) cursor = "pointer";
    else if (y < TIMELINE_H && x > KEYBOARD_W) cursor = "text";
    else {
      const note = this._noteAt(x, y);
      const id = note ? note.id : null;
      if (id !== this.hoverId) { this.hoverId = id; this.invalidate(); }
      if (note) {
        const edge = this._edgeZone(note, x);
        cursor = edge ? "ew-resize" : "move";
      }
    }
    if (this.canvas.style.cursor !== cursor) this.canvas.style.cursor = cursor;
  }

  _doMove(x, y) {
    const d = this.drag;
    d.moved = d.moved || Math.abs(x - d.startX) > DRAG_THRESHOLD || Math.abs(y - d.startY) > DRAG_THRESHOLD;
    const dBeat = snap(this.xToBeat(x) - this.xToBeat(d.startX));
    const dPitch = Math.round((this.yToPitch(y)) - (this.yToPitch(d.startY)));
    for (const o of d.origins) {
      o.n.start = Math.max(0, snap(o.start) + dBeat);
      o.n.pitch = Math.min(MAX_MIDI, Math.max(MIN_MIDI, o.pitch + dPitch));
    }
    this.store.touched();
  }

  _doResize(x) {
    const d = this.drag;
    const dBeat = snap(this.xToBeat(x) - this.xToBeat(d.startX));
    for (const o of d.origins) {
      if (d.edge === "r") {
        o.n.duration = Math.max(SNAP, o.duration + dBeat);
      } else {
        const newStart = Math.max(0, snap(o.start) + dBeat);
        const delta = newStart - o.start;
        const newDur = o.duration - delta;
        if (newDur >= SNAP) { o.n.start = newStart; o.n.duration = newDur; }
      }
    }
    this.store.touched();
  }

  _applyBox() {
    const d = this.drag;
    const x0 = Math.min(d.x0, d.x1), x1 = Math.max(d.x0, d.x1);
    const y0 = Math.min(d.y0, d.y1), y1 = Math.max(d.y0, d.y1);
    const b0 = this.xToBeat(x0), b1 = this.xToBeat(x1);
    const p0 = this.yToPitch(y1), p1 = this.yToPitch(y0); // y inverted
    const ids = new Set(d.additive ? d.base : []);
    for (const n of this.store.all()) {
      const hit = n.start < b1 && n.start + n.duration > b0 && n.pitch >= p0 && n.pitch <= p1;
      if (hit) ids.add(n.id);
    }
    this.selection.set([...ids]);
  }

  _onWheel(e) {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      const { x, y } = this._localPos(e);
      if (e.shiftKey) this._zoomY(-e.deltaY, y);
      else this._zoomX(-e.deltaY, x);
    } else {
      // Trackpads deliver horizontal deltas; support both axes.
      this.scrollX += (e.shiftKey ? e.deltaY : e.deltaX);
      this.scrollY += e.shiftKey ? 0 : e.deltaY;
      this._clampScroll();
    }
    this.invalidate();
  }

  _zoomX(dir, anchorX) {
    const beatAtAnchor = this.xToBeat(anchorX);
    const factor = dir > 0 ? 1.12 : 1 / 1.12;
    this.ppb = Math.max(LAYOUT.ppbMin, Math.min(LAYOUT.ppbMax, this.ppb * factor));
    this.scrollX = beatAtAnchor * this.ppb - (anchorX - KEYBOARD_W);
    this._clampScroll();
  }

  _zoomY(dir, anchorY) {
    const pitchAtAnchor = (anchorY - TIMELINE_H + this.scrollY) / this.rowH;
    const factor = dir > 0 ? 1.1 : 1 / 1.1;
    this.rowH = Math.max(LAYOUT.rowHMin, Math.min(LAYOUT.rowHMax, this.rowH * factor));
    this.scrollY = pitchAtAnchor * this.rowH - (anchorY - TIMELINE_H);
    this._clampScroll();
  }

  // ---- pinch zoom (touch) ----------------------------------------------
  _beginPinch() {
    const pts = [...this._pointers.values()];
    this._pinchBase = {
      dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y),
      cx: (pts[0].x + pts[1].x) / 2,
      cy: (pts[0].y + pts[1].y) / 2,
      ppb: this.ppb, rowH: this.rowH,
    };
    this.drag = null;
  }

  _updatePinch() {
    const pts = [...this._pointers.values()];
    const dx = pts[0].x - pts[1].x, dy = pts[0].y - pts[1].y;
    const dist = Math.hypot(dx, dy);
    const base = this._pinchBase;
    const scale = dist / (base.dist || 1);
    // Horizontal vs vertical pinch based on gesture orientation.
    if (Math.abs(dx) >= Math.abs(dy)) {
      const beatAtAnchor = (base.cx - KEYBOARD_W + this.scrollX) / this.ppb;
      this.ppb = Math.max(LAYOUT.ppbMin, Math.min(LAYOUT.ppbMax, base.ppb * scale));
      this.scrollX = beatAtAnchor * this.ppb - (base.cx - KEYBOARD_W);
    } else {
      const pitchAtAnchor = (base.cy - TIMELINE_H + this.scrollY) / this.rowH;
      this.rowH = Math.max(LAYOUT.rowHMin, Math.min(LAYOUT.rowHMax, base.rowH * scale));
      this.scrollY = pitchAtAnchor * this.rowH - (base.cy - TIMELINE_H);
    }
    this._clampScroll();
    this.invalidate();
  }

  // ---- keyboard commands (called by main) -------------------------------
  deleteSelection() {
    if (!this.selection.size) return;
    this.store.removeMany([...this.selection.ids]);
    this.selection.ids.clear();
    this.invalidate();
  }
  selectAll() {
    this.selection.set([...this.store.all()].map((n) => n.id));
    this.invalidate();
  }
}
