# Pixel DAW — browser music playground

A frontend-only, framework-free music playground: a professional-style MIDI piano
roll paired with a cozy, music-reactive pixel-art visualizer. Vanilla HTML/CSS +
ES6 modules, Web Audio API. No build step.

## Run

The app uses ES6 modules, so it must be served over HTTP (opening `index.html`
directly via `file://` will not work).

```bash
cd pixel-daw
python serve.py            # no-cache static server on :5180
# then open http://localhost:5180
```

`serve.py` sends no-cache headers so edited modules are always served fresh.
Any static server works too (`python -m http.server 5180`, `npx serve`, VS Code
Live Server) — but with those, hard-refresh (Ctrl+Shift+R) after edits, since
browsers aggressively cache ES modules.

## Controls

| Action | Input |
| --- | --- |
| Play / Pause | `Space` or toolbar |
| Stop | `Enter` or toolbar |
| Loop | `L` or toolbar |
| Create note | Double-click empty grid |
| Delete note | Double-click a note, or select + `Delete` |
| Select all | `Ctrl/Cmd + A` |
| Move note(s) | Drag body |
| Resize note(s) | Drag either end |
| Multi-select | `Shift`-click, or drag a box on empty grid |
| Preview a pitch | Click / drag the piano keys |
| Seek | Click / drag the timeline ruler |
| Zoom horizontal | `Ctrl` + wheel, or horizontal pinch |
| Zoom vertical | `Ctrl + Shift` + wheel, or vertical pinch |
| Scroll | Wheel (vertical), `Shift` + wheel (horizontal) |

Notes snap to a 16th-note grid.

## Architecture

```
src/
  config.js               shared constants, musical helpers, tiny event emitter
  audio/
    AudioEngine.js        Web Audio graph: sine voices -> master -> analyser
    Scheduler.js          look-ahead transport, beats<->seconds, loop, events
  editor/
    Notes.js              note model + store (sorted onset index for scheduling)
    Selection.js          selection set + box-select bookkeeping
    Timeline.js           top ruler + playhead renderer
    PianoRoll.js          canvas grid/keyboard/notes + all interactions (virtualized)
  visualizer/
    PixelScene.js         procedural pixel-art sprites drawn nearest-neighbour
    AnimationEngine.js    rAF loop; maps audio analysis -> scene motion
  ui/
    Toolbar.js            flat transport bar
  main.js                 wiring + global shortcuts
```

Design notes:

- **Logic is separated from rendering.** The model (`NoteStore`, `Selection`) and
  transport (`Scheduler`) never touch the DOM; the piano roll's `draw*` methods are
  pure functions of state.
- **Performance.** The piano roll renders on a single canvas with virtualized
  drawing (only the visible time/pitch window is drawn), so it stays smooth with
  thousands of notes. The scheduler queries onsets via binary search on a lazily
  sorted view. Frames are only requested when something is dirty or transport is
  running.
- **The visualizer is procedural, not a flat image.** Recreating the scene as
  individual pixel sprites is what allows each element (tree, dog, sun, windows,
  flowers…) to animate and react to audio independently. It renders at a fixed
  low art-resolution scaled up by an integer factor with image smoothing disabled,
  so pixels stay razor-sharp and centered with indigo margins at any size.
- **Reactivity is audio-driven.** `AnimationEngine` reads amplitude and frequency
  bands from an `AnalyserNode` — kick (lows) sways the tree and shakes the ground,
  hats (highs) wiggle the flowers, sustained mids glow the windows, master
  amplitude pulses the sun. No random timers drive the musical response.

## Extending

The structure anticipates a lightweight DAW rather than a demo:

- **Sample playback** — swap `AudioEngine.triggerVoice` for a buffer player.
- **MIDI / project I/O** — `NoteStore.toJSON` / `loadJSON` are already in place.
- **Multiple tracks** — give each track its own `NoteStore` + colour; the roll
  reads from an injected store today.
- **Velocity / automation / quantize** — notes already carry `velocity`; the grid
  snap (`SNAP`) is a single constant to key quantization off.
