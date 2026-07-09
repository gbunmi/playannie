import { midiToFreq } from "../config.js";

// Web Audio graph: voices -> master -> compressor -> analyser -> destination.
//
// Each instrument is synthesised with a technique chosen for realism without
// samples:
//   • guitars       — Karplus–Strong physical modelling (plucked string)
//   • electric piano — FM (sine carrier + sine modulator, decaying index = Rhodes)
//   • grand piano    — additive partials with inharmonicity + hammer attack
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.analyser = null;
    this._freqData = null;
    this._timeData = null;
    this._voices = new Set();      // active sources/oscillators (for stopAll)
    this._ksCache = new Map();     // cached Karplus–Strong buffers per instrument+pitch
    this.instrument = "grand-piano";
    this.fx = null;                                             // master FX chain nodes
    this._fxAmount = { tape: 0, reverb: 0, grain: 0, delay: 0 }; // knob values (0..1)
  }

  setInstrument(id) { this.instrument = id; }

  // Knob hook: store the amount, apply live if the graph exists.
  setEffect(id, v) {
    v = Math.min(1, Math.max(0, v));
    this._fxAmount[id] = v;
    if (this.fx) this._applyEffect(id, v);
  }

  // AudioContext must be created/resumed from a user gesture.
  ensure() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") this.ctx.resume?.().catch(() => {});
      return;
    }
    this._createGraph(new (window.AudioContext || window.webkitAudioContext)());
  }

  // Build the full processing graph on a given context (live or offline —
  // offline rendering is how export produces WAV/MP3 files).
  _createGraph(ctx) {
    const master = ctx.createGain();
    master.gain.value = 0.9;

    // Gentle bus compression keeps dense piano chords clean instead of clipping.
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 24;
    comp.ratio.value = 3;
    comp.attack.value = 0.004;
    comp.release.value = 0.25;

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.8;

    this.ctx = ctx;
    this.master = master;
    this.analyser = analyser;
    this._freqData = new Uint8Array(analyser.frequencyBinCount);
    this._timeData = new Uint8Array(analyser.fftSize);

    // master -> FX chain -> compressor -> analyser -> out
    this._comp = comp;
    this.fx = this._buildFx(ctx);
    master.connect(this.fx.input);
    this.fx.sum.connect(comp);
    comp.connect(analyser);
    analyser.connect(ctx.destination);

    // Apply knob positions that were set before the context existed.
    for (const [id, v] of Object.entries(this._fxAmount)) this._applyEffect(id, v);
  }

  // ---- master FX chain ----------------------------------------------------
  // tape (insert) -> grain (insert) -> dry + reverb send + delay send -> sum
  _buildFx(ctx) {
    const fx = { input: ctx.createGain(), sum: ctx.createGain() };

    // Tape: slow LFO wobbles a short delay (wow/flutter), into soft saturation
    // and a gentle high roll-off; crossfaded with the dry path.
    fx.tapeDry = ctx.createGain();
    fx.tapeWet = ctx.createGain();
    fx.tapeWet.gain.value = 0;
    const tapeDelay = ctx.createDelay(0.06);
    tapeDelay.delayTime.value = 0.012;
    const wowLfo = ctx.createOscillator();
    wowLfo.frequency.value = 1.4;
    fx.wowDepth = ctx.createGain();
    fx.wowDepth.gain.value = 0;
    wowLfo.connect(fx.wowDepth);
    fx.wowDepth.connect(tapeDelay.delayTime);
    wowLfo.start();
    const sat = ctx.createWaveShaper();
    sat.curve = this._driveCurve(2.5);
    sat.oversample = "2x";
    fx.tapeTone = ctx.createBiquadFilter();
    fx.tapeTone.type = "lowpass";
    fx.tapeTone.frequency.value = 16000;
    const tapeOut = ctx.createGain();
    fx.input.connect(fx.tapeDry);
    fx.input.connect(tapeDelay);
    tapeDelay.connect(sat);
    sat.connect(fx.tapeTone);
    fx.tapeTone.connect(fx.tapeWet);
    fx.tapeDry.connect(tapeOut);
    fx.tapeWet.connect(tapeOut);

    // Grain: bit-crush staircase waveshaper, crossfaded with dry.
    fx.grainDry = ctx.createGain();
    fx.grainWet = ctx.createGain();
    fx.grainWet.gain.value = 0;
    fx.crusher = ctx.createWaveShaper();
    fx.crusher.curve = this._crushCurve(256);
    const grainOut = ctx.createGain();
    tapeOut.connect(fx.grainDry);
    tapeOut.connect(fx.crusher);
    fx.crusher.connect(fx.grainWet);
    fx.grainDry.connect(grainOut);
    fx.grainWet.connect(grainOut);

    // Dry through.
    grainOut.connect(fx.sum);

    // Reverb send: generated impulse response into a convolver.
    fx.convolver = ctx.createConvolver();
    fx.convolver.buffer = this._impulse(2.4, 2.6);
    fx.reverbWet = ctx.createGain();
    fx.reverbWet.gain.value = 0;
    grainOut.connect(fx.convolver);
    fx.convolver.connect(fx.reverbWet);
    fx.reverbWet.connect(fx.sum);

    // Delay send: feedback echo with darkened repeats.
    fx.delay = ctx.createDelay(1.5);
    fx.delay.delayTime.value = 0.38;
    fx.delayFb = ctx.createGain();
    fx.delayFb.gain.value = 0.3;
    fx.delayWet = ctx.createGain();
    fx.delayWet.gain.value = 0;
    const delayTone = ctx.createBiquadFilter();
    delayTone.type = "lowpass";
    delayTone.frequency.value = 3200;
    grainOut.connect(fx.delay);
    fx.delay.connect(delayTone);
    delayTone.connect(fx.delayFb);
    fx.delayFb.connect(fx.delay);
    delayTone.connect(fx.delayWet);
    fx.delayWet.connect(fx.sum);

    return fx;
  }

  _applyEffect(id, v) {
    const fx = this.fx;
    const t = this.ctx.currentTime;
    const ramp = (param, value) => param.setTargetAtTime(value, t, 0.03);
    switch (id) {
      case "tape":
        ramp(fx.tapeWet.gain, v);
        ramp(fx.tapeDry.gain, 1 - v * 0.85);
        ramp(fx.wowDepth.gain, v * 0.0035);            // seconds of pitch wobble
        ramp(fx.tapeTone.frequency, 16000 - v * 11000); // darker as it turns up
        break;
      case "reverb":
        ramp(fx.reverbWet.gain, v * 1.1);
        break;
      case "grain": {
        const steps = Math.max(6, Math.round(2 ** (8 - v * 4.5)));
        fx.crusher.curve = this._crushCurve(steps);
        ramp(fx.grainWet.gain, v);
        ramp(fx.grainDry.gain, 1 - v * 0.9);
        break;
      }
      case "delay":
        ramp(fx.delayWet.gain, v * 0.9);
        ramp(fx.delayFb.gain, 0.25 + v * 0.45);
        break;
    }
  }

  // Exponentially decaying stereo noise burst — a synthetic room impulse.
  _impulse(seconds, decay) {
    const sr = this.ctx.sampleRate;
    const len = Math.floor(sr * seconds);
    const buf = this.ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
      }
    }
    return buf;
  }

  // Staircase transfer curve — quantises the waveform into `steps` levels.
  _crushCurve(steps) {
    const n = 2048, curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      curve[i] = Math.round(x * steps) / steps;
    }
    return curve;
  }

  get currentTime() { return this.ctx ? this.ctx.currentTime : 0; }

  _track(node) {
    this._voices.add(node);
    node.onended = () => this._voices.delete(node);
  }

  // Schedule one note. `when` and `duration` are in seconds (audio clock).
  triggerVoice(midi, when, duration, velocity = 0.8) {
    this.ensure();
    const freq = midiToFreq(midi);
    switch (this.instrument) {
      case "acoustic-guitar":
        this._pluck(freq, when, duration, velocity, { decayS: 1.7, bright: 0.42, lp: 4200, body: true });
        break;
      case "grand-piano":
        this._piano(freq, when, duration, velocity);
        break;
      case "electric-piano":
        this._rhodes(freq, when, duration, velocity);
        break;
      case "saxophone":
        this._sax(freq, when, duration, velocity);
        break;
      case "xylophone":
        this._xylophone(freq, when, duration, velocity);
        break;
      case "electric-guitar":
      default:
        this._pluck(freq, when, duration, velocity, { decayS: 3.0, bright: 0.55, lp: 5600, drive: true });
        break;
    }
  }

  preview(midi, duration = 0.6) {
    this.ensure();
    this.triggerVoice(midi, this.ctx.currentTime + 0.01, duration, 0.9);
  }

  // Short metronome tick, routed around the FX chain so it stays dry.
  metronomeClick(when, accent = false) {
    this.ensure();
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = "square";
    osc.frequency.value = accent ? 1900 : 1300;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(accent ? 0.2 : 0.13, when + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, when + 0.045);
    osc.connect(g);
    g.connect(this._comp);
    osc.start(when);
    osc.stop(when + 0.06);
    this._track(osc);
  }

  stopAll() {
    const t = this.ctx ? this.ctx.currentTime : 0;
    this._voices.forEach((n) => { try { n.stop(t); } catch (_) {} });
    this._voices.clear();
  }

  // ---- Karplus–Strong plucked string (guitars) --------------------------
  _ksBuffer(freq, opts) {
    const sr = this.ctx.sampleRate;
    const N = Math.max(2, Math.round(sr / freq));
    const key = `${this.instrument}:${N}`;
    const cached = this._ksCache.get(key);
    if (cached) return cached;

    const tail = 3.6;                      // fixed ring-out length; amp env shapes the note
    const len = Math.floor(sr * tail);
    const buffer = this.ctx.createBuffer(1, len, sr);
    const data = buffer.getChannelData(0);

    // Excitation: noise burst shaped by a one-pole filter (controls brightness).
    const ring = new Float32Array(N);
    const b = opts.bright;
    let last = 0;
    for (let i = 0; i < N; i++) {
      const n = Math.random() * 2 - 1;
      last += (n - last) * b;
      ring[i] = last;
    }

    // Per-sample decay derived from a target -60dB time.
    const decay = Math.exp(Math.log(0.001) / (opts.decayS * sr));
    let idx = 0;
    for (let i = 0; i < len; i++) {
      const cur = ring[idx];
      const next = ring[(idx + 1) % N];
      data[i] = cur;
      ring[idx] = 0.5 * (cur + next) * decay;   // averaging lowpass + damping
      idx = (idx + 1) % N;
    }
    this._ksCache.set(key, buffer);
    return buffer;
  }

  _pluck(freq, when, duration, velocity, opts) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this._ksBuffer(freq, opts);

    let node = src;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = opts.lp;
    node.connect(lp); node = lp;

    if (opts.body) {
      const body = ctx.createBiquadFilter();
      body.type = "peaking";
      body.frequency.value = 200;
      body.Q.value = 1.1;
      body.gain.value = 5;
      node.connect(body); node = body;
    }
    if (opts.drive) {
      const ws = ctx.createWaveShaper();
      if (!this._driveCurveCache) this._driveCurveCache = this._driveCurve(6);
      ws.curve = this._driveCurveCache;   // cached — no per-note allocation
      node.connect(ws); node = ws;
    }

    const amp = ctx.createGain();
    const peak = 0.5 * velocity;
    // Tiny (3ms) fade-in from zero avoids the click a hard 0->peak step makes.
    amp.gain.setValueAtTime(0.0001, when);
    amp.gain.linearRampToValueAtTime(peak, when + 0.003);
    const rel = when + Math.max(0.08, duration * 0.92);
    amp.gain.setValueAtTime(peak, rel);
    amp.gain.exponentialRampToValueAtTime(0.0001, when + duration + 0.28);
    node.connect(amp);
    amp.connect(this.master);

    src.start(when);
    src.stop(when + duration + 0.32);
    this._track(src);
  }

  _driveCurve(k) {
    const n = 1024, curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      curve[i] = ((1 + k) * x) / (1 + k * Math.abs(x));
    }
    return curve;
  }

  // ---- FM electric piano (Rhodes) ---------------------------------------
  _rhodes(freq, when, duration, velocity) {
    const ctx = this.ctx;
    const carrier = ctx.createOscillator();
    carrier.type = "sine";
    carrier.frequency.value = freq;

    const mod = ctx.createOscillator();
    mod.type = "sine";
    mod.frequency.value = freq;                 // 1:1 ratio → classic EP tine

    const modGain = ctx.createGain();
    const idx = freq * (1.6 + 1.8 * velocity);  // modulation index (Hz)
    modGain.gain.setValueAtTime(idx, when);
    modGain.gain.exponentialRampToValueAtTime(freq * 0.25, when + 0.18);
    modGain.gain.exponentialRampToValueAtTime(1, when + duration + 0.4);
    mod.connect(modGain);
    modGain.connect(carrier.frequency);

    const amp = ctx.createGain();
    const peak = 0.5 * velocity;
    amp.gain.setValueAtTime(0.0001, when);
    amp.gain.exponentialRampToValueAtTime(peak, when + 0.005);
    amp.gain.exponentialRampToValueAtTime(peak * 0.6, when + 0.5);
    const rel = when + Math.max(0.08, duration * 0.9);
    amp.gain.setValueAtTime(peak * 0.5, rel);
    amp.gain.exponentialRampToValueAtTime(0.0001, when + duration + 0.35);

    carrier.connect(amp);
    amp.connect(this.master);
    carrier.start(when); mod.start(when);
    const end = when + duration + 0.4;
    carrier.stop(end); mod.stop(end);
    this._track(carrier);
    this._track(mod);
  }

  // ---- Additive grand piano ---------------------------------------------
  _piano(freq, when, duration, velocity) {
    const ctx = this.ctx;
    const peak = 0.5 * velocity;
    const end = when + duration + 0.5;

    // Master gain: fast hammer attack, release at note end.
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, when);
    amp.gain.linearRampToValueAtTime(peak, when + 0.004);
    const rel = when + Math.max(0.08, duration * 0.88);
    amp.gain.setValueAtTime(peak, rel);
    amp.gain.exponentialRampToValueAtTime(0.0001, when + duration + 0.35);
    amp.connect(this.master);

    // Partials with slight inharmonicity; higher partials are quieter and decay faster.
    const B = 0.0004;                       // inharmonicity coefficient
    const baseDecay = 1.3 + 260 / freq;     // low notes ring longer
    for (let n = 1; n <= 8; n++) {
      const pf = freq * n * Math.sqrt(1 + B * n * n);
      if (pf > ctx.sampleRate * 0.45) break;
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = pf;
      const g = ctx.createGain();
      const a0 = Math.pow(0.72, n - 1) / n;  // partial amplitude
      const dT = Math.min(baseDecay / (1 + 0.5 * (n - 1)), 4);
      g.gain.setValueAtTime(a0, when);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, a0 * 0.04), when + dT);
      osc.connect(g); g.connect(amp);
      osc.start(when); osc.stop(end);
      this._track(osc);
    }

    // Hammer "thunk" — a short filtered noise transient.
    const nb = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.03), ctx.sampleRate);
    const nd = nb.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = (Math.random() * 2 - 1) * (1 - i / nd.length);
    const noise = ctx.createBufferSource();
    noise.buffer = nb;
    const nf = ctx.createBiquadFilter();
    nf.type = "bandpass";
    nf.frequency.value = Math.min(freq * 3, 2200);
    nf.Q.value = 0.7;
    const ng = ctx.createGain();
    ng.gain.value = 0.15 * velocity;
    noise.connect(nf); nf.connect(ng); ng.connect(amp);
    noise.start(when); noise.stop(when + 0.05);
    this._track(noise);
  }

  // ---- Reed saxophone (subtractive + formant + vibrato + breath) ---------
  _sax(freq, when, duration, velocity) {
    const ctx = this.ctx;
    const peak = 0.42 * velocity;
    const end = when + duration + 0.2;

    // Sawtooth reed tone with a touch of detune for body.
    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(freq, when);
    const osc2 = ctx.createOscillator();
    osc2.type = "sawtooth";
    osc2.frequency.setValueAtTime(freq * 1.004, when);

    // Vibrato eases in after the note settles.
    const vib = ctx.createOscillator();
    vib.frequency.value = 5;
    const vibDepth = ctx.createGain();
    vibDepth.gain.setValueAtTime(0, when);
    vibDepth.gain.linearRampToValueAtTime(freq * 0.008, when + 0.25);
    vib.connect(vibDepth);
    vibDepth.connect(osc.frequency);
    vibDepth.connect(osc2.frequency);

    // Reedy timbre: low-pass that opens with velocity, plus a formant peak.
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 1400 + velocity * 2600;
    lp.Q.value = 0.8;
    const formant = ctx.createBiquadFilter();
    formant.type = "peaking";
    formant.frequency.value = 1100;
    formant.Q.value = 1.4;
    formant.gain.value = 8;

    // Breath noise, gated by the amp envelope.
    const nb = ctx.createBuffer(1, Math.floor(ctx.sampleRate * (duration + 0.3)), ctx.sampleRate);
    const nd = nb.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    const breath = ctx.createBufferSource();
    breath.buffer = nb;
    const bhp = ctx.createBiquadFilter();
    bhp.type = "bandpass";
    bhp.frequency.value = 3000;
    bhp.Q.value = 0.5;
    const bg = ctx.createGain();
    bg.gain.value = 0.04 * velocity;

    // Amp: soft reed attack, sustain, gentle release.
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, when);
    amp.gain.exponentialRampToValueAtTime(peak, when + 0.05);
    amp.gain.setValueAtTime(peak, when + Math.max(0.06, duration * 0.9));
    amp.gain.exponentialRampToValueAtTime(0.0001, end);

    osc.connect(lp); osc2.connect(lp);
    lp.connect(formant); formant.connect(amp);
    breath.connect(bhp); bhp.connect(bg); bg.connect(amp);
    amp.connect(this.master);

    osc.start(when); osc2.start(when); vib.start(when); breath.start(when);
    osc.stop(end); osc2.stop(end); vib.stop(end); breath.stop(end);
    this._track(osc); this._track(osc2); this._track(vib); this._track(breath);
  }

  // ---- Struck xylophone (inharmonic bar partials + mallet click) ---------
  _xylophone(freq, when, duration, velocity) {
    const ctx = this.ctx;
    const peak = 0.5 * velocity;
    // Short, percussive — bar ring decays quickly regardless of note length.
    const ring = Math.min(0.9, 0.35 + 120 / freq);
    const end = when + ring + 0.05;

    const amp = ctx.createGain();
    amp.gain.setValueAtTime(peak, when);
    amp.gain.exponentialRampToValueAtTime(0.0001, end);
    amp.connect(this.master);

    // Tuned bar partials (fundamental, ~4th, ~10th) — bright and inharmonic.
    const ratios = [1, 3.93, 10.2];
    const gains = [1, 0.28, 0.1];
    ratios.forEach((r, i) => {
      const pf = freq * r;
      if (pf > ctx.sampleRate * 0.45) return;
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = pf;
      const g = ctx.createGain();
      g.gain.setValueAtTime(gains[i], when);
      g.gain.exponentialRampToValueAtTime(0.0001, when + ring / (1 + i));
      osc.connect(g); g.connect(amp);
      osc.start(when); osc.stop(end);
      this._track(osc);
    });

    // Mallet click transient.
    const nb = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.012), ctx.sampleRate);
    const nd = nb.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = (Math.random() * 2 - 1) * (1 - i / nd.length);
    const noise = ctx.createBufferSource();
    noise.buffer = nb;
    const nf = ctx.createBiquadFilter();
    nf.type = "highpass";
    nf.frequency.value = 2500;
    const ng = ctx.createGain();
    ng.gain.value = 0.25 * velocity;
    noise.connect(nf); nf.connect(ng); ng.connect(amp);
    noise.start(when); noise.stop(when + 0.02);
    this._track(noise);
  }

  // --- Analysis for the visualizer ---
  amplitude() {
    if (!this.analyser) return 0;
    this.analyser.getByteTimeDomainData(this._timeData);
    let sum = 0;
    for (let i = 0; i < this._timeData.length; i++) {
      const v = (this._timeData[i] - 128) / 128;
      sum += v * v;
    }
    return Math.sqrt(sum / this._timeData.length);
  }

  bandEnergy(lo, hi) {
    if (!this.analyser) return 0;
    this.analyser.getByteFrequencyData(this._freqData);
    const n = this._freqData.length;
    const a = Math.floor(lo * n);
    const b = Math.min(n, Math.ceil(hi * n));
    let sum = 0;
    for (let i = a; i < b; i++) sum += this._freqData[i];
    return sum / Math.max(1, b - a) / 255;
  }
}
