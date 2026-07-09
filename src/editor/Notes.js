import { Emitter } from "../config.js";

let _id = 1;

// A single note. Positions are in beats; pitch is a MIDI number.
export function makeNote(pitch, start, duration, velocity = 0.85) {
  return { id: _id++, pitch, start, duration, velocity, selected: false };
}

// Owns all notes. Rendering and scheduling both read from here, but only the
// editor mutates it. Keeps a lazily-sorted view (by onset) so the scheduler's
// per-tick range query stays cheap even with thousands of notes.
export class NoteStore extends Emitter {
  constructor() {
    super();
    this._notes = new Map();   // id -> note
    this._sorted = null;       // cached array sorted by start
  }

  get size() { return this._notes.size; }
  all() { return this._notes.values(); }
  get(id) { return this._notes.get(id); }

  _invalidate() { this._sorted = null; this.emit("change"); }
  _ordered() {
    if (!this._sorted) {
      this._sorted = [...this._notes.values()].sort((a, b) => a.start - b.start);
    }
    return this._sorted;
  }

  add(note) { this._notes.set(note.id, note); this._invalidate(); return note; }
  remove(id) { if (this._notes.delete(id)) this._invalidate(); }
  removeMany(ids) {
    let changed = false;
    for (const id of ids) changed = this._notes.delete(id) || changed;
    if (changed) this._invalidate();
  }

  // Call after mutating note positions in place, so caches update.
  touched() { this._invalidate(); }

  clear() { this._notes.clear(); this._invalidate(); }

  // Notes whose onset lies in [from, to). Uses binary search on the sorted view.
  *inOnsetRange(from, to) {
    const arr = this._ordered();
    let lo = 0, hi = arr.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m].start < from) lo = m + 1; else hi = m; }
    for (let i = lo; i < arr.length && arr[i].start < to; i++) yield arr[i];
  }

  // Notes intersecting a visible time window, for virtualized rendering.
  *inVisibleRange(startBeat, endBeat) {
    for (const n of this._notes.values()) {
      if (n.start < endBeat && n.start + n.duration > startBeat) yield n;
    }
  }

  toJSON() {
    return { notes: [...this._notes.values()].map(({ selected, ...n }) => n) };
  }
  loadJSON(data) {
    this.clear();
    for (const n of data.notes || []) {
      const note = makeNote(n.pitch, n.start, n.duration, n.velocity);
      this._notes.set(note.id, note);
    }
    this._invalidate();
  }
}
