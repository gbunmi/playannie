// Footer transport bar: project name (left), transport (center), BPM (right).
// Purely presentational — all actions go through the injected handlers so the
// existing playback logic is untouched.

const ICONS = {
  metro: '<svg width="18" height="18" viewBox="0 0 512 512" fill="currentColor"><path d="M451.555,144.609c-7.08-7.08-18.56-7.08-25.64,0l-32.765,32.766l-1.238-1.238c-7.08-7.08-18.56-7.08-25.64,0 c-6.174,6.172-8.393,17.247,1.238,26.879c-6.777,6.777-148.384,148.384-154.836,154.836c18.276,0,33.653,0,51.281,0 c17.721-17.72,127.206-127.206,129.196-129.196l1.238,1.238c7.081,7.081,18.56,7.08,25.64,0c7.081-7.08,7.081-18.56,0-25.64 l-1.238-1.238l32.766-32.765C458.636,163.169,458.636,151.689,451.555,144.609z"/><polygon points="362.468,307.361 311.977,357.851 369.122,357.851"/><path d="M342.038,152.357l-6.018-45.663c-0.628-4.765-2.892-9.166-6.406-12.448L234.461,5.375c-7.673-7.166-19.585-7.166-27.258,0 l-95.152,88.872c-3.513,3.281-5.777,7.681-6.406,12.448L72.542,357.851h92.668l38.642-39.204V124.969 c0-9.377,7.602-16.979,16.979-16.979c9.377,0,16.979,7.602,16.979,16.979v159.72l89.552-89.552 C325.519,179.456,330.693,163.836,342.038,152.357z"/><path d="M386.348,488.549l-12.75-96.74H68.067l-12.751,96.74C53.679,500.971,63.359,512,75.878,512h289.907 C378.315,512,387.985,500.962,386.348,488.549z"/></svg>',
  play:  '<svg width="16" height="16" viewBox="0 0 16 16"><path d="M4 2l9 6-9 6z" fill="currentColor"/></svg>',
  pause: '<svg width="16" height="16" viewBox="0 0 16 16"><rect x="3" y="2" width="4" height="12" fill="currentColor"/><rect x="9" y="2" width="4" height="12" fill="currentColor"/></svg>',
  stop:  '<svg width="16" height="16" viewBox="0 0 16 16"><rect x="3" y="3" width="10" height="10" fill="currentColor"/></svg>',
  up:    '<svg width="9" height="6" viewBox="0 0 9 6"><path d="M4.5 0l4 6h-8z" fill="currentColor"/></svg>',
  down:  '<svg width="9" height="6" viewBox="0 0 9 6"><path d="M4.5 6l-4-6h8z" fill="currentColor"/></svg>',
};

export class FooterTransport {
  constructor(root, { name = "untitled", handlers }) {
    this.root = root;
    this.h = handlers;
    this.name = name;
    this._build();
  }

  _build() {
    this.root.innerHTML = `
      <div class="ft-left">
        <svg class="ft-logo" viewBox="40 12.236 61.088 15.528" role="img" aria-label="${this.name}" xmlns="http://www.w3.org/2000/svg">
          <path d="M42.136 27.764V25.7H40V18.524H42.136V16.436H49.24V18.524H51.424V24.788H53.56V27.764H50.704V25.7H49.24V27.764H42.136ZM42.832 24.788H48.544V19.412H42.832V24.788Z" fill="currentColor"/>
          <path d="M55.75 27.764V16.436H64.99V18.524H67.15V27.764H64.294V19.412H58.582V27.764H55.75Z" fill="currentColor"/>
          <path d="M70.0703 27.764V16.436H79.3103V18.524H81.4703V27.764H78.6143V19.412H72.9023V27.764H70.0703Z" fill="currentColor"/>
          <path d="M84.3906 27.764V16.436H87.2226V27.764H84.3906ZM84.3906 15.236V12.236H87.2226V15.236H84.3906Z" fill="currentColor"/>
          <path d="M91.8235 27.764V25.7H89.6875V18.524H91.8235V16.436H98.9275V18.524H101.088V21.476H98.2315V19.412H92.5195V20.588H96.8155V23.588H92.5195V24.788H98.2315V22.676H101.088V25.676H98.9275V27.764H91.8235Z" fill="currentColor"/>
        </svg>
      </div>
      <div class="ft-center">
        <button class="ft-metro" data-act="metro" title="Metronome">${ICONS.metro}</button>
        <div class="ft-transport">
          <button class="ft-btn" data-act="pause" title="Pause">${ICONS.pause}</button>
          <button class="ft-btn ft-play" data-act="play" title="Play (Space)">${ICONS.play}</button>
          <button class="ft-btn" data-act="stop" title="Stop (Enter)">${ICONS.stop}</button>
        </div>
        <div class="ft-bpm">
          <span class="ft-bpm-val" data-el="bpm">120</span>
          <span class="ft-bpm-steppers">
            <button class="ft-step" data-act="bpm-up" aria-label="Tempo up">${ICONS.up}</button>
            <button class="ft-step" data-act="bpm-down" aria-label="Tempo down">${ICONS.down}</button>
          </span>
        </div>
      </div>
      <div class="ft-right">
        <div class="ft-export">
          <button class="ft-export-btn" data-act="export">
            <span data-el="export-label">export</span>
            <span class="ft-export-caret"></span>
          </button>
          <div class="ft-export-menu" data-el="export-menu" hidden>
            <button data-format="wav">wav</button>
            <button data-format="mp3">mp3</button>
            <button data-format="midi">midi</button>
          </div>
        </div>
      </div>
    `;

    this.btnPlay = this.root.querySelector('[data-act="play"]');
    this.btnMetro = this.root.querySelector('[data-act="metro"]');
    this.bpmEl = this.root.querySelector('[data-el="bpm"]');

    this.btnExport = this.root.querySelector('[data-act="export"]');
    this.exportMenu = this.root.querySelector('[data-el="export-menu"]');
    this.exportLabel = this.root.querySelector('[data-el="export-label"]');
    const setMenu = (open) => {
      this.exportMenu.hidden = !open;
      this.btnExport.classList.toggle("is-open", open);
    };
    this.btnExport.onclick = (e) => { e.stopPropagation(); setMenu(this.exportMenu.hidden); };
    this.exportMenu.querySelectorAll("[data-format]").forEach((b) => {
      b.onclick = () => { setMenu(false); this.h.export(b.dataset.format); };
    });
    document.addEventListener("pointerdown", (e) => {
      if (!this.exportMenu.hidden && !e.target.closest(".ft-export")) setMenu(false);
    });

    this.btnMetro.onclick = () => this.h.toggleMetronome();
    this.root.querySelector('[data-act="pause"]').onclick = () => this.h.pause();
    this.btnPlay.onclick = () => this.h.play();
    this.root.querySelector('[data-act="stop"]').onclick = () => this.h.stop();
    this.root.querySelector('[data-act="bpm-up"]').onclick = () => this.h.nudgeTempo(1);
    this.root.querySelector('[data-act="bpm-down"]').onclick = () => this.h.nudgeTempo(-1);
  }

  setTempo(bpm) { this.bpmEl.textContent = bpm; }
  setState(state) { this.btnPlay.classList.toggle("is-active", state === "play"); }
  setMetronome(on) { this.btnMetro.classList.toggle("is-active", on); }
  setExporting(busy) {
    this.btnExport.disabled = busy;
    this.exportLabel.textContent = busy ? "rendering…" : "export";
  }
}
