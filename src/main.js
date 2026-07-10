// Entry point — wires the modules together and owns global input.
import { cssVar, DEFAULT_TEMPO, BEATS_PER_BAR } from "./config.js";
import { AudioEngine } from "./audio/AudioEngine.js";
import { Scheduler } from "./audio/Scheduler.js";
import { NoteStore, makeNote } from "./editor/Notes.js";
import { Selection } from "./editor/Selection.js";
import { PianoRoll } from "./editor/PianoRoll.js";
import { parseMidi } from "./editor/MidiImport.js";
import { PixelScene } from "./visualizer/PixelScene.js";
import { SuburbScene } from "./visualizer/SuburbScene.js";
import { AnimationEngine } from "./visualizer/AnimationEngine.js";
import { exportProject } from "./audio/Export.js";
import { InstrumentBrowser } from "./ui/InstrumentBrowser.js";
import { EffectsPanel } from "./ui/EffectsPanel.js";
import { FooterTransport } from "./ui/FooterTransport.js";

// Pull palette from CSS so canvas and DOM share one source of truth.
function readColors() {
  return {
    bg1: cssVar("--bg-1"), bg2: cssVar("--bg-2"),
    gridSub: cssVar("--grid-sub"), gridLine: cssVar("--grid-line"), gridBar: cssVar("--grid-bar"),
    rowWhite: cssVar("--row-white"), rowBlack: cssVar("--row-black"),
    note: cssVar("--note"), noteEdge: cssVar("--note-edge"),
    noteHover: cssVar("--note-hover"), noteSel: cssVar("--note-sel"),
    noteSelEdge: cssVar("--note-sel-edge"),
    keyWhite: cssVar("--key-white"), keyWhiteLit: cssVar("--key-white-lit"),
    keyBlack: cssVar("--key-black"), keyBlackLit: cssVar("--key-black-lit"),
    textDim: cssVar("--text-dim"), textMute: cssVar("--text-mute"),
    playhead: cssVar("--playhead"), selBox: cssVar("--sel-box"),
    font: cssVar("--font"),
  };
}

// --- core services ---
const audio = new AudioEngine();
const store = new NoteStore();
const selection = new Selection(store);
const scheduler = new Scheduler(audio, store);
scheduler.setTempo(DEFAULT_TEMPO);
scheduler.setLoop(true); // the piano roll always loops

// --- visualizer (two switchable scenes sharing one canvas) ---
const sceneCanvas = document.getElementById("scene-canvas");
const scenes = [
  { name: "yard",   scene: new PixelScene(sceneCanvas) },
  { name: "drive",  scene: new SuburbScene(sceneCanvas) },
];
let sceneIndex = 0;
const anim = new AnimationEngine(scenes[sceneIndex].scene, audio);
const activeScene = () => scenes[sceneIndex].scene;

const sceneToggle = document.getElementById("scene-toggle");
sceneToggle.textContent = scenes[sceneIndex].name;
sceneToggle.onclick = () => {
  sceneIndex = (sceneIndex + 1) % scenes.length;
  const next = scenes[sceneIndex];
  next.scene.resize();
  anim.setScene(next.scene);
  sceneToggle.textContent = next.name;
};

// --- editor ---
const colors = readColors();
const roll = new PianoRoll(document.getElementById("roll-canvas"), {
  store, selection, colors,
  onPreview: (midi) => audio.preview(midi),
  onSeek: (beat) => scheduler.seek(beat),
  getPlayhead: () => scheduler.livePosition(),
});

// --- instrument browser ---
const instruments = new InstrumentBrowser(document.getElementById("instrument-panel"), {
  onSelect: (inst) => audio.setInstrument(inst.id),
});

// --- effects panel: knobs drive the master FX chain ---
const fx = new EffectsPanel(document.getElementById("fx-panel"), {
  onChange: (id, value) => audio.setEffect(id, value),
});
// Apply the knobs' initial positions to the audio engine.
fx.effects.forEach((e) => audio.setEffect(e.id, e.value));

// --- footer transport ---
const footer = new FooterTransport(document.getElementById("footer"), {
  name: "annie",
  handlers: {
    play: () => scheduler.play(),
    pause: () => scheduler.pause(),
    stop: () => scheduler.stop(),
    nudgeTempo: (d) => scheduler.setTempo(scheduler.tempo + d),
    toggleMetronome: () => scheduler.setMetronome(!scheduler.metronome),
    export: async (format) => {
      footer.setExporting(true);
      try {
        await exportProject(format, {
          store, tempo: scheduler.tempo, instrument: audio.instrument,
          fxAmounts: { ...audio._fxAmount }, name: "annie",
        });
      } catch (err) {
        console.error("export failed", err);
        alert("export failed — see console");
      } finally {
        footer.setExporting(false);
      }
    },
  },
});
footer.setTempo(scheduler.tempo);

// --- transport <-> UI wiring ---
scheduler.on("state", (s) => {
  const playing = s === "play";
  footer.setState(s);
  roll.setPlaying(playing);
  anim.setPlaying(playing);
});
scheduler.on("tempo", (b) => footer.setTempo(b));
scheduler.on("metronome", (on) => footer.setMetronome(on));

// --- global keyboard shortcuts ---
window.addEventListener("keydown", (e) => {
  const typing = e.target.tagName === "INPUT";
  if (typing) return;
  switch (e.key) {
    case " ":
      e.preventDefault();
      scheduler.isPlaying ? scheduler.pause() : scheduler.play();
      break;
    case "Enter": e.preventDefault(); scheduler.stop(); break;
    case "Delete": case "Backspace": e.preventDefault(); roll.deleteSelection(); break;
    case "a": case "A":
      if (e.ctrlKey || e.metaKey) { e.preventDefault(); roll.selectAll(); }
      break;
  }
});

// --- content: default MIDI + drag & drop import ---
function applyNotes(notes, bpm) {
  if (!notes.length) return;
  scheduler.pause();
  selection.clear();
  store.clear();
  let end = 0, pitchSum = 0;
  for (const n of notes) {
    store.add(makeNote(n.pitch, n.start, n.duration, n.velocity));
    end = Math.max(end, n.start + n.duration);
    pitchSum += n.pitch;
  }
  if (bpm) scheduler.setTempo(bpm);
  const bars = Math.max(1, Math.ceil(end / BEATS_PER_BAR));
  scheduler.setLoopRegion(0, bars * BEATS_PER_BAR);
  scheduler.seek(0);
  roll.centerVertically(Math.round(pitchSum / notes.length));
  roll.invalidate();
}

async function importMidiFile(file) {
  const { notes, bpm } = parseMidi(await file.arrayBuffer());
  applyNotes(notes, bpm);
}

// Default project loaded on startup: the bundled MIDI.
(async () => {
  try {
    const { notes, bpm } = parseMidi(await (await fetch("./assets/default.mid")).arrayBuffer());
    applyNotes(notes, bpm);
  } catch (err) {
    console.warn("default midi failed to load", err);
  }
})();

const editorEl = document.getElementById("editor");
const isMidi = (f) => /\.midi?$/i.test(f.name) || (f.type && f.type.includes("midi"));
["dragenter", "dragover"].forEach((ev) =>
  editorEl.addEventListener(ev, (e) => { e.preventDefault(); editorEl.classList.add("drag-over"); }));
editorEl.addEventListener("dragleave", (e) => {
  if (e.target === editorEl) editorEl.classList.remove("drag-over");
});
editorEl.addEventListener("drop", (e) => {
  e.preventDefault();
  editorEl.classList.remove("drag-over");
  const file = [...(e.dataTransfer?.files || [])].find(isMidi);
  if (file) importMidiFile(file).catch((err) => { console.error("MIDI import failed", err); alert("could not import that MIDI file"); });
});

// --- layout / resize ---
function layout() {
  activeScene().resize();
  roll.resize();
}
const ro = new ResizeObserver(() => layout());
ro.observe(document.getElementById("visualizer"));
ro.observe(document.getElementById("editor"));
window.addEventListener("resize", layout);

layout();
roll.centerVertically(59); // center on the chord range (C#3–A4)
anim.start();

// Expose a tiny handle for debugging / future extension.
window.playground = { audio, store, selection, scheduler, roll, scenes, anim, instruments, fx, footer };
