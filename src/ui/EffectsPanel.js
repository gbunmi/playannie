// Effects panel: four flat rotary knobs in a 2x2 grid (Tape, Reverb, Grain,
// Delay). Each knob is a flat colored circle with a small white indicator.
// Drag vertically to turn. Values are exposed via onChange so real DSP can be
// wired in later without touching this component.

// Values are live effect amounts (0..1) applied to the audio engine.
const EFFECTS = [
  { id: "tape",   label: "tape",   color: "#1C7FDB", value: 0 },
  { id: "reverb", label: "reverb", color: "#D85E39", value: 0 },
  { id: "grain",  label: "grain",  color: "#593D89", value: 0 },
  { id: "delay",  label: "delay",  color: "#358978", value: 0 },
];

const MIN_ANGLE = -135; // degrees at value 0
const MAX_ANGLE = 135;  // degrees at value 1

export class EffectsPanel {
  constructor(root, { onChange } = {}) {
    this.root = root;
    this.onChange = onChange || (() => {});
    this.effects = EFFECTS.map((e) => ({ ...e }));
    this._build();
  }

  _build() {
    // Four equal-width channels, like a simple mixer strip. A spacer under each
    // knob keeps every knob at the same height in the upper third of the panel.
    this.root.innerHTML = `<div class="fx-mixer">${this.effects
      .map((fx, i) => `
        <div class="effect-column ${i % 2 === 0 ? "high" : "low"}">
          <div class="fx-control">
            <span class="fx-label">${fx.label}</span>
            <button class="fx-knob" data-i="${i}" style="--fx:${fx.color}" aria-label="${fx.label}">
              <span class="fx-indicator"></span>
            </button>
          </div>
        </div>`)
      .join("")}</div>`;

    this.knobs = [...this.root.querySelectorAll(".fx-knob")];
    this.knobs.forEach((knob, i) => {
      this._render(i);
      knob.addEventListener("pointerdown", (e) => this._startDrag(e, i));
      knob.addEventListener("dblclick", () => this._set(i, 0.5));
    });
  }

  _render(i) {
    const fx = this.effects[i];
    const angle = MIN_ANGLE + (MAX_ANGLE - MIN_ANGLE) * fx.value;
    this.knobs[i].querySelector(".fx-indicator").style.transform = `rotate(${angle}deg)`;
  }

  _set(i, v) {
    const fx = this.effects[i];
    fx.value = Math.min(1, Math.max(0, v));
    this._render(i);
    this.onChange(fx.id, fx.value);
  }

  _startDrag(e, i) {
    e.preventDefault();
    const startY = e.clientY;
    const startV = this.effects[i].value;
    const knob = this.knobs[i];
    knob.setPointerCapture?.(e.pointerId);
    const move = (ev) => this._set(i, startV + (startY - ev.clientY) / 160);
    const up = () => {
      knob.removeEventListener("pointermove", move);
      knob.removeEventListener("pointerup", up);
    };
    knob.addEventListener("pointermove", move);
    knob.addEventListener("pointerup", up);
  }
}
