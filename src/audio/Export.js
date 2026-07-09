import { AudioEngine } from "./AudioEngine.js";

// Project export: WAV / MP3 (offline-rendered through the same synth + FX
// chain as playback) and MIDI (standard SMF type-0 file).

const PPQN = 480;          // MIDI ticks per quarter note
const TAIL_S = 1.8;        // ring-out captured after the last note (reverb/delay)
const LAME_CDN = "https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js";

export async function exportProject(format, { store, tempo, instrument, fxAmounts, name }) {
  if (store.size === 0) return;
  if (format === "midi") {
    download(new Blob([midiBytes(store, tempo)], { type: "audio/midi" }), `${name}.mid`);
    return;
  }
  const buffer = await renderProject(store, tempo, instrument, fxAmounts);
  if (format === "mp3") {
    try {
      const lame = await loadLame();
      download(new Blob(encodeMp3(lame, buffer), { type: "audio/mpeg" }), `${name}.mp3`);
      return;
    } catch (_) {
      alert("mp3 encoder unavailable (offline?) — exporting wav instead");
    }
  }
  download(new Blob([encodeWav(buffer)], { type: "audio/wav" }), `${name}.wav`);
}

// ---- offline render -------------------------------------------------------
async function renderProject(store, tempo, instrument, fxAmounts) {
  const spb = 60 / tempo;
  let end = 0;
  for (const n of store.all()) end = Math.max(end, n.start + n.duration);
  const seconds = end * spb + TAIL_S;
  const sr = 44100;
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * sr), sr);

  const engine = new AudioEngine();
  engine._createGraph(ctx);
  engine.setInstrument(instrument);
  for (const [id, v] of Object.entries(fxAmounts)) engine.setEffect(id, v);
  for (const n of store.all()) {
    engine.triggerVoice(n.pitch, n.start * spb + 0.05, n.duration * spb, n.velocity);
  }
  const buffer = await ctx.startRendering();

  // Normalise if the mix peaks over full scale, so the PCM encode never clips.
  let peak = 0;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const d = buffer.getChannelData(c);
    for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
  }
  if (peak > 1) {
    const g = 0.98 / peak;
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      const d = buffer.getChannelData(c);
      for (let i = 0; i < d.length; i++) d[i] *= g;
    }
  }
  return buffer;
}

// ---- WAV (PCM16) ----------------------------------------------------------
function encodeWav(buffer) {
  const ch = buffer.numberOfChannels, sr = buffer.sampleRate, len = buffer.length;
  const bytes = 44 + len * ch * 2;
  const out = new DataView(new ArrayBuffer(bytes));
  const str = (o, s) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };

  str(0, "RIFF"); out.setUint32(4, bytes - 8, true); str(8, "WAVE");
  str(12, "fmt "); out.setUint32(16, 16, true);
  out.setUint16(20, 1, true); out.setUint16(22, ch, true);
  out.setUint32(24, sr, true); out.setUint32(28, sr * ch * 2, true);
  out.setUint16(32, ch * 2, true); out.setUint16(34, 16, true);
  str(36, "data"); out.setUint32(40, len * ch * 2, true);

  const chans = [];
  for (let c = 0; c < ch; c++) chans.push(buffer.getChannelData(c));
  let o = 44;
  for (let i = 0; i < len; i++) {
    for (let c = 0; c < ch; c++) {
      const v = Math.max(-1, Math.min(1, chans[c][i]));
      out.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true);
      o += 2;
    }
  }
  return out.buffer;
}

// ---- MP3 (lamejs, loaded on demand) ----------------------------------------
function loadLame() {
  return new Promise((resolve, reject) => {
    if (window.lamejs) return resolve(window.lamejs);
    const s = document.createElement("script");
    s.src = LAME_CDN;
    s.onload = () => (window.lamejs ? resolve(window.lamejs) : reject(new Error("no lamejs")));
    s.onerror = () => reject(new Error("failed to load lamejs"));
    document.head.appendChild(s);
  });
}

function encodeMp3(lame, buffer) {
  const sr = buffer.sampleRate;
  const toInt16 = (f32) => {
    const out = new Int16Array(f32.length);
    for (let i = 0; i < f32.length; i++) {
      const v = Math.max(-1, Math.min(1, f32[i]));
      out[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
    }
    return out;
  };
  const left = toInt16(buffer.getChannelData(0));
  const right = toInt16(buffer.getChannelData(buffer.numberOfChannels > 1 ? 1 : 0));

  const enc = new lame.Mp3Encoder(2, sr, 160);
  const chunks = [];
  const block = 1152;
  for (let i = 0; i < left.length; i += block) {
    const data = enc.encodeBuffer(left.subarray(i, i + block), right.subarray(i, i + block));
    if (data.length) chunks.push(data);
  }
  const flush = enc.flush();
  if (flush.length) chunks.push(flush);
  return chunks;
}

// ---- MIDI (SMF type 0) ------------------------------------------------------
function midiBytes(store, tempo) {
  const events = [];
  for (const n of store.all()) {
    const vel = Math.max(1, Math.min(127, Math.round(n.velocity * 127)));
    events.push({ t: Math.round(n.start * PPQN), d: [0x90, n.pitch, vel] });
    events.push({ t: Math.round((n.start + n.duration) * PPQN), d: [0x80, n.pitch, 0] });
  }
  // Stable order; note-offs before note-ons at the same tick.
  events.sort((a, b) => a.t - b.t || a.d[0] - b.d[0]);

  const track = [];
  const vlq = (n) => {
    const out = [n & 0x7f];
    while ((n >>= 7) > 0) out.unshift((n & 0x7f) | 0x80);
    return out;
  };
  // Tempo meta event.
  const mpq = Math.round(60000000 / tempo);
  track.push(0, 0xff, 0x51, 0x03, (mpq >> 16) & 0xff, (mpq >> 8) & 0xff, mpq & 0xff);
  let last = 0;
  for (const e of events) {
    track.push(...vlq(e.t - last), ...e.d);
    last = e.t;
  }
  track.push(0, 0xff, 0x2f, 0x00); // end of track

  const bytes = [
    0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6,          // MThd
    0, 0, 0, 1, (PPQN >> 8) & 0xff, PPQN & 0xff, // format 0, 1 track, division
    0x4d, 0x54, 0x72, 0x6b,                      // MTrk
    (track.length >> 24) & 0xff, (track.length >> 16) & 0xff,
    (track.length >> 8) & 0xff, track.length & 0xff,
    ...track,
  ];
  return new Uint8Array(bytes);
}

// ---- download helper --------------------------------------------------------
function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
