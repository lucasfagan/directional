// Sound effects, all synthesized (no audio files): chiptune blips for the curtain and the clock,
// and crowd applause in four sizes. Level 4 (the standing ovation) is the only one with whistles.
// Uses its own AudioContext, because the game closes the microphone's context after each lecture.
const sfx = (() => {
  let ctx = null, out = null;

  // Call from a click so browsers allow sound.
  function unlock() {
    try {
      if (!ctx) {
        ctx = new (window.AudioContext || window.webkitAudioContext)();
        out = ctx.createGain();
        out.gain.value = 0.9;
        out.connect(ctx.destination);
      }
      if (ctx.state === 'suspended') ctx.resume();
    } catch { ctx = null; }
  }
  const ready = () => ctx && ctx.state !== 'closed';

  // ---------- Chiptune ----------
  const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
  function note(midi, at, len, { type = 'square', vol = 0.07, slide = 0 } = {}) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(hz(midi), at);
    if (slide) o.frequency.linearRampToValueAtTime(hz(midi + slide), at + len);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(vol, at + 0.005);
    g.gain.setValueAtTime(vol, at + len * 0.7);
    g.gain.linearRampToValueAtTime(0, at + len);
    o.connect(g).connect(out);
    o.start(at);
    o.stop(at + len + 0.02);
  }
  function tune(notes, step, opts) {
    if (!ready()) return;
    const t = ctx.currentTime + 0.02;
    notes.forEach((n, i) => n != null && note(n, t + i * step, step * 0.95, opts));
  }
  const curtainOpen = () => tune([60, 64, 67, 72, 76], 0.075);
  const curtainClose = () => tune([72, 67, 64, 60, 55], 0.075);
  const tick = () => tune([69], 0.09, { vol: 0.06 });                  // countdown beep
  const go = () => tune([81, null, 88], 0.07, { vol: 0.06 });          // the clock starts
  const question = () => tune([67, 71], 0.09, { slide: 2, vol: 0.06 }); // Q&A

  // ---------- Applause ----------
  // Each clap is a short burst of noise through a resonant filter, like air squeezed out of cupped
  // hands: every person has their own pitch and hollowness, their own pace and a spot in the
  // stereo field. The crowd then plays through a short hall echo.
  // [clappers, loudness, claps per second] for scattered applause, half the room, most of it,
  // and everyone on their feet.
  const CROWD = { 1: [4, 0.45, 3.6], 2: [12, 0.6, 4.2], 3: [26, 0.78, 4.8], 4: [55, 1, 5.6] };
  let hall = null;
  function room() {
    if (hall) return hall;
    const sr = ctx.sampleRate, n = Math.floor(sr * 1.4);
    const ir = ctx.createBuffer(2, n, sr);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      let low = 0;
      for (let i = 0; i < n; i++) {
        low += 0.35 * ((Math.random() * 2 - 1) - low); // darker tail, like a carpeted theatre
        d[i] = low * Math.exp(-i / (sr * 0.32));
      }
    }
    hall = ctx.createConvolver();
    hall.buffer = ir;
    const wet = ctx.createGain();
    wet.gain.value = 0.5;
    hall.connect(wet).connect(out);
    return hall;
  }
  function applause(level, ms) {
    const crowd = CROWD[level];
    if (!ready() || !crowd || !(ms > 0)) return;
    const [people, loud, rate] = crowd;
    const sr = ctx.sampleRate, secs = ms / 1000 + 0.4, n = Math.floor(secs * sr);
    const buf = ctx.createBuffer(2, n, sr), L = buf.getChannelData(0), R = buf.getChannelData(1);
    const clapLen = Math.floor(sr * 0.045);
    for (let p = 0; p < people; p++) {
      const pitch = 900 + Math.random() * 1500;        // cupped hands sound lower, flat hands higher
      const q = 1.6 + Math.random() * 3.5;              // how hollow the clap rings
      const decay = sr * (0.004 + Math.random() * 0.006);
      const pace = 1 / (rate * (0.8 + Math.random() * 0.45));
      const pan = Math.random() * 2 - 1, gl = Math.sqrt((1 - pan) / 2), gr = Math.sqrt((1 + pan) / 2);
      const vol = 0.5 + Math.random() * 0.5;
      const start = Math.random() * 0.4, stop = secs - 0.4 - Math.random() * Math.min(1.4, secs * 0.3);
      for (let t = start; t < stop; t += pace * (0.9 + Math.random() * 0.2)) {
        // Biquad band-pass (RBJ), retuned slightly for every clap.
        const w = (2 * Math.PI * pitch * (0.93 + Math.random() * 0.14)) / sr;
        const alpha = Math.sin(w) / (2 * q), a0 = 1 + alpha;
        const b0 = alpha / a0, b2 = -alpha / a0, a1 = (-2 * Math.cos(w)) / a0, a2 = (1 - alpha) / a0;
        const fade = Math.min(1, (stop - t) / 0.8);    // claps soften as each person stops
        const amp = vol * fade * (0.7 + Math.random() * 0.3);
        let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
        const i0 = Math.floor(t * sr), end = Math.min(n, i0 + clapLen);
        for (let i = i0; i < end; i++) {
          const k = i - i0;
          const env = (k < 12 ? k / 12 : 1) * Math.exp(-k / decay);
          const x = (Math.random() * 2 - 1) * env;
          const y = b0 * x + b2 * x2 - a1 * y1 - a2 * y2;
          x2 = x1; x1 = x; y2 = y1; y1 = y;
          const v = amp * (y * 2.2 + x * 0.25);         // mostly the ring, a little raw snap
          L[i] += v * gl;
          R[i] += v * gr;
        }
      }
    }
    let peak = 0;
    for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
    const scale = (loud * 0.6) / (peak || 1);
    for (let i = 0; i < n; i++) (L[i] *= scale), (R[i] *= scale);
    const src = ctx.createBufferSource(), dry = ctx.createGain();
    src.buffer = buf;
    dry.gain.value = 0.85;
    src.connect(dry).connect(out);
    src.connect(room());
    src.start(ctx.currentTime + 0.02);
    if (level === 4) whistles(secs);
  }
  // Two or three whistles, only for a standing ovation.
  function whistles(secs) {
    const count = 2 + Math.floor(Math.random() * 2);
    for (let k = 0; k < count; k++) {
      const at = ctx.currentTime + 0.3 + Math.random() * Math.max(0.5, secs - 1.8);
      const o = ctx.createOscillator(), g = ctx.createGain(), f = 1900 + Math.random() * 500;
      o.type = 'sine';
      o.frequency.setValueAtTime(f * 0.8, at);
      o.frequency.linearRampToValueAtTime(f * 1.25, at + 0.18);
      o.frequency.linearRampToValueAtTime(f * 1.15, at + 0.55);
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(0.05, at + 0.05);
      g.gain.setValueAtTime(0.05, at + 0.45);
      g.gain.linearRampToValueAtTime(0, at + 0.6);
      o.connect(g).connect(out);
      o.start(at);
      o.stop(at + 0.65);
    }
  }

  return { unlock, curtainOpen, curtainClose, tick, go, question, applause };
})();
