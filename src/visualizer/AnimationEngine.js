// Drives the PixelScene every frame with a calm, self-contained ambient loop.
// The scene does not react to the music — all motion comes from elapsed time
// (clouds drift, smoke rises, the dog trots, leaves fall) whether or not
// playback is running.
export class AnimationEngine {
  constructor(scene, audio) {
    this.scene = scene;
    this.audio = audio;   // kept for future use; not read for animation
    this._raf = null;
    this._t0 = performance.now();
  }

  // Transport state no longer affects the scene; kept so callers stay simple.
  setPlaying() {}

  // Swap the active scene (both scenes share the canvas). The caller sizes it.
  setScene(scene) {
    this.scene = scene;
    if (this._lastNow != null) this._update(this._lastNow);
  }

  start() {
    this._update(performance.now()); // paint one frame immediately (rAF may be throttled)
    const tick = (now) => {
      this._raf = requestAnimationFrame(tick);
      this._update(now);
    };
    this._raf = requestAnimationFrame(tick);
  }

  stop() { if (this._raf) cancelAnimationFrame(this._raf); this._raf = null; }

  _update(now) {
    this._lastNow = now;
    const t = (now - this._t0) / 1000;
    this.scene.render({
      t,
      amp: 0,
      energy: 0,
      kick: 0,
      hat: 0,
      sunPulse: 0,
      windowGlow: 0,
      shake: 0,
    });
  }
}
