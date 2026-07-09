// Tracks the set of selected notes and keeps each note's `selected` flag in sync
// (the renderer reads the flag directly, which is cheaper than a lookup per note).
export class Selection {
  constructor(store) {
    this.store = store;
    this.ids = new Set();
  }

  get size() { return this.ids.size; }
  has(id) { return this.ids.has(id); }
  values() { return [...this.ids].map((id) => this.store.get(id)).filter(Boolean); }

  clear() {
    for (const id of this.ids) { const n = this.store.get(id); if (n) n.selected = false; }
    this.ids.clear();
  }

  set(ids) {
    this.clear();
    for (const id of ids) this.add(id);
  }

  add(id) {
    const n = this.store.get(id);
    if (!n) return;
    n.selected = true;
    this.ids.add(id);
  }

  toggle(id) {
    if (this.ids.has(id)) {
      const n = this.store.get(id); if (n) n.selected = false;
      this.ids.delete(id);
    } else {
      this.add(id);
    }
  }

  // Drop ids that no longer exist (after deletions).
  prune() {
    for (const id of [...this.ids]) if (!this.store.get(id)) this.ids.delete(id);
  }
}
