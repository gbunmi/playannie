// Minimal Standard MIDI File (SMF) parser — enough to import notes into the
// piano roll. Returns note timings in BEATS plus the file's tempo (if present).

export function parseMidi(buffer) {
  const dv = new DataView(buffer);
  let p = 0;
  const u8 = () => dv.getUint8(p++);
  const u16 = () => { const v = dv.getUint16(p); p += 2; return v; };
  const u32 = () => { const v = dv.getUint32(p); p += 4; return v; };
  const tag = () => String.fromCharCode(u8(), u8(), u8(), u8());
  const varlen = () => {
    let v = 0, b;
    do { b = u8(); v = (v << 7) | (b & 0x7f); } while (b & 0x80);
    return v;
  };

  if (tag() !== "MThd") throw new Error("Not a MIDI file");
  u32();                         // header length (6)
  u16();                         // format
  const ntracks = u16();
  const division = u16();
  if (division & 0x8000) throw new Error("SMPTE-timed MIDI is not supported");

  const notes = [];
  let tempoUs = null;            // microseconds per quarter note

  for (let t = 0; t < ntracks; t++) {
    if (p + 8 > dv.byteLength || tag() !== "MTrk") break;
    const len = u32();          // read length first — p must advance past it
    const end = p + len;        // before computing the track's end offset
    let time = 0;
    let status = 0;
    const active = new Map();     // channel*128+pitch -> { start, vel }

    while (p < end) {
      time += varlen();
      let b = u8();
      if (b & 0x80) status = b; else p--;   // running status
      const type = status & 0xf0;
      const chan = status & 0x0f;

      if (status === 0xff) {                 // meta event
        const meta = u8();
        const len = varlen();
        if (meta === 0x51 && len === 3) tempoUs = (u8() << 16) | (u8() << 8) | u8();
        else p += len;
      } else if (status === 0xf0 || status === 0xf7) {
        p += varlen();                        // sysex — skip
      } else if (type === 0x90) {             // note on
        const pitch = u8(), vel = u8();
        const key = chan * 128 + pitch;
        if (vel > 0) active.set(key, { start: time, vel });
        else closeNote(notes, division, pitch, active, key, time);
      } else if (type === 0x80) {             // note off
        const pitch = u8(); u8();
        closeNote(notes, division, pitch, active, chan * 128 + pitch, time);
      } else if (type === 0xc0 || type === 0xd0) {
        u8();                                 // 1 data byte
      } else {
        u8(); u8();                           // 2 data bytes
      }
    }
    // Close any notes still held at end of track.
    for (const [key, on] of active) closeNote(notes, division, key & 127, active, key, time);
    p = end;
  }

  notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  return { notes, bpm: tempoUs ? Math.round(60000000 / tempoUs) : null };
}

function closeNote(notes, division, pitch, active, key, time) {
  const on = active.get(key);
  if (!on) return;
  active.delete(key);
  notes.push({
    pitch,
    start: on.start / division,
    duration: Math.max(1 / 16, (time - on.start) / division),
    velocity: on.vel / 127,
  });
}
