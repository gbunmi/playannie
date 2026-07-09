import { Emitter, BEATS_PER_BAR } from "../config.js";

// Look-ahead transport. Converts the note model (positions in beats) into
// precisely-timed Web Audio events, tracks the playhead, and emits musical
// events ("noteon") that the visualizer reacts to.
//
// Classic pattern: a coarse setInterval wakes us up; each wake we schedule every
// note whose onset falls inside the next `lookahead` window using the accurate
// audio clock, so timing never depends on setInterval jitter.
export class Scheduler extends Emitter {
  constructor(audio, notes) {
    super();
    this.audio = audio;
    this.notes = notes;

    this.tempo = 110;               // BPM
    this.isPlaying = false;
    this.loop = false;
    this.metronome = false;
    this.loopStart = 0;             // beats
    this.loopEnd = BEATS_PER_BAR * 4;

    this.positionBeats = 0;         // logical playhead
    this._startAudioTime = 0;       // audio-clock time that maps to _startBeat
    this._startBeat = 0;
    this._scheduledUntil = 0;       // beats already scheduled
    this._timer = null;

    this.lookahead = 0.1;           // seconds scheduled ahead
    this.interval = 25;             // ms between scheduler wakeups
  }

  get secondsPerBeat() { return 60 / this.tempo; }

  // Interpolated playhead from the audio clock — smooth at any frame rate.
  livePosition() {
    if (!this.isPlaying) return this.positionBeats;
    let p = this._startBeat + (this.audio.currentTime - this._startAudioTime) / this.secondsPerBeat;
    if (this.loop && p >= this.loopEnd) {
      const span = this.loopEnd - this.loopStart;
      if (span > 0) p = this.loopStart + ((p - this.loopStart) % span);
    }
    return Math.max(0, p);
  }

  setTempo(bpm) {
    bpm = Math.min(300, Math.max(30, Math.round(bpm)));
    if (this.isPlaying) {
      // Re-anchor so the current beat stays put across the tempo change.
      this._startBeat = this.positionBeats;
      this._startAudioTime = this.audio.currentTime;
    }
    this.tempo = bpm;
    this.emit("tempo", bpm);
  }

  setLoop(on) { this.loop = on; this.emit("loop", on); }
  setMetronome(on) { this.metronome = on; this.emit("metronome", on); }
  setLoopRegion(start, end) { this.loopStart = start; this.loopEnd = end; }

  play() {
    if (this.isPlaying) return;
    this.audio.ensure();
    this.isPlaying = true;
    this._startBeat = this.positionBeats;
    this._startAudioTime = this.audio.currentTime + 0.06;
    this._scheduledUntil = this.positionBeats;
    this._timer = setInterval(() => this._tick(), this.interval);
    this.emit("state", "play");
  }

  pause() {
    if (!this.isPlaying) return;
    this.isPlaying = false;
    clearInterval(this._timer);
    this._timer = null;
    this.audio.stopAll();
    this.emit("state", "pause");
  }

  stop() {
    this.pause();
    this.seek(this.loop ? this.loopStart : 0);
    this.emit("state", "stop");
  }

  seek(beats) {
    this.positionBeats = Math.max(0, beats);
    if (this.isPlaying) {
      this._startBeat = this.positionBeats;
      this._startAudioTime = this.audio.currentTime + 0.03;
      this._scheduledUntil = this.positionBeats;
    }
    this.emit("position", this.positionBeats);
  }

  // Convert a beat position to an absolute audio-clock time.
  _beatToTime(beat) {
    return this._startAudioTime + (beat - this._startBeat) * this.secondsPerBeat;
  }

  _tick() {
    const now = this.audio.currentTime;
    // Advance logical playhead from the audio clock (smooth + accurate).
    this.positionBeats = this._startBeat + (now - this._startAudioTime) / this.secondsPerBeat;

    // Handle loop wrap.
    if (this.loop && this.positionBeats >= this.loopEnd) {
      this.seek(this.loopStart);
    }

    const horizonTime = now + this.lookahead;
    const horizonBeat = this._startBeat + (horizonTime - this._startAudioTime) / this.secondsPerBeat;

    const from = this._scheduledUntil;
    let to = horizonBeat;
    if (this.loop && to > this.loopEnd) to = this.loopEnd; // don't schedule past the loop point

    for (const note of this.notes.inOnsetRange(from, to)) {
      const when = this._beatToTime(note.start);
      const dur = note.duration * this.secondsPerBeat;
      this.audio.triggerVoice(note.pitch, when, dur, note.velocity);
      // Tell the visualizer at the moment the note actually sounds.
      const delay = Math.max(0, (when - now) * 1000);
      setTimeout(() => this.emit("noteon", note), delay);
    }
    // Metronome: a click on every beat, accented at bar starts.
    if (this.metronome) {
      for (let b = Math.ceil(from); b < to; b++) {
        this.audio.metronomeClick(this._beatToTime(b), b % BEATS_PER_BAR === 0);
      }
    }
    this._scheduledUntil = to;

    this.emit("position", this.positionBeats);
  }
}
