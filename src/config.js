// Central configuration and shared musical constants.
// Keeping these in one place makes future extension (tracks, quantize, etc.) simpler.

export const PPQ = 4;               // grid subdivisions per beat used for snapping (16th notes)
export const BEATS_PER_BAR = 4;     // 4/4 time
export const DEFAULT_TEMPO = 110;   // BPM

// Pitch range shown in the piano roll (MIDI note numbers).
export const MIN_MIDI = 24;         // C1
export const MAX_MIDI = 96;         // C7
export const PITCH_COUNT = MAX_MIDI - MIN_MIDI + 1;

// Editor layout (device-independent pixels).
export const KEYBOARD_W = 68;       // left keyboard gutter width
export const TIMELINE_H = 22;       // top timeline strip (number-free, minimal)

export const LAYOUT = {
  rowH: 15,          // pixels per semitone (vertical zoom baseline)
  rowHMin: 8,
  rowHMax: 34,
  ppb: 64,           // pixels per beat (horizontal zoom baseline)
  ppbMin: 22,
  ppbMax: 220,
};

// Colours pulled from CSS so audio/canvas code shares one source of truth.
export function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

// Which pitch classes are accidentals (black keys).
const ACCIDENTALS = new Set([1, 3, 6, 8, 10]);
export const isBlackKey = (midi) => ACCIDENTALS.has(((midi % 12) + 12) % 12);

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
export function midiToName(midi) {
  return NOTE_NAMES[((midi % 12) + 12) % 12] + (Math.floor(midi / 12) - 1);
}

// Equal-temperament frequency for a MIDI note.
export function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// Minimal event emitter used to decouple modules (transport <-> UI <-> visualizer).
export class Emitter {
  constructor() { this._map = new Map(); }
  on(type, fn) {
    if (!this._map.has(type)) this._map.set(type, new Set());
    this._map.get(type).add(fn);
    return () => this.off(type, fn);
  }
  off(type, fn) { this._map.get(type)?.delete(fn); }
  emit(type, payload) { this._map.get(type)?.forEach((fn) => fn(payload)); }
}
