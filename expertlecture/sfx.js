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
  const go = () => tune([81, null, 88], 0.07, { vol: 0.06 });          // the clock starts
  const question = () => tune([67, 71], 0.09, { slide: 2, vol: 0.06 }); // Q&A

  // ---------- Applause ----------
  // [clappers, loudness, claps per second] for scattered applause, half the room, most of it,
  // and everyone on their feet.
  const CROWD = { 1: [4, 0.35, 4.2], 2: [11, 0.5, 4.8], 3: [24, 0.7, 5.4], 4: [50, 1, 6.2] };
  function applause(level, ms) {
    const crowd = CROWD[level];
    if (!ready() || !crowd || !(ms > 0)) return;
    const [people, loud, rate] = crowd;
    const sr = ctx.sampleRate, secs = ms / 1000 + 0.6, n = Math.floor(secs * sr);
    const buf = ctx.createBuffer(1, n, sr), data = buf.getChannelData(0);
    for (let p = 0; p < people; p++) {
      // Each person has their own pace, tone and loudness; they join in and drop out at different times.
      const period = 1 / (rate * (0.8 + Math.random() * 0.4));
      const start = Math.random() * 0.35, stop = secs - 0.6 - Math.random() * Math.min(1.2, secs * 0.3);
      const tone = Math.random(), vol = 0.5 + Math.random() * 0.5;
      const decay = Math.exp(-1 / (sr * (0.006 + Math.random() * 0.01)));
      for (let t = start; t < stop; t += period * (0.85 + Math.random() * 0.3)) {
        let i = Math.floor(t * sr), env = vol * (0.6 + Math.random() * 0.4), last = 0;
        const end = Math.min(n, i + Math.floor(sr * 0.06));
        for (; i < end; i++, env *= decay) {
          const white = Math.random() * 2 - 1;
          data[i] += env * (white * (1 - tone) + (white - last) * tone * 0.7); // dull to sharp claps
          last = white;
        }
      }
    }
    const peak = data.reduce((m, v) => Math.max(m, Math.abs(v)), 0) || 1;
    const scale = (loud * 0.55) / peak;
    for (let i = 0; i < n; i++) data[i] *= scale;
    const src = ctx.createBufferSource(), band = ctx.createBiquadFilter();
    src.buffer = buf;
    band.type = 'bandpass';
    band.frequency.value = 1700;
    band.Q.value = 0.5;
    src.connect(band).connect(out);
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

  return { unlock, curtainOpen, curtainClose, go, question, applause };
})();
