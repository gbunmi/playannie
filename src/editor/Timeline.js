import { BEATS_PER_BAR, TIMELINE_H, KEYBOARD_W } from "../config.js";

// Minimal top strip + playhead. No numbered ruler (OP-1-style): just faint bar
// ticks and the playhead. Stateless — draws from the shared viewport `view`.
export class Timeline {
  constructor(colors) { this.c = colors; }

  draw(ctx, view, playheadBeat) {
    const { width, beatToX } = view;
    const c = this.c;

    // Flat strip (including the keyboard corner).
    ctx.fillStyle = c.bg2;
    ctx.fillRect(0, 0, width, TIMELINE_H);

    // Faint tick under each bar line — orientation only, no numbers.
    const firstBeat = Math.max(0, Math.floor(view.xToBeat(KEYBOARD_W)));
    const lastBeat = Math.ceil(view.xToBeat(width)) + 1;
    ctx.fillStyle = c.gridBar;
    for (let beat = firstBeat; beat <= lastBeat; beat++) {
      if (beat % BEATS_PER_BAR !== 0) continue;
      const x = beatToX(beat);
      if (x < KEYBOARD_W - 1 || x > width) continue;
      ctx.fillRect(Math.round(x), TIMELINE_H - 4, 1, 3);
    }

    this._drawPlayhead(ctx, view, playheadBeat);
  }

  _drawPlayhead(ctx, view, beat) {
    const x = view.beatToX(beat);
    if (x < KEYBOARD_W - 1 || x > view.width) return;
    const c = this.c;

    ctx.save();
    // Clip so the line never draws over the keyboard gutter.
    ctx.beginPath();
    ctx.rect(KEYBOARD_W, 0, view.width - KEYBOARD_W, view.height);
    ctx.clip();

    ctx.strokeStyle = c.playhead;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x, TIMELINE_H);
    ctx.lineTo(x, view.height);
    ctx.stroke();

    // Small playhead marker.
    ctx.fillStyle = c.playhead;
    ctx.beginPath();
    ctx.moveTo(x - 4, 2);
    ctx.lineTo(x + 4, 2);
    ctx.lineTo(x, 9);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}
